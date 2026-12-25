// Party cup: everyone joins one room with their own phone (up to 8). Two at a time fight a normal 1:1 match or duel, everyone
// else watches live, guesses the winner and cheers. The host's phone is the hub of a star: it keeps the one true state, sends it
// to all, and passes the messages of a match between the two fighters, so the 1:1 code in main.js runs unchanged on top of it.
import { drawQR } from './qr.js';
import { netErrorText, peerOptions, PREFIX, stayFound, whyNot } from './net.js';
import { relayHost, relayJoin, roundNote } from './relay.js';
import { createToon } from './toon.js';

const MAX = 8, BACK = 6000, SILENT = 9000, PATH = '방장 폰은 찾았는데 두 폰이 이어지지 않아요. <b>둘 다 같은 와이파이</b>에 연결하거나 <b>방장 폰 핫스팟</b>에 붙어 주세요.', ASLEEP = '방장 폰이 대답하지 않아요. 방장 폰에서 <b>이 게임 화면을 켜 두었는지</b> 봐 주세요.';         // seats; ms a fighter may be gone before the match is lost; ms without a sign of life that count as gone
const COLS = ['#ff1f45', '#1f6dff', '#7dff2e', '#ffd91a', '#b46bff', '#ff7a00', '#19d8d0', '#ff7ad1'];
const KINDS = { duel: ['결투', '먼저 쏘기 · 2선승'], versus: ['1:1 대전', '체력 500 · 단판'], rule: ['돌발 대전', '새 규칙 · 단판'] };
const FORMS = { king: ['왕좌전', '이기면 계속, 지면 줄 뒤로'], cup: ['토너먼트', '지면 탈락, 구경하며 예측'] };
const GOALS = { king: [[6, '짧게'], [10, '보통'], [16, '길게']] };
const CHEERS = ['가즈아!', '우와!!', '피해!!', '집중!', '아깝다!', '역전각!'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nt = s => esc(s).replace(/&lt;(\/?b|br)&gt;/g, '<$1>');         // notes may use bold and line breaks, nothing else
const okPic = d => typeof d === 'string' && d.length < 60000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d);
const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ga = w => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return w + (c >= 0 && c < 11172 ? (c % 28 ? '이' : '가') : '이(가)'); };
const store = { get: k => { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };

export function createParty(A) {
  const { Sfx } = A, el = document.querySelector('#party'), $ = q => el.querySelector(q);
  let S = null, me = '', hub = false, on = false, peer = null, up = null, code = '', left = true, tries = 0, note = '', shown = '', fightNo = 0, fighting = false, live = null, sel = false;
  const pics = {}, conns = new Map(), timers = new Set(); let seq = 0, tick = 0, autoAt = 0, rly = null, round = false, goneT = {}, ends = {}, myPick = '';
  const later = (f, ms) => { const t = setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); return t; };
  const P = id => S && S.players.find(p => p.id === id);
  const others = () => S.players.filter(p => p.on);
  const isFighter = () => !!(S && S.match && (S.match.a === me || S.match.b === me));

  // ================================================================ hub
  const fresh = (id, name) => ({ id, name, col: COLS.find(c => !S.players.some(p => p.col === c)) || COLS[0], on: true, pts: 0, win: 0, lose: 0, run: 0, bestRun: 0, hits: 0, cheer: 0, fast: 0, dmg: 0, w: 'rifle' });
  function sendTo(id, m) { if (id === me) { handle(m); return; } const c = conns.get(id); if (c && c.open) try { c.send(m); } catch (e) { /* closing */ } }
  const cast = (m, skip) => { for (const id of conns.keys()) if (id !== skip) sendTo(id, m); };
  // the whole state is small, so it is simply sent again on every change
  function push() { if (!hub) return; S.seq = ++seq; cast({ p: 's', s: S }); show(); }
  function open() {
    if (rly) { rly.end(); rly = null; } hub = true; code = String(Math.floor(1000 + Math.random() * 9000));
    S = { phase: 'lobby', kind: 'duel', form: 'king', goal: 10, players: [], queue: [], king: '', match: null, cup: null, no: 0, last: null };
    S.players.push(fresh(me, A.myName())); P(me).w = A.weapon();
    const seat = c => {
        let id = '';
        c.on('data', m => {
          if (!m || typeof m !== 'object') return;
          if (m.p === 'join') { id = welcome(c, m) || id; return; }
          if (id && conns.get(id) === c) { heard[id] = Date.now(); const q = P(id); if (q && !q.on) { q.on = true; clearTimeout(goneT[id]); delete goneT[id]; push(); } fromPlayer(id, m); }
        });
        c.on('close', () => { if (id && conns.get(id) === c) { conns.delete(id); gone(id); } });
        c.on('error', () => {});
    };
    link(() => { peer = new window.Peer(PREFIX + 'p' + code, peerOptions()); return peer; }, p => {
      p.on('open', () => { if (p !== peer) return; if (!p.known) rly = relayHost('p', code, seat); p.known = true; tries = 0; note = ''; store.set('yg-party', { code, id: me }); show(); });
      p.on('connection', seat);
      // a room that exists keeps its number whatever happens: 'disconnected' in link() brings it back
      p.on('error', e => {
        if (p !== peer || e.type === 'peer-unavailable' || e.type === 'webrtc') return; if (p.known) { if (e.type !== 'unavailable-id') { note = '인터넷이 끊겨서 다시 연결하는 중… 지금은 새 친구가 못 들어와요.'; show(); } return; }
        if (e.type === 'unavailable-id' && tries++ < 5) { open(); return; } note = netErrorText(e); show(); later(() => { if (p === peer && on && hub) open(); }, 3000);
      });
    });
  }
  function welcome(c, m) {
    const id = cut(m.id, 24), name = cut(m.name, 10) || '파일럿'; if (!id || id === me) return '';
    let p = P(id);
    if (!p) {
      if (S.players.filter(q => q.on).length >= MAX) { c.send({ p: 'full' }); setTimeout(() => c.close(), 400); return ''; }
      if (S.players.length >= MAX) S.players.splice(S.players.findIndex(q => !q.on), 1);
      p = fresh(id, name); S.players.push(p); if (S.phase !== 'lobby' && S.form === 'king') S.queue.push(id);
    }
    const old = conns.get(id); conns.set(id, c); heard[id] = Date.now(); if (old && old !== c) old.close();
    p.on = true; p.name = name; p.w = A.ids.includes(m.w) ? m.w : 'rifle'; clearTimeout(goneT[id]); delete goneT[id];
    // reloaded page: the match it was in is lost for it
    if (m.fresh && S.phase === 'fight' && (S.match.a === id || S.match.b === id)) settle(S.match.a === id ? S.match.b : S.match.a, 'left');
    for (const [q, d] of Object.entries(pics)) c.send({ p: 'pic', id: q, d });
    Sfx.ui(1600); push(); return id;
  }
  function gone(id) {
    const p = P(id); if (!p) return; p.on = false; delete (S.match || {}).rdy?.[id];
    if (S.phase === 'fight' && (S.match.a === id || S.match.b === id)) goneT[id] = later(() => { if (!P(id)?.on && S.phase === 'fight' && isIn(id)) settle(S.match.a === id ? S.match.b : S.match.a, 'left'); }, BACK);
    else if (S.phase === 'ready' && isIn(id)) goneT[id] = later(() => { if (!P(id)?.on && S.phase === 'ready' && isIn(id)) { if (S.form === 'cup') settle(S.match.a === id ? S.match.b : S.match.a, 'left'); else pair(); } }, BACK);
    push();
  }
  const isIn = id => S.match && (S.match.a === id || S.match.b === id);
  function fromPlayer(id, m) {
    const p = P(id); if (!p) return;
    switch (m.p) {
      case 'm': if (S.phase === 'fight' && isIn(id) && m.m && typeof m.m === 'object') relay(id, m.m); break;
      case 'pic': if (okPic(m.d)) { pics[id] = m.d; cast({ p: 'pic', id, d: m.d }, id); show(true); } break;
      case 'w': if (A.ids.includes(m.w)) { p.w = m.w; push(); } break;
      case 'ready': if (S.phase === 'ready' && isIn(id)) { S.match.rdy[id] = 1; push(); checkReady(); } break;
      case 'pick': if (S.phase === 'ready' && !isIn(id) && (m.v === S.match.a || m.v === S.match.b)) { picks[id] = m.v; S.match.voted = Object.keys(picks).length; push(); } break;
      case 'cheer': { const now = Date.now(); if (now - (p.cAt || 0) < 350) break; p.cAt = now; p.cheer++; const c = { p: 'cheer', id, i: Math.abs(Number(m.i) | 0) % CHEERS.length }; cast(c); cheerIn(c); break; }
      case 'end': if (S.phase === 'fight' && isIn(id) && Number(m.no) === S.match.no) report(id, m); break;
      case 'quit': if ((S.phase === 'fight' || S.phase === 'ready') && isIn(id)) settle(S.match.a === id ? S.match.b : S.match.a, 'quit'); break;
      case 'leave': conns.delete(id); p.on = false; if ((S.phase === 'fight' || S.phase === 'ready') && isIn(id)) settle(S.match.a === id ? S.match.b : S.match.a, 'left'); else push(); break;
    }
  }
  // ---- the two fighters talk through here; the hub reads along to show the match to everybody else
  let picks = {}, L = null, liveT = 0;
  function relay(id, m) {
    if (m.t === 'bye' || m.t === 'rematch' || m.t === 'full') return;
    const to = S.match.a === id ? S.match.b : S.match.a, i = S.match.a === id ? 0 : 1, num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
    sendTo(to, { p: 'm', m });
    if (!L) return;
    const fx = (side, txt, k = 1) => { L.fx = [(L.fx[0] || 0) + 1, side, txt, k]; }, was = L.ph;
    switch (m.t) {
      case 'start': L.max = L.hp[0] = L.hp[1] = S.kind === 'duel' ? 100 : 500; if (S.kind === 'duel') { L.ph = 'intro'; } else { L.ph = 'count'; L.rule = m.rule ? A.ruleName(m.rule) : ''; if (m.rule) { const h = A.ruleHp(m.rule); L.max = h; L.hp = [h, h]; } } break;
      case 'hit': fx(1 - i, m.head ? '퍼억!!' : num(m.dmg) >= 50 ? '퍽!' : '탁!', m.head ? 2 : 1); L.ph = 'fight'; break;
      case 'hp': L.hp[i] = num(m.hp); break;
      case 'nade': fx(1 - i, '수류탄!!', 2); break;
      case 'ne': if (!m.hit) fx(1 - i, '피했다!', 2); break;
      case 'st': L.hp[i] = num(m.hp); if (L.ph === 'count') L.ph = 'fight'; L.bar[i] = !!m.bar; break;
      case 'od': fx(i, '한계 돌파!', 2); break;
      case 'bomb': fx(m.to === 'host' ? 0 : 1, '폭탄!', 2); L.ph = 'fight'; break;
      case 'roundEnd': { const w = m.winner === 'host' ? 0 : m.winner === 'guest' ? 1 : -1; if (w >= 0) { L.win[w]++; if (m.why !== 'time') L.hp[1 - w] = 0; fx(1 - w, m.why === 'time' ? '시간 끝!' : 'K.O.!!', 3); } L.ph = 'over'; break; }
      case 'd':
        if (m.k === 'low') { L.low[i] = !!m.v; if (L.ph === 'intro' && m.v) L.ph = 'lower'; }
        else if (m.k === 'arm') { L.ph = 'hold'; const no = S.match.no, r = num(m.n); later(() => { if (L && S.match && S.match.no === no && L.ph === 'hold' && num(m.n) === r) { L.ph = 'go'; sendLive(true); } }, num(m.delay)); }
        else if (m.k === 'foul') fx(i, '반칙!!', 3);
        else if (m.k === 'hit') { L.ms[i] = num(m.ms); fx(1 - i, '타앙!!', 3); }
        else if (m.k === 'end') { const w = m.winner === 'host' ? 0 : m.winner === 'guest' ? 1 : -1; if (w >= 0) { L.win[w]++; L.hp[1 - w] = 0; } L.ph = 'over'; L.ms = [num(m.h), num(m.g)]; L.why = String(m.why || ''); }
        break;
    }
    sendLive(was !== L.ph || m.t === 'hit' || m.t === 'nade' || m.t === 'ne' || m.t === 'd' || m.t === 'roundEnd');
  }
  function sendLive(now) {
    if (!L) return; const t = Date.now(); if (!now && t - liveT < 220) return; liveT = t;
    for (const p of S.players) if (p.on && !isIn(p.id) && p.id !== me) sendTo(p.id, { p: 'l', l: L });
    if (!isIn(me)) { live = L; showLive(); }
  }
  // ---- order of play
  function begin() {
    if (others().length < 2) return;
    for (const p of S.players) Object.assign(p, { pts: 0, win: 0, lose: 0, run: 0, bestRun: 0, hits: 0, cheer: 0, fast: 0, dmg: 0 });
    S.no = 0; S.last = null; S.king = ''; S.cup = null; S.queue = shuffle(others().map(p => p.id));
    if (S.form === 'cup') {
      let size = 1; while (size < S.queue.length) size *= 2; const seats = new Array(size).fill(''), n = S.queue.length, first = [];
      // byes are spread so that nobody meets an empty chair twice
      S.queue.forEach((id, i) => { seats[i < size / 2 ? i * 2 : (i - size / 2) * 2 + 1] = id; });
      for (let i = 0; i < size; i += 2) first.push({ a: seats[i], b: seats[i + 1], w: seats[i + 1] ? '' : seats[i] });
      const rounds = [first]; while (rounds.at(-1).length > 1) rounds.push(Array.from({ length: rounds.at(-1).length / 2 }, () => ({ a: '', b: '', w: '' })));
      S.cup = rounds; fillCup(); S.queue = []; void n;
    }
    pair();
  }
  function fillCup() { S.cup.forEach((r, i) => r.forEach((m, j) => { if (m.w && S.cup[i + 1]) S.cup[i + 1][j >> 1][j % 2 ? 'b' : 'a'] = m.w; })); }
  function pair() {
    clearAuto(); picks = {}; ends = {}; L = null; let a = '', b = '';
    if (S.form === 'cup') {
      const m = S.cup.flat().find(q => q.a && q.b && !q.w);
      if (!m) { finish(); return; }
      if (!P(m.a)?.on || !P(m.b)?.on) { if (P(m.a)?.on || P(m.b)?.on) { m.w = P(m.a)?.on ? m.a : m.b; fillCup(); pair(); } else { m.w = m.a; fillCup(); pair(); } return; }
      a = m.a; b = m.b;
    } else {
      const free = S.queue.filter(id => P(id)?.on && id !== S.king);
      if (S.king && !P(S.king)?.on) { S.queue.push(S.king); S.king = ''; }
      a = S.king || free.shift(); b = free.shift();
      if (!a || !b) { S.phase = 'lobby'; S.match = null; note = '두 명 이상 접속해야 이어서 할 수 있어요.'; push(); return; }
    }
    S.no++; S.phase = 'ready'; S.match = { a, b, no: S.no, rdy: {}, voted: 0, final: S.form === 'cup' && S.cup.at(-1)[0].a === a && S.cup.at(-1)[0].b === b };
    if (!isIn(me)) Sfx.say(S.match.final ? 'final' : 'next'); push();
  }
  function checkReady() {
    if (S.phase !== 'ready' || !S.match.rdy[S.match.a] || !S.match.rdy[S.match.b]) return;
    const no = S.match.no, voters = others().filter(p => !isIn(p.id)).length, full = () => Object.keys(picks).length >= voters;
    const go = () => { if (S.phase === 'ready' && S.match.no === no && S.match.rdy[S.match.a] && S.match.rdy[S.match.b]) start(); };
    if (full()) later(go, 300); else { let n = 0; const wait = () => { if (S.phase !== 'ready' || S.match.no !== no) return; if (full() || ++n > 10) go(); else later(wait, 400); }; wait(); }        // a few more seconds for the last guesses
  }
  function start() {
    S.phase = 'fight'; S.match.picks = { ...picks };
    L = { max: S.kind === 'duel' ? 100 : 500, hp: [0, 0], win: [0, 0], bar: [false, false], low: [false, false], ms: [0, 0], ph: 'count', fx: [0], rule: '', why: '' }; L.hp = [L.max, L.max]; live = L;
    push(); sendLive(true);
  }
  // both phones report; the first fighter's phone (the match host) decides, the other one adds its numbers
  function report(id, m) {
    ends[id] = 1; const p = P(id), n = v => (typeof v === 'number' && isFinite(v) ? v : 0);
    if (n(m.fast)) p.fast = p.fast ? Math.min(p.fast, n(m.fast)) : n(m.fast); p.dmg += Math.max(0, Math.min(99999, n(m.dmg)));
    const win = m.win ? id : S.match.a === id ? S.match.b : S.match.a, no = S.match.no;
    if (id === S.match.a) settle(win, 'win'); else later(() => { if (S.phase === 'fight' && S.match.no === no) settle(win, 'win'); }, 2500);
  }
  function settle(w, why) {
    if (S.phase !== 'fight' && S.phase !== 'ready') return;
    const m = S.match, l = m.a === w ? m.b : m.a, W = P(w), X = P(l), kept = S.king === w, prize = [], give = (p, n, t) => { if (!p) return; p.pts += n; prize.push([p.id, n, t]); }, big = S.players.filter(p => p.on).length > 2;
    if (!W || !X) { pair(); return; }
    const bounty = S.form === 'king' && S.king === l && X.run >= 2 ? X.run : 0;
    W.win++; X.lose++; W.run++; W.bestRun = Math.max(W.bestRun, W.run); X.run = 0;
    give(W, 2, '승리'); if (bounty) give(W, bounty, `${bounty}연승 저지`);
    for (const [id, v] of Object.entries(S.phase === 'fight' ? picks : {})) if (v === w && P(id)) { P(id).hits++; give(P(id), 1, '예측 성공'); }
    let honour = false;
    if (S.form === 'cup') { const c = S.cup.flat().find(q => q.a === m.a && q.b === m.b && !q.w); if (c) { c.w = w; fillCup(); } }
    else {
      S.queue = S.queue.filter(id => id !== w && id !== l); S.queue.push(l); S.king = w;
      if (W.run >= 3 && big) { honour = true; give(W, 2, '3연승 명예 퇴장'); S.queue.push(w); S.king = ''; W.run = 0; }
    }
    S.last = { w, l, why, prize, kept, honour, no: m.no, score: L ? [...L.win] : [0, 0], a: m.a };
    S.phase = 'between'; const over = S.form === 'king' ? S.players.some(p => p.pts >= S.goal) : !!S.cup.at(-1)[0].w;
    S.over = over; push();
    if (!isIn(me)) { Sfx.say('ko'); Sfx.say(over ? 'champ' : S.form === 'king' ? (kept ? 'keep' : 'king') : 'champ', { delay: 1 }); }
    autoAt = Date.now() + 11000; clearAuto(); tick = later(next, 11000);
  }
  function clearAuto() { if (tick) { clearTimeout(tick); timers.delete(tick); tick = 0; } }
  function next() { if (S.phase !== 'between') return; clearAuto(); if (S.over) finish(); else pair(); }
  function finish() {
    clearAuto(); S.phase = 'final'; S.match = null;
    const L = [...S.players], by = f => [...L].sort((a, b) => f(b) - f(a) || b.pts - a.pts)[0], used = new Set(), aw = [];
    const champ = S.form === 'cup' ? P(S.cup.at(-1)[0].w) : by(p => p.pts), add = (p, t, v) => { if (p && !used.has(p.id)) { used.add(p.id); aw.push([p.id, t, v]); } };
    if (champ) used.add(champ.id);
    const free = f => [...L].filter(p => !used.has(p.id) && f(p) > 0).sort((a, b) => f(b) - f(a))[0];
    let q = free(p => p.hits); add(q, '예측왕', q && `${q.hits}번 적중`); q = free(p => (p.fast ? 1e5 - p.fast : 0)); add(q, '가장 빠른 손', q && (q.fast / 1000).toFixed(3) + '초');
    q = free(p => (p.bestRun > 1 ? p.bestRun : 0)); add(q, '연승 기계', q && q.bestRun + '연승'); q = free(p => p.dmg); add(q, '화력 담당', q && Math.round(q.dmg).toLocaleString() + ' 데미지'); q = free(p => p.cheer); add(q, '응원 단장', q && q.cheer + '번 응원'); 
    for (const p of L) add(p, '불굴의 도전자', p.lose + '번 져도 일어남');
    S.awards = aw; S.champ = champ ? champ.id : ''; Sfx.say('champ'); push();
  }

  // ---- signs of life: a phone that sleeps or walks off never says goodbye, so silence has to be noticed
  const heard = {}; let beatT = 0, lastBeat = 0;
  function beat() {
    if (hub && on && S && S.phase === 'lobby') show();       // the 'mobile data ready' mark
    const now = Date.now(), slept = now - lastBeat > 5000; lastBeat = now; if (!on || !S && !up) return;
    if (hub) { cast({ p: 'hb' }); for (const id of conns.keys()) { if (slept) heard[id] = now; else if (P(id)?.on && now - (heard[id] || now) > SILENT) gone(id); } }
    else if (up) { if (up.open) toHub({ p: 'hb' }); if (slept) heard.hub = now; else if (now - (heard.hub || now) > SILENT + 3000 && up.lost) { const f = up.lost; heard.hub = now; f(); } }
  }

  // ================================================================ joining phones
  function link(make, wire) {
    if (!window.Peer) { note = '연결 모듈을 불러오지 못했어요. 새로고침해 주세요.'; show(); return; }
    if (peer) try { peer.destroy(); } catch (e) { /* already gone */ }
    const p = make(); p.on('disconnected', () => { if (!p.destroyed && p === peer) setTimeout(() => { if (!p.destroyed && p.disconnected && p === peer) p.reconnect(); }, 800); }); wire(p);
  }
  function join(c, again) {
    hub = false; code = c; left = false; if (rly) { rly.end(); rly = null; } if (!again) { S = null; up = null; round = false; tries = 0; note = '방에 들어가는 중…'; } show(true);
    link(() => { peer = new window.Peer(undefined, peerOptions()); return peer; }, p => {
      let over = false;                                  // one attempt fails once
      const lost = why => {
        if (left || p !== peer || over) return; over = true; up = null; const hint = why === 'path' ? PATH : why === 'host' ? ASLEEP : why === 'net' ? '인터넷이 불안정해요. 와이파이나 데이터가 켜져 있는지 봐 주세요.' : '';
        if (++tries > 14) { note = hint || '연결이 끊어졌어요. 방장 폰이 켜져 있는지 확인하고 다시 들어와 주세요.'; dropped(); return; }
        note = (S ? '연결이 끊겨서 다시 찾는 중…' : '방에 들어가는 중…') + (hint ? '<br>' + hint + roundNote(bad2) : ''); show(true); clearTimeout(join.t); join.t = setTimeout(() => { if (!left && p === peer) join(code, true); }, 1500); };
      // straight to the host's phone first; if that takes long, the way round through a message server is tried as well
      let bad = '', bad2 = '', k = null, tm = 0; const live = () => p === peer && !left && !(up && up.open);
      const both = () => { if (!live() || !bad || !bad2) return; if (bad === 'none' && !S) { note = '그 번호의 방이 없어요. 번호가 맞는지, 방장 폰에서 게임 화면이 켜져 있는지 봐 주세요.'; dropped(); } else lost(bad === 'none' ? 'host' : bad); };
      const other = () => { clearTimeout(rt); if (rly || !live()) return; rly = relayJoin('p', c, l => { if (!live()) { l.close(); return; } round = true; adopt(l); if (k) try { k.close(); } catch (e) { /* never opened */ } }, why => { bad2 = why; both(); }); };
      const fail = why => { if (!live() || bad) return; clearTimeout(tm); bad = why; other(); both(); }, rt = setTimeout(other, round ? 0 : 3500);
      const adopt = q => {
        clearTimeout(tm); clearTimeout(rt); up = q; q.lost = lost; heard.hub = Date.now(); tries = 0; q.on('data', m => { if (up === q) { heard.hub = Date.now(); handle(m); } }); q.on('close', () => { if (up === q) lost(); });
        q.send({ p: 'join', id: me, name: A.myName(), w: A.weapon(), fresh: !S, v: 1 }); store.set('yg-party', { code, id: me }); if (pics[me]) q.send({ p: 'pic', d: pics[me] });
      };
      p.on('open', () => {
        if (k || !live()) return;                        // only the handshake server came back
        k = p.connect(PREFIX + 'p' + c, { reliable: true }); const miss = () => { if (!k.open) fail(whyNot(k)); }; tm = setTimeout(miss, 11000);
        k.on('error', miss); k.on('close', miss); k.on('open', () => { if (!live()) { if (up !== k) k.close(); return; } if (rly) { rly.end(); rly = null; } adopt(k); });
      });
      p.on('error', e => { if (live() && e.type !== 'webrtc') fail(e.type === 'peer-unavailable' ? 'none' : 'net'); });       // once in the room, the line to the host does not need the server
    });
  }
  function dropped() { left = true; if (fighting) endFight(); S = null; if (up && up.relay) up.close(); up = null; if (rly) { rly.end(); rly = null; } if (peer) try { peer.destroy(); } catch (e) { /* gone */ } peer = null; show(true); }
  const toHub = m => { if (hub) fromPlayer(me, m); else if (up && up.open) try { up.send(m); } catch (e) { /* closing */ } };
  // the state comes from another phone: only known words and plain numbers may reach the page
  function clean(s) {
    const n = v => (typeof v === 'number' && isFinite(v) ? Math.round(v) : 0);
    s.players = s.players.slice(0, MAX); for (const p of s.players) { p.col = COLS.includes(p.col) ? p.col : COLS[0]; p.name = cut(p.name, 10); for (const k of ['pts', 'win', 'lose', 'run', 'bestRun']) p[k] = n(p[k]); if (!A.ids.includes(p.w)) p.w = 'rifle'; }
    if (!KINDS[s.kind]) s.kind = 'duel'; if (!FORMS[s.form]) s.form = 'king'; s.goal = n(s.goal); s.no = n(s.no); if (!Array.isArray(s.queue)) s.queue = [];
    if (s.match) { s.match.no = n(s.match.no); s.match.voted = n(s.match.voted); }
    if (s.last) { s.last.prize = (Array.isArray(s.last.prize) ? s.last.prize : []).map(z => [z[0], n(z[1]), z[2]]); s.last.score = [n((s.last.score || [])[0]), n((s.last.score || [])[1])]; }
    return s;
  }
  function handle(m) {
    if (!m || typeof m !== 'object') return;
    if (m.p === 's' && m.s && Array.isArray(m.s.players)) { S = clean(m.s); note = ''; show(); }
    else if (m.p === 'm') { if (fighting) A.net.h.data(m.m); }
    else if (m.p === 'l' && m.l && Array.isArray(m.l.hp) && Array.isArray(m.l.win)) { live = m.l; showLive(); }
    else if (m.p === 'pic' && okPic(m.d)) { pics[cut(m.id, 24)] = m.d; show(true); }
    else if (m.p === 'cheer') cheerIn(m);
    else if (m.p === 'bye') { note = '방장이 나가서 대회가 끝났어요.'; dropped(); }
    else if (m.p === 'full') { note = '방이 가득 찼어요 (최대 8명).'; dropped(); }
  }

  // ================================================================ my own match
  function startFight() {
    const m = S.match, first = m.a === me, foe = P(first ? m.b : m.a); fighting = true; fightNo = m.no; el.classList.add('hidden');
    A.fight({ first, duel: S.kind === 'duel', rules: S.kind === 'rule', wins: S.kind === 'duel' ? 2 : 1, foe, final: m.final, send: q => toHub({ p: 'm', m: q }) });
  }
  function endFight() { if (!fighting) return; fighting = false; A.leave(); }
  function matchOver(win, st) { toHub({ p: 'end', no: fightNo, win, fast: st.fast || 0, dmg: st.dmg || 0 }); endFight(); show(true); }
  function forfeit() { if (!fighting) return; toHub({ p: 'quit' }); endFight(); show(true); }

  // ================================================================ screens
  const face = (p, c = '') => `<span class="pf ${c}" style="--c:${p ? p.col.replace(/[^#\w]/g, '') : '#888'}">${p && pics[p.id] ? `<img src="${pics[p.id]}" alt="">` : `<b>${esc(p ? p.name.slice(0, 1) : '?')}</b>`}</span>`;
  const nm = id => esc(P(id)?.name || '?');
  const rank = () => [...S.players].sort((a, b) => b.pts - a.pts || b.win - a.win);
  function table() {
    const wait = S.form === 'king' ? S.queue.filter(id => P(id)?.on && id !== S.king && !(S.phase === 'ready' || S.phase === 'fight' ? isIn(id) : false)) : [];
    return `<ol class="pt">${rank().map((p, i) => `<li class="${p.on ? '' : 'off'} ${p.id === me ? 'me' : ''}"><i>${i + 1}</i>${face(p)}<b>${esc(p.name)}${S.king === p.id ? '<em class="crown">왕</em>' : ''}</b><small>${!p.on ? '연결 끊김' : wait.indexOf(p.id) === 0 ? '다음 차례' : wait.indexOf(p.id) > 0 ? `${wait.indexOf(p.id) + 1}번째` : `${p.win}승 ${p.lose}패`}</small><strong>${p.pts}</strong></li>`).join('')}</ol>${S.form === 'king' ? `<p class="pgoal">먼저 <b>${S.goal}점</b>을 모으면 우승! 승리 2점 · 예측 성공 1점</p>` : ''}`;
  }
  function bracket() { return S.cup ? `<div class="pcup">${S.cup.map((r, i) => `<div><small>${i === S.cup.length - 1 ? '결승' : S.cup.length - i === 2 ? '4강' : S.cup.length - i === 3 ? '8강' : (i + 1) + '회전'}</small>${r.map(m => `<p class="${S.match && m.a === S.match.a && m.b === S.match.b && !m.w ? 'now' : ''}"><span class="${m.w && m.w === m.a ? 'w' : m.w ? 'l' : ''}">${m.a ? nm(m.a) : '…'}</span><span class="${m.w && m.w === m.b ? 'w' : m.w ? 'l' : ''}">${m.b ? nm(m.b) : i ? '…' : '부전승'}</span></p>`).join('')}</div>`).join('')}</div>` : ''; }
  const seg = (k, list, v) => `<div class="seg">${Object.entries(list).map(([id, [t, d]]) => `<button data-set="${k}" data-v="${id}" class="${String(v) === id ? 'on' : ''}"><b>${t}</b><small>${d}</small></button>`).join('')}</div>`;
  const vs = (cls = '', extra = () => '') => { const a = P(S.match.a), b = P(S.match.b); return `<div class="pvs ${cls}"><div class="side a" data-side="0" style="--c:${a?.col}">${face(a, 'big')}<b>${nm(S.match.a)}</b>${extra(a, 0)}</div><u>VS</u><div class="side b" data-side="1" style="--c:${b?.col}">${face(b, 'big')}<b>${nm(S.match.b)}</b>${extra(b, 1)}</div></div>`; };
  const gunRow = () => (S.kind === 'duel' ? '' : `<div class="pgun"><button data-gun="-1" aria-label="이전 총">‹</button><span>내 총 <b>${A.wname(A.weapon())}</b></span><button data-gun="1" aria-label="다음 총">›</button></div>`);
  const cheers = () => `<div class="pcheer">${CHEERS.map((c, i) => `<button data-cheer="${i}">${c}</button>`).join('')}</div>`;

  function view() {
    if (!S) return left
      ? `<div class="s-body"><label class="field"><span>내 이름</span><input id="ptName" maxlength="10" placeholder="이름을 적어요" autocomplete="off" value="${esc(A.myName(true))}"></label>
         ${note ? `<p class="l-status err">${nt(note)}</p>` : ''}
         <button data-do="host" class="opt"><span class="o-no">A</span><span class="o-txt"><b>대회 열기</b><small>방장이 돼서 친구들을 불러요</small></span></button>
         <div class="opt join"><span class="o-no">B</span><span class="o-txt"><b>대회 참가</b><small>QR을 찍었거나 4자리 코드를 알면</small></span><div class="l-join"><input id="ptCode" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off" value="${esc(A.invite())}"><button data-do="join" class="btn-sm">참가</button></div></div>
         <p class="c-tip">2~8명, 폰은 <b>각자 한 대씩</b>. 두 명이 붙는 동안 나머지는 생중계를 보면서 승자를 맞혀요.</p></div>`
      : `<div class="s-body"><p class="pwait"><i></i><span>${nt(note || '연결 중…')}</span></p></div>`;
    const bad = note ? `<p class="l-status err">${nt(note)}</p>` : '';
    if (S.phase === 'lobby') {
      const n = others().length;
      return `<div class="s-body">${bad}${hub ? `<div class="pcode"><canvas id="ptQr"></canvas><div><small>방 코드</small><b>${code}</b><span>친구 폰 <em>카메라로 QR</em>을 찍으면 바로 들어와요. <i class="rd${rly && rly.ready ? ' ok' : ''}">${rly && rly.ready ? 'LTE·5G 입장 준비됨' : 'LTE·5G 입장 준비 중…'}</i></span><button data-do="share" class="btn-sm">링크 보내기</button></div></div>` : `<p class="pwait"><i></i>방장이 시작하기를 기다리는 중…</p>`}
        <div class="pgrid">${S.players.map(p => `<div class="${p.on ? '' : 'off'}">${face(p, 'mid')}<b>${esc(p.name)}</b></div>`).join('')}${n < MAX ? '<div class="empty"><span class="pf mid"><b>+</b></span><b>빈자리</b></div>' : ''}</div>
        <button data-do="selfie" class="ghost-btn">${pics[me] ? '얼굴 카드 다시 찍기' : '만화 얼굴 카드 찍기'}</button>${gunRow()}
        ${hub ? `<h4>종목</h4>${seg('kind', KINDS, S.kind)}<h4>방식</h4>${seg('form', FORMS, S.form)}${S.form === 'king' ? `<div class="seg s3">${GOALS.king.map(([g, t]) => `<button data-set="goal" data-v="${g}" class="${S.goal === g ? 'on' : ''}"><b>${t}</b><small>${g}점</small></button>`).join('')}</div>` : ''}
        <button data-do="begin" class="cta" ${n < 2 ? 'disabled' : ''}><b>대회 시작!</b><small>${n < 2 ? '한 명 더 들어오면 시작할 수 있어요' : `${n}명 참가`}</small></button>` : `<p class="c-tip">종목 <b>${KINDS[S.kind][0]}</b> · 방식 <b>${FORMS[S.form][0]}</b></p>`}</div>`;
    }
    if (S.phase === 'ready') {
      const mine = isFighter(), rdy = S.match.rdy || {};
      return `<div class="s-body">${bad}<div class="pno">${S.match.final ? '결승전!!' : `제${S.match.no}경기`}<small>${KINDS[S.kind][0]}</small></div>
        ${vs(mine ? '' : 'pick', p => `<small class="${rdy[p.id] ? 'ok' : ''}">${rdy[p.id] ? '준비 완료!' : '준비 중…'}</small>${!mine && myPick === p.id ? '<em class="bet">내 예측!</em>' : ''}`)}
        ${mine ? `<p class="ptip"><b>3~5걸음 떨어져 마주 서세요.</b><br>${S.kind === 'duel' ? '신호는 “발사!” 목소리예요. 음량을 키워 주세요.' : '상대를 카메라에 담고 쏘세요.'}</p>${gunRow()}<button data-do="ready" class="cta" ${rdy[me] ? 'disabled' : ''}><b>${rdy[me] ? '상대를 기다리는 중…' : '준비 완료!'}</b></button>`
          : `<p class="ptip"><b>누가 이길까?</b> 카드를 누르세요. 맞히면 1점!<br><small>${S.match.voted || 0}명이 예측했어요</small></p>${cheers()}`}
        ${hub ? '<button data-do="skip" class="ghost-btn">자리에 없으면 건너뛰기</button>' : ''}${bracket()}${table()}</div>`;
    }
    if (S.phase === 'fight') {
      const pk = S.match.picks || {}, cnt = id => Object.values(pk).filter(v => v === id).length;
      return `<div class="s-body plive"><div class="pno">생중계<small id="plRule"></small></div>
        ${vs('live', (p, i) => `<div class="hpb"><i data-hp="${i}"></i></div><span class="pwn" data-win="${i}"></span><small>${cnt(p.id) ? `${cnt(p.id)}명이 응원 중` : ''}</small>${pk[me] === p.id ? '<em class="bet">내 예측!</em>' : ''}`)}
        <div class="plph" id="plPh">곧 시작!</div>${cheers()}${hub ? '<button data-do="stop" class="ghost-btn">경기 멈추고 무효로 하기</button>' : ''}${bracket()}${table()}</div>`;
    }
    if (S.phase === 'between' && S.last) {
      const q = S.last, W = P(q.w), mineP = q.prize.filter(z => z[0] === me);
      const line = q.why === 'left' ? `${ga(P(q.l)?.name || '상대')} 자리를 비웠어요` : q.why === 'quit' ? `${ga(P(q.l)?.name || '상대')} 기권했어요` : q.kept ? `왕좌를 지켰다! ${W.run ? W.run + '연승' : ''}` : S.form === 'king' ? '새로운 왕이다!' : S.over ? '우승!!' : '다음 라운드 진출!';
      return `<div class="s-body"><div class="pwin" style="--c:${W?.col}"><small>${esc(line)}</small>${face(W, 'huge')}<b>${nm(q.w)} 승리!</b><span>${q.score[q.a === q.w ? 0 : 1]} : ${q.score[q.a === q.w ? 1 : 0]}</span></div>
        <ul class="pprize">${q.prize.map(([id, n, t]) => `<li>${face(P(id))}<b>${nm(id)}</b><span>${esc(t)}</span><strong>+${n}</strong></li>`).join('')}</ul>${mineP.length ? '' : ''}
        ${q.honour ? `<p class="c-tip"><b>${nm(q.w)}</b> 3연승! 명예롭게 물러나고 줄 뒤에서 다시 도전해요.</p>` : ''}
        ${hub ? `<button data-do="next" class="cta"><b>${S.over ? '시상식으로!' : '다음 경기'}</b></button>` : ''}${cheers()}${bracket()}${table()}</div>`;
    }
    if (S.phase === 'final') {
      const c = P(S.champ);
      return `<div class="s-body"><div class="pwin champ" style="--c:${c?.col}"><small>거실배 최강자</small>${face(c, 'huge')}<b>${nm(S.champ)}</b><span>우승!!</span></div>
        <ul class="pprize aw">${(S.awards || []).map(([id, t, v]) => `<li>${face(P(id))}<b>${nm(id)}</b><span>${esc(v)}</span><strong>${esc(t)}</strong></li>`).join('')}</ul>${bracket()}${table()}
        ${A.book.size ? '<button data-do="book" class="ghost-btn">오늘의 만화책 보기</button>' : ''}
        ${hub ? '<button data-do="again" class="cta"><b>한 번 더!</b></button>' : ''}<button data-do="leave" class="ghost-btn">타이틀로</button></div>`;
    }
    return '';
  }
  function show(force) {
    if (!on) return;
    if (!S || (S.phase !== 'fight' && S.phase !== 'between')) fightNo = 0;
    if (S && S.phase === 'fight' && isFighter() && !fighting && fightNo !== S.match.no) { startFight(); return; }
    if (fighting && (!S || S.phase !== 'fight' || S.match.no !== fightNo)) { fighting = false; A.leave(); }
    if (fighting || sel) return;
    if (S && S.match && show.no !== S.match.no) { show.no = S.match.no; myPick = ''; }
    const key = S ? S.phase + S.no : left ? 'in' : 'wait'; if (S && show.key2 !== key) { show.key2 = key; turned(); }
    const html = view(); el.classList.remove('hidden'); $('.s-head small').textContent = S ? `방 코드 ${code}` : 'PARTY!';
    if (!force && html === shown) return; shown = html;
    const body = $('#ptBody'), old = body.firstElementChild, y = show.key === key && old ? old.scrollTop : 0, typed = document.activeElement && el.contains(document.activeElement) && document.activeElement.id ? [document.activeElement.id, document.activeElement.value] : null;
    body.innerHTML = html; if (body.firstElementChild) body.firstElementChild.scrollTop = y; show.key = key; body.classList.toggle('turn', show.last !== key); show.last = key;
    if (typed) { const f = $('#' + typed[0]); if (f) { f.value = typed[1]; f.focus(); } }
    const qr = $('#ptQr'); if (qr) drawQR(qr, joinUrl());
    if (S && S.phase === 'fight') showLive();
  }
  const PH = { count: '곧 시작!', intro: '결투 준비…', lower: '폰을 내리는 중…', hold: '쉿… 신호를 기다린다', go: '발사!!', fight: '교전 중!', over: '승부 결정!' };
  // once per page: medals and the comic page of the whole cup
  function turned() {
    if (S.phase === 'ready' && S.no === 1) A.book.reset();
    if (S.phase === 'between' && S.last && S.last.prize.some(z => z[0] === me && z[2] === '예측 성공')) A.medal('guess5');
    if (S.phase === 'final') { if (S.champ === me && S.players.length > 2) A.medal('cup'); A.book.finish({ mode: '파티 대회', head: `${P(S.champ)?.name || ''} 우승!`, line: `${S.players.length}명 참가 · ${S.no}경기` }); }
  }
  let fxSeen = 0;
  function showLive() {
    if (!live || !on || fighting || !S || S.phase !== 'fight') return;
    el.querySelectorAll('[data-hp]').forEach(e => { const i = +e.dataset.hp; e.style.width = Math.max(0, Math.min(100, live.hp[i] / live.max * 100)) + '%'; });
    el.querySelectorAll('[data-win]').forEach(e => { e.textContent = '★'.repeat(Math.min(5, live.win[+e.dataset.win] | 0)); });
    const ph = $('#plPh'); if (!ph) return; const t = live.ph === 'over' && live.ms && (live.ms[0] || live.ms[1]) ? [0, 1].map(i => `${esc((P(i ? S.match.b : S.match.a) || {}).name)} ${live.ms[i] ? (live.ms[i] / 1000).toFixed(3) + '초' : '—'}`).join(' / ') : PH[live.ph] || '';
    if (ph.innerHTML !== t) { ph.innerHTML = t; ph.className = 'plph ' + String(live.ph).replace(/\W/g, ''); }
    $('#plRule').textContent = live.rule || KINDS[S.kind][0];
    if (live.fx && live.fx[0] && live.fx[0] !== fxSeen) { fxSeen = live.fx[0]; const s = el.querySelector(`.pvs [data-side="${live.fx[1] ? 1 : 0}"]`); if (s) pop(s, live.fx[2], live.fx[3]); }
  }
  function pop(host, txt, k = 1) { const b = document.createElement('q'); b.className = 'pop k' + (Number(k) | 0); b.textContent = String(txt).slice(0, 12); b.style.left = 20 + Math.random() * 45 + '%'; b.style.top = 14 + Math.random() * 34 + '%'; host.append(b); setTimeout(() => b.remove(), 900); host.classList.remove('hit'); void host.offsetWidth; host.classList.add('hit'); }
  // cheers fly across every screen; fighters see them small, and never while a duel waits for its signal
  function cheerIn(m) {
    if (!on || (fighting && A.quiet())) return; const p = P(m.id); if (!p) return;
    const b = document.createElement('div'); b.className = 'cheer' + (fighting ? ' sm' : ''); b.style.setProperty('--c', p.col.replace(/[^#\w]/g, '')); b.innerHTML = `${face(p)}<span></span>`; b.lastChild.textContent = CHEERS[(m.i | 0) % CHEERS.length] || ''; b.style.left = 6 + Math.random() * 52 + '%';
    document.body.append(b); setTimeout(() => b.remove(), 2100);
  }

  // ---- a comic portrait from the front camera; it only travels between the phones in this room
  let toon2 = null;
  async function selfie() {
    if (sel) return; sel = true; Sfx.ui(1200); const box = document.createElement('div'); box.className = 'selfie';
    box.innerHTML = '<div class="sf-in"><h4>얼굴 카드</h4><div class="sf-pic"><video playsinline muted autoplay></video></div><p>이 방에 있는 폰에만 보여요. 저장되지 않아요.</p><button class="cta"><b>찰칵!</b></button><button class="ghost-btn">그만두기</button></div>'; document.body.append(box);
    const v = box.querySelector('video'), [snap, stop] = box.querySelectorAll('button'), was = document.body.classList.contains('toon'); let st = null, raf = 0, last = performance.now(), shut = false;
    const done = async () => { if (shut) return; shut = true; cancelAnimationFrame(raf); if (st) st.getTracks().forEach(t => t.stop()); if (toon2) toon2.set(false); document.body.classList.toggle('toon', was); box.remove(); sel = false; show(true); try { await A.camera(); } catch (e) { note = '뒷면 카메라를 다시 켜지 못했어요. 새로고침해 주세요.'; show(true); } };
    stop.onclick = done;
    try {
      A.stopCamera(); st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }); if (shut) { st.getTracks().forEach(t => t.stop()); return; } v.srcObject = st; await v.play().catch(() => {}); if (shut) return;
      if (!toon2) { toon2 = createToon(v); toon2.cv.id = ''; } else v.after(toon2.cv);
      toon2.set(true); document.body.classList.toggle('toon', was); toon2.cv.className = 'sf-cv';
      const loop = now => { raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; try { toon2.render(v, 260, 260, dt, '', { toon: 260, fps: 30 }); } catch (e) { /* plain video stays */ } }; raf = requestAnimationFrame(loop);
    } catch (e) { if (shut) return; box.querySelector('p').textContent = '앞면 카메라를 켤 수 없어요.'; snap.disabled = true; return; }
    snap.onclick = () => {
      const c = document.createElement('canvas'), n = c.width = c.height = 200, x = c.getContext('2d'), src = toon2.on ? toon2.cv : v, w = toon2.on ? src.width : v.videoWidth, h = toon2.on ? src.height : v.videoHeight, k = Math.min(w, h); if (!k) return;
      if (toon2.on) toon2.redraw(); x.translate(n, 0); x.scale(-1, 1); x.drawImage(src, (w - k) / 2, (h - k) / 2, k, k, 0, 0, n, n);
      let d = c.toDataURL('image/jpeg', 0.72); if (d.length > 50000) d = c.toDataURL('image/jpeg', 0.4); pics[me] = d; Sfx.ui(1900); toHub({ p: 'pic', d }); done();
    };
  }
  const joinUrl = () => { const u = new URL(location.href); u.hash = ''; const pr = u.searchParams.get('peer'); u.search = ''; u.searchParams.set('p', code); if (pr) u.searchParams.set('peer', pr); return u.href; };

  el.addEventListener('click', e => {
    const b = e.target.closest('button,[data-side]'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.set && hub && S.phase === 'lobby') { Sfx.ui(1300); S[d.set] = d.set === 'goal' ? Number(d.v) : d.v; push(); return; }
    if (d.cheer) { toHub({ p: 'cheer', i: +d.cheer }); Sfx.ui(1500); return; }
    if (d.gun) { const i = A.ids.indexOf(A.weapon()); A.setWeapon(A.ids[(i + Number(d.gun) + A.ids.length) % A.ids.length]); Sfx.reload(); toHub({ p: 'w', w: A.weapon() }); show(true); return; }
    if (d.side && S && S.phase === 'ready' && !isFighter()) { myPick = d.side === '0' ? S.match.a : S.match.b; Sfx.ui(1700); toHub({ p: 'pick', v: myPick }); show(true); return; }
    switch (d.do) {
      case 'host': case 'join': {
        const n = $('#ptName'); A.setName(n ? n.value : ''); const c = ($('#ptCode')?.value || '').trim(); if (d.do === 'join' && !/^\d{4}$/.test(c)) { $('#ptCode').focus(); Sfx.ui(300); return; }
        Sfx.ui(1200); left = false; note = '';
        A.enter().then(ok => { if (!ok) { left = true; return; } on = true; clearInterval(beatT); lastBeat = Date.now(); beatT = setInterval(beat, 2000); if (d.do === 'host') { tries = 0; open(); show(true); } else join(c); }); break;
      }
      case 'share': { const url = joinUrl(); Sfx.ui(1400); if (navigator.share) navigator.share({ title: '헥사 스트라이크 대회', url }).catch(() => {}); else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => { b.textContent = '복사됨!'; }, () => {}); break; }
      case 'selfie': selfie(); break;
      case 'book': A.book.open(); break;
      case 'begin': Sfx.ui(1500); note = ''; begin(); break;
      case 'ready': Sfx.ui(1700); toHub({ p: 'ready' }); break;
      case 'skip': if (S.phase === 'ready') { const m = S.match, off = !m.rdy[m.a] ? m.a : !m.rdy[m.b] ? m.b : ''; if (!off) { start(); break; } if (S.form === 'cup') settle(off === m.a ? m.b : m.a, 'left'); else { if (S.king === off) S.king = ''; S.queue = S.queue.filter(id => id !== off); S.queue.push(off); pair(); } } break;
      case 'stop': if (S.phase === 'fight') pair(); break;
      case 'next': next(); break;
      case 'again': S.phase = 'lobby'; S.match = null; push(); break;
      case 'leave': case 'close': if (!on) { A.close(); break; } if (S && S.phase !== 'final' && S.players.length > 1 && !confirm(hub ? '방장이 나가면 대회가 끝나요. 나갈까요?' : '대회에서 나갈까요?')) break; A.title(); break;
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on && !hub && !left && (!up || !up.open)) { tries = 0; join(code, true); } });
  stayFound(() => (on && hub ? peer : null), () => (on && hub ? rly : null));
  addEventListener('pagehide', () => { if (on && hub) cast({ p: 'bye' }); });

  return {
    get on() { return on; }, get fighting() { return fighting; }, get state() { return S; },
    // the entry sheet, before any camera is on
    sheet() { on = false; left = true; S = null; note = ''; me = (store.get('yg-pid') || '') || Math.random().toString(36).slice(2, 12); store.set('yg-pid', me); shown = ''; el.classList.remove('hidden'); $('#ptBody').innerHTML = view(); $('.s-head small').textContent = 'PARTY!'; },
    hide() { el.classList.add('hidden'); }, matchOver, forfeit,
    quit() {
      if (!on) return; if (hub) cast({ p: 'bye' }); else toHub({ p: 'leave' }); on = false; left = true; fighting = false; clearInterval(beatT); timers.forEach(clearTimeout); timers.clear(); clearAuto(); clearTimeout(join.t); store.set('yg-party', null);
      const p = peer, q = up, r = rly; peer = null; up = null; rly = null; setTimeout(() => { if (q) try { q.close(); } catch (e) { /* gone */ } if (r) r.end(); if (p) try { p.destroy(); } catch (e) { /* gone */ } }, 250); conns.clear(); S = null; L = live = null; hub = false; fightNo = 0; fxSeen = 0; for (const k in pics) if (k !== me) delete pics[k]; el.classList.add('hidden'); document.querySelectorAll('.selfie').forEach(x => x.remove()); sel = false;
    },
  };
}
