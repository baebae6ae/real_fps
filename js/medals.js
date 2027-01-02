// Medals for things that happen while playing, and paint jobs for the guns that the medals unlock. Looks only: a paint
// never changes how a weapon shoots. Nothing expires and nothing asks the player to come back every day.
const KEY = 'yg-medals';
// id, name, what to do, goal, colour. The counter with the same id is raised by main.js through note()
export const MEDALS = [
  ['first', '첫 명중', '사람을 처음 맞힌다', 1, '#7dff2e'], ['hit500', '방아쇠 중독', '사람을 500번 맞힌다', 500, '#ff9a1a'], ['head50', '정조준', '머리를 50번 맞힌다', 50, '#ffd91a'],
  ['streak30', '멈출 수 없다', '30연속 명중', 1, '#ff5a6e'], ['far', '원거리 저격', '멀리 있는 사람의 머리를 맞힌다', 1, '#7fe6ff'], ['duck', '방벽의 달인', '방벽으로 20발 막는다', 20, '#ffc21a'],
  ['win1', '첫 승리', '1:1 대전에서 이긴다', 1, '#ff1f45'], ['win10', '거실의 지배자', '1:1 대전 10승', 10, '#c30022'], ['clutch', '기사회생', '체력 50 이하로 라운드를 따낸다', 1, '#ff7ad1'], ['perfect', '무결점', '한 대도 안 맞고 라운드를 따낸다', 1, '#fff'],
  ['quick', '번개 손', '결투에서 0.5초 안에 맞힌다', 1, '#ffe14a'], ['duel10', '서부의 별', '결투 10승', 10, '#d98a3a'], ['hunt', '전설의 총잡이', '혼자 결투에서 현상범 10명을 모두 잡는다', 1, '#c98a4a'],
  ['ch1', '거실 수호자', '이형체 훈련 1장 돌파', 1, '#4a8cff'], ['ch2', '그림자 사냥꾼', '이형체 훈련 2장 돌파', 1, '#d81b72'], ['ch3', '심연을 닫은 자', '이형체 훈련 3장 돌파', 1, '#9a66ff'], ['srank', 'S등급', '이형체 훈련에서 S등급', 1, '#ffd91a'], ['wave10', '끝없는 싸움', '무한 습격 10파 도달', 1, '#ff7a00'],
  ['kill300', '이형체 청소부', '이형체 300마리 격파', 300, '#19d8d0'], ['crate', '택배 왔습니다', '보급 상자 10개 열기', 10, '#7dff2e'], ['daily5', '오늘도 출근', '서로 다른 날의 오늘의 작전 5번', 5, '#34d6ff'],
  ['guns9', '무기 박사', '서로 다른 총 10종으로 명중시킨다', 10, '#b46bff'], ['rules8', '뭐든지 덤벼', '돌발 규칙 8종류를 겪는다', 8, '#ff7a00'], ['cup', '대회 우승', '파티 대회에서 우승한다', 1, '#ffd91a'], ['guess5', '예언자', '대회에서 승자를 5번 맞힌다', 5, '#c9b4ff'],
  ['roul1', '강심장', '러시안룰렛을 한 판 한다', 1, '#c98a4a'], ['bomb1', '폭탄 처리반', '폭탄 돌리기를 한 판 한다', 1, '#ff7a00'],
].map(([id, name, how, goal, col]) => ({ id, name, how, goal, col }));
// paint: colours of the coloured armour plates; need = medals
export const PAINTS = [
  { id: '', name: '기본 색', need: 0 }, { id: 'lemon', name: '레몬', need: 2, a: 0xffc400, b: 0xffe67a, o: 0x1f6dff }, { id: 'mint', name: '민트 소다', need: 4, a: 0x12b886, b: 0x8cf5cf, o: 0xff5a8c },
  { id: 'crimson', name: '토마토 폭탄', need: 7, a: 0xe0142f, b: 0xff7a86, o: 0xffd91a }, { id: 'ink', name: '먹물', need: 10, a: 0x24222e, b: 0x5c566e, o: 0xff1f45 }, { id: 'bubble', name: '풍선껌', need: 14, a: 0xff6bb5, b: 0xffc1e1, o: 0x34d6ff }, { id: 'gold', name: '황금판', need: 19, a: 0xf0a400, b: 0xffe680, o: 0xffffff },
];
export function createMedals({ Sfx, setPaint, quiet }) {
  let d = {}; try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { d = {}; } d.n = Object(d.n); d.got = Object(d.got); d.set = Object(d.set); if (d.got.party1 && !d.got.roul1) d.got.roul1 = d.got.party1; d.p = typeof d.p === 'string' ? d.p : '';
  let dirty = false, q = [], showing = false; const save = () => { dirty = false; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode */ } };
  const num = id => (Array.isArray(d.set[id]) ? d.set[id].length : Number(d.n[id]) || 0), count = () => MEDALS.filter(m => d.got[m.id]).length;
  function check(id) { const m = MEDALS.find(x => x.id === id); if (!m || d.got[id] || num(id) < m.goal) return; const was = count(); d.got[id] = Date.now(); save(); q.push(m); const p = PAINTS.find(x => x.need > was && x.need <= was + 1); if (p) q.push({ paint: p }); next(); }
  function next() {
    if (showing || !q.length) return; if (quiet()) { setTimeout(next, 1500); return; } const m = q.shift(); showing = true;
    const b = document.createElement('div'); b.className = 'medal-toast'; b.innerHTML = m.paint ? `<i style="--c:#${m.paint.a.toString(16).padStart(6, '0')}">색</i><span><small>새 도색을 얻었다!</small><b>${m.paint.name}</b></span>` : `<i style="--c:${m.col}">★</i><span><small>메달 획득!</small><b>${m.name}</b></span>`;
    document.body.append(b); Sfx.ui(1500); setTimeout(() => Sfx.ui(2000), 110); setTimeout(() => { b.remove(); showing = false; next(); }, 2600);
  }
  const X = {
    count, total: MEDALS.length, get paint() { return d.p; },
    add(id, n = 1) { if (d.got[id] && id !== 'hit500') return; d.n[id] = num(id) + n; dirty = true; check(id); },
    collect(id, v) { if (d.got[id]) return; const s = Array.isArray(d.set[id]) ? d.set[id] : (d.set[id] = []); if (!s.includes(v)) { s.push(v); save(); check(id); } },
    flush() { if (dirty) save(); },
    apply() { const p = PAINTS.find(x => x.id === d.p && x.need <= count()) || PAINTS[0]; setPaint(p.id ? p : null); return p; },
    render(host) {
      const c = count(); host.innerHTML = `<div class="md-top"><b>${c}</b><span>/ ${MEDALS.length}개<br>모은 메달</span></div><h4>총 도색 <small>보기만 바뀌고 세기는 똑같아요</small></h4><div class="paints">${PAINTS.map(p => `<button data-paint="${p.id}" class="${p.id === d.p ? 'on' : ''} ${p.need > c ? 'lock' : ''}" ${p.need > c ? 'disabled' : ''}><i style="--a:#${(p.a || 0x6d2fe0).toString(16).padStart(6, '0')};--b:#${(p.b || 0x9a66ff).toString(16).padStart(6, '0')};--o:#${(p.o || 0xff7a0a).toString(16).padStart(6, '0')}"></i><b>${p.name}</b><small>${p.need > c ? `메달 ${p.need}개` : p.id === d.p ? '사용 중' : '바꾸기'}</small></button>`).join('')}</div><h4>메달</h4><ul class="medals">${MEDALS.map(m => { const g = d.got[m.id], v = Math.min(num(m.id), m.goal); return `<li class="${g ? 'got' : ''}"><i style="--c:${m.col}">★</i><div><b>${m.name}</b><small>${m.how}</small>${!g && m.goal > 1 ? `<u><s style="width:${v / m.goal * 100}%"></s></u>` : ''}</div>${!g && m.goal > 1 ? `<em>${v}/${m.goal}</em>` : g ? '<em>획득!</em>' : ''}</li>`; }).join('')}</ul>`;
    },
    choose(id) { const p = PAINTS.find(x => x.id === id); if (!p || p.need > count()) return false; d.p = id; save(); X.apply(); return true; },
  };
  addEventListener('pagehide', X.flush); document.addEventListener('visibilitychange', () => { if (document.hidden) X.flush(); }); return X;
}
