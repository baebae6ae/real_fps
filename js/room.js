// Rooms. The phone that opens one makes up a long secret that only the QR code and the link carry. Everybody meets on our own small
// server (server/worker.js), which passes on bytes sealed with a key made from that secret and cannot read them. A joining phone is in
// at once; meanwhile the two phones look for a direct way (WebRTC) and move over to it, and back when it breaks.
// A Line is what the game sees: open, send, close, on('data' | 'close'). Messages are numbered, kept until the other phone has
// them and sent again after a change of way, so nothing is lost, doubled or out of order.
const SERVER = 'wss://hexa-room.eowns0606.workers.dev';
const BEAT = 2000, QUIET = 14000, enc = new TextEncoder(), dec = new TextDecoder(), S = () => crypto.subtle;
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join(''), rid = () => hex(crypto.getRandomValues(new Uint8Array(8)));
const Q = new URLSearchParams(location.search), local = /^(127\.0\.0\.1|localhost):\d+$/;
const server = () => { const q = Q.get('srv'); return q && local.test(q) ? 'ws://' + q : SERVER; };          // ?srv=127.0.0.1:8787 is for tests on the same machine
export const newSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');

// ---- invitations: …/real_fps/#p<secret> (p party, v 1:1, d duel). What follows # stays in the phone, no server sees it
export const link = (kind, secret) => { const u = new URL(location.href); u.hash = ''; if (!Q.has('srv')) u.search = ''; return u.href.replace(/#$/, '') + '#' + kind + secret; };
export function readLink(url) {
  let u; try { u = new URL(url, location.href); } catch (e) { return null; }
  const m = /^#([pvd])([\w-]{22})$/.exec(u.hash); return m && u.origin === location.origin && u.pathname.replace(/index\.html$/, '') === location.pathname.replace(/index\.html$/, '') ? { kind: m[1], secret: m[2] } : null;
}

async function keys(kind, secret) {
  const h = p => S().digest('SHA-256', enc.encode(`hexa-strike|${p}|${kind}|${secret}`));
  return { room: hex(await h('room')).slice(0, 32), key: await S().importKey('raw', await h('key'), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
async function seal(key, tag, o) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await S().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(tag) }, key, enc.encode(JSON.stringify(o)))), r = new Uint8Array(12 + c.length);
  r.set(iv); r.set(c, 12); return r;
}
const unseal = async (key, tag, b) => JSON.parse(dec.decode(await S().decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: enc.encode(tag) }, key, b.slice(12))));

// ---- the web socket to the server: comes back by itself, at once when the phone wakes up or gets its internet back
class Sock {
  constructor(url, got, state) {
    Object.assign(this, { url, got, state, ready: false, dead: false, fails: 0 }); this.dial();
    this.see = () => { if (!document.hidden) this.wake(); }; document.addEventListener('visibilitychange', this.see); addEventListener('online', this.see);
    this.pt = setInterval(() => { if (!this.ready) return; if (Date.now() - this.at > 25000) this.drop(); else this.put('?'); }, 10000);
  }
  dial() {
    if (this.dead) return; clearTimeout(this.rt); let ws; try { ws = this.ws = new WebSocket(this.url); } catch (e) { return; } ws.binaryType = 'arraybuffer'; this.at = Date.now();
    this.slow = setTimeout(() => { if (ws === this.ws && ws.readyState !== 1) this.drop(); }, 8000);
    ws.onopen = () => { if (ws !== this.ws) return; clearTimeout(this.slow); this.ready = true; this.fails = 0; this.at = Date.now(); this.state(true); };
    ws.onmessage = e => { if (ws !== this.ws) return; this.at = Date.now(); if (e.data !== '!') this.got(typeof e.data === 'string' ? e.data : new Uint8Array(e.data)); };
    ws.onclose = e => { if (ws === this.ws) this.drop(e.code); }; ws.onerror = () => {};
  }
  drop(code) {
    const ws = this.ws, was = this.ready; this.ws = null; this.ready = false; clearTimeout(this.slow); if (ws) try { ws.close(); } catch (e) { /* gone */ }
    if (this.dead) return; if (code === 4002) this.full = true; if (was) this.state(false); clearTimeout(this.rt); this.rt = setTimeout(() => this.dial(), Math.min(8000, 700 * 2 ** this.fails++) * (0.8 + Math.random() * 0.4));
  }
  put(m) { if (!this.ready) return false; try { this.ws.send(m); return true; } catch (e) { return false; } }
  wake() { this.fails = 0; if (this.dead || this.ready && Date.now() - this.at < 12000) { this.put('?'); return; } if (this.ready || !this.ws) { this.drop(); this.dial(); } }
  end() { this.dead = true; clearTimeout(this.rt); clearTimeout(this.slow); clearInterval(this.pt); document.removeEventListener('visibilitychange', this.see); removeEventListener('online', this.see); const ws = this.ws; this.ws = null; this.ready = false; if (ws) try { ws.close(); } catch (e) { /* gone */ } }
}

class Line {
  constructor(sock, id, key, host) {
    Object.assign(this, { sock, id, key, host, open: true, h: {}, out: 0, sent: [], seen: 0, told: 0, hold: new Map(), at: Date.now(), last: 0, pics: [], pc: null, dc: null, direct: false, tries: 0, sq: Promise.resolve() });
    let beat = Date.now(); this.t = setInterval(() => {
      const now = Date.now(); if (now - beat > 7000) this.at = now; beat = now;               // this phone slept: the silence was its own
      if (now - this.at > QUIET) { this.shut(); return; }
      if (this.direct && now - this.at > 5000 && this.sock.ready) this.leave();
      if (this.sent.length && now - this.sent[0].at > 2500) this.again(); else if (this.seen !== this.told || now - this.last > 3500) this.pass({});
    }, BEAT);
    if (!host) this.seek(300);
  }
  on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; }
  emit(e, v) { for (const f of this.h[e] || []) f(v); }
  // faces only ever travel directly from phone to phone: they wait until there is such a way
  send(m) { if (!this.open) return; if (m && m.p === 'pic' && !this.direct) { this.pics = this.pics.filter(q => q.id !== m.id); this.pics.push(m); return; } this.push({ m }); }
  push(o) { o.n = ++this.out; this.sent.push({ o, at: Date.now() }); this.pass(o); }
  again() { const now = Date.now(); for (const s of this.sent.slice(0, 40)) { s.at = now; this.pass(s.o); } }
  pass(o) {
    this.last = Date.now(); this.told = this.seen; const m = { ...o, a: this.seen };
    if (this.direct) try { this.dc.send(JSON.stringify(m)); return; } catch (e) { this.leave(); if (o.n) return; }
    this.sq = this.sq.then(async () => { const b = await seal(this.key, (this.host ? 'h' : 'g') + this.id, m); if (!this.host) { this.sock.put(b); return; } const r = new Uint8Array(16 + b.length); r.set(enc.encode(this.id)); r.set(b, 16); this.sock.put(r); }).catch(() => {});
  }
  take(o) {
    if (!this.open || !o || typeof o !== 'object') return; this.at = Date.now(); if (o.gone) { this.shut(); return; }
    if (o.a >= 0) while (this.sent.length && this.sent[0].o.n <= o.a) this.sent.shift();
    if (!(o.n > this.seen) || this.hold.size > 400) return; this.hold.set(o.n, o);
    while (this.open && this.hold.has(this.seen + 1)) { const q = this.hold.get(++this.seen); this.hold.delete(this.seen); if (q.bye) this.shut(); else if (q.s) this.sign(q.s).catch(() => {}); else if ('m' in q) this.emit('data', q.m); }
  }
  // ---- the direct way: the joining phone calls, the host answers
  rtc() {
    this.unrtc(); const pc = this.pc = new RTCPeerConnection({ iceServers: ICE }); pc.late = [];
    pc.onicecandidate = e => { if (pc === this.pc && e.candidate && this.open) this.push({ s: { k: pc.k, c: e.candidate.toJSON() } }); };
    pc.onconnectionstatechange = () => { if (pc !== this.pc) return; const st = pc.connectionState; if (st === 'connected') this.move(); else if (st === 'disconnected') this.leave(); else if (st === 'failed') { this.leave(); if (!this.host) this.seek(6000); } };
    return pc;
  }
  wire(dc) { this.dc = dc; dc.onopen = () => { if (dc === this.dc) this.move(); }; dc.onclose = () => { if (dc === this.dc) { this.leave(); if (!this.host) this.seek(4000); } }; dc.onmessage = e => { if (dc !== this.dc) return; let o; try { o = JSON.parse(e.data); } catch (x) { return; } this.take(o); }; }
  move() { if (!this.open || this.direct || !this.dc || this.dc.readyState !== 'open') return; this.direct = true; this.tries = 0; this.again(); for (const m of this.pics.splice(0)) this.push({ m }); }
  leave() {
    if (!this.direct) return; this.direct = false;
    for (const s of this.sent) if (s.o.m && s.o.m.p === 'pic') { this.pics.push(s.o.m); s.o = { n: s.o.n }; }          // a face on its way waits for the next direct way, its number goes on empty
    this.again();
  }
  seek(ms) {
    clearTimeout(this.st); if (!window.RTCPeerConnection || this.tries >= 4) return;
    this.st = setTimeout(async () => { if (!this.open || this.direct) return; this.tries++; try { const pc = this.rtc(); pc.k = rid(); this.wire(pc.createDataChannel('hexa')); const d = await pc.createOffer(); await pc.setLocalDescription(d); if (pc === this.pc) this.push({ s: { k: pc.k, d: { type: d.type, sdp: d.sdp } } }); } catch (e) { /* the way through the server stays */ } }, ms);
  }
  async sign(s) {
    if (this.host && s.d && s.d.type === 'offer') {
      const pc = this.rtc(); pc.k = s.k; pc.ondatachannel = e => { if (pc === this.pc) this.wire(e.channel); };
      await pc.setRemoteDescription(s.d); const late = pc.late; pc.late = null; for (const c of late) pc.addIceCandidate(c).catch(() => {});
      const d = await pc.createAnswer(); await pc.setLocalDescription(d); if (pc === this.pc) this.push({ s: { k: pc.k, d: { type: d.type, sdp: d.sdp } } }); return;
    }
    const pc = this.pc; if (!pc || pc.k !== s.k) return;
    if (s.d) { await pc.setRemoteDescription(s.d); const late = pc.late || []; pc.late = null; for (const c of late) pc.addIceCandidate(c).catch(() => {}); } else if (s.c) { if (pc.late) pc.late.push(s.c); else pc.addIceCandidate(s.c).catch(() => {}); }
  }
  unrtc() { const pc = this.pc; this.pc = this.dc = null; this.direct = false; if (pc) try { pc.close(); } catch (e) { /* closed */ } }
  shut() { if (!this.open) return; this.open = false; clearInterval(this.t); clearTimeout(this.st); setTimeout(() => this.unrtc(), 300); this.emit('close'); }
  close() { if (!this.open) return; this.push({ bye: 1 }); this.shut(); }
}

// the phone that opened the room: got(line) for each phone that comes in, state(true/false) when friends can / cannot come in
export function hostRoom(kind, secret, got, state = () => {}) {
  const lines = new Map(), me = rid(); let sock = null, dead = false, key = null, t = setTimeout(() => state(false), 6000);
  keys(kind, secret).then(k => {
    if (dead) return; key = k.key;
    sock = new Sock(`${server()}/r/${k.room}?h=${me}`, async b => {
      if (typeof b === 'string') return; const id = dec.decode(b.slice(0, 16)); let o; try { o = await unseal(key, 'g' + id, b.slice(16)); } catch (e) { return; } if (dead) return;
      let l = lines.get(id);
      if (!l) { if (!o.hi) { seal(key, 'h' + id, { gone: 1 }).then(s => { const r = new Uint8Array(16 + s.length); r.set(enc.encode(id)); r.set(s, 16); sock.put(r); }); return; } l = new Line(sock, id, key, true); lines.set(id, l); l.on('close', () => lines.delete(id)); l.pass({}); got(l); }
      else if (o.hi) l.pass({});
      l.take(o);
    }, up => { clearTimeout(t); if (up) { for (const l of lines.values()) l.again(); state(true); } else t = setTimeout(() => state(false), 4000); });
  }).catch(() => state(false));
  return { get ready() { return !!(sock && sock.ready); }, end() { dead = true; clearTimeout(t); for (const l of [...lines.values()]) l.close(); setTimeout(() => { if (sock) sock.end(); }, 400); } };
}
// a joining phone. got(line) once the host's phone has answered, else fail('net' | 'host' | 'away' | 'full')
export function joinRoom(kind, secret, got, fail, ms = 10000) {
  const id = rid(); let sock = null, line = null, dead = false, here = null, hi = 0; const stop = () => { dead = true; clearTimeout(tm); clearInterval(hi); if (sock) sock.end(); };
  const tm = setTimeout(() => { if (line || dead) return; const why = !sock || !sock.ready ? (sock && sock.full ? 'full' : 'net') : here ? 'host' : 'away'; stop(); fail(why); }, ms);
  keys(kind, secret).then(({ room, key }) => {
    if (dead) return; const hello = () => { if (!line && here && !dead) seal(key, 'g' + id, { hi: 1 }).then(b => { if (sock) sock.put(b); }); }; hi = setInterval(hello, 1500);
    sock = new Sock(`${server()}/r/${room}?g=${id}`, async b => {
      if (typeof b === 'string') { here = b === '+'; hello(); if (here && line) line.again(); return; }
      let o; try { o = await unseal(key, 'h' + id, b); } catch (e) { return; } if (dead) return;
      if (!line) { if (o.gone) return; clearTimeout(tm); clearInterval(hi); line = new Line(sock, id, key, false); line.on('close', () => { dead = true; setTimeout(() => sock.end(), 400); }); got(line); }
      line.take(o);
    }, up => { if (up && line) line.again(); });
  }).catch(() => { if (!dead && !line) { stop(); fail('net'); } });
  return { end() { if (line) line.close(); else if (!dead) stop(); } };
}
export const whyText = (why, who = '방장') => ({
  net: '서버에 연결하지 못했어요. 와이파이나 데이터가 켜져 있는지 봐 주세요.', full: '방이 가득 찼어요.',
  host: `${who} 폰이 대답하지 않아요. ${who} 폰에서 <b>이 게임 화면을 켜 두었는지</b> 봐 주세요.`, away: `${who} 폰이 방에 없어요. ${who} 폰에서 <b>게임 화면이 켜져 있는지</b>, 방을 새로 만들지는 않았는지 봐 주세요.`,
})[why] || '연결하지 못했어요. 다시 해 보세요.';
