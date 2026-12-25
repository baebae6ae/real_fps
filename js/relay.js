// The way round for phones that cannot reach each other directly (two phones on mobile data): the messages travel through free
// public message servers (MQTT over a web socket). Each pair of phones agrees on a key of its own first, so the servers only see
// scrambled bytes. A Line looks like a PeerJS connection: open, send, close, on('open' | 'data' | 'close').
const OPEN = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const PING = 4000, QUIET = 15000, enc = new TextEncoder(), dec = new TextDecoder(), S = () => crypto.subtle;
const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join(''), rid = () => hex(crypto.getRandomValues(new Uint8Array(8)));
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export function servers() {
  const q = new URLSearchParams(location.search), r = q.get('relay'); if (!window.WebSocket || !window.crypto || !crypto.subtle) return [];
  return r ? r.split(',').filter(u => /^wss?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u)) : q.get('peer') ? [] : OPEN;       // ?relay= is for tests on the same machine
}
// said after a failed join: how far the way round got
export const roundNote = why => (why === 'net' ? ' (데이터용 우회 서버에 연결하지 못했어요)' : why === 'host' ? ' (데이터용 우회 서버에서도 방장 폰을 못 찾았어요)' : '');
const topic = async (room, code) => 'hx3/' + hex(await S().digest('SHA-256', enc.encode(`hexa-strike|${room}|${code}`))).slice(0, 40);

// ---- the little of MQTT 3.1.1 that is needed: connect, subscribe, publish (QoS 0), ping
class Mq {
  constructor(url, sub, got, state) {
    this.url = url; this.sub = sub; this.got = got; this.state = state; this.ready = this.dead = false; this.buf = new Uint8Array(0); this.dial();
  }
  dial() {
    if (this.dead) return; clearTimeout(this.rt); this.ready = false; this.buf = new Uint8Array(0); let ws; try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch (e) { return; } ws.binaryType = 'arraybuffer';
    const slow = setTimeout(() => ws.close(), 9000), gone = () => { clearTimeout(slow); clearInterval(this.pt); if (ws !== this.ws) return; this.ws = null; const was = this.ready; this.ready = false; if (this.dead) return; if (was) this.state(false); this.rt = setTimeout(() => this.dial(), 2500); };
    ws.onopen = () => { const id = this.str('hx' + rid()); this.put(0x10, [...this.str('MQTT'), 4, 2, 0, 40, ...id]); };
    ws.onmessage = e => { this.at = Date.now(); if (ws === this.ws) this.read(new Uint8Array(e.data), slow); };
    ws.onclose = gone; ws.onerror = () => {};
    this.at = Date.now(); clearInterval(this.pt); this.pt = setInterval(() => { if (Date.now() - this.at > 32000) { ws.close(); gone(); } else if (this.ready) this.put(0xC0, []); }, 12000);
  }
  str(s) { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  put(head, body) {
    if (!this.ws || this.ws.readyState !== 1) return false; const len = []; let n = body.length; do { len.push((n % 128) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n);
    const o = new Uint8Array(1 + len.length + body.length); o[0] = head; o.set(len, 1); o.set(body, 1 + len.length); try { this.ws.send(o); return true; } catch (e) { return false; }
  }
  pub(t, data) { const h = this.str(t), o = new Uint8Array(h.length + data.length); o.set(h); o.set(data, h.length); return this.ready && this.put(0x30, o); }
  read(d, slow) {
    const all = new Uint8Array(this.buf.length + d.length); all.set(this.buf); all.set(d, this.buf.length); let p = 0;
    for (;;) {
      let q = p + 1, n = 0, m = 1, ok = false; while (q < all.length && q < p + 5) { const b = all[q++]; n += (b & 127) * m; m *= 128; if (!(b & 128)) { ok = true; break; } } if (!ok || all.length < q + n) break;
      const kind = all[p] >> 4, b = all.subarray(q, q + n); p = q + n;
      if (kind === 2) { if (b[1] === 0) this.put(0x82, [0, 1, ...this.str(this.sub), 0]); else this.ws.close(); }
      else if (kind === 9) { clearTimeout(slow); if (b[2] < 128) { this.ready = true; this.state(true); } }
      else if (kind === 3) { this.got(b.slice(2 + b[0] * 256 + b[1])); }
    }
    this.buf = all.slice(p);
  }
  // after the phone was asleep or in another app
  wake() { if (!this.ready || Date.now() - this.at > 14000) { const w = this.ws; this.ws = null; if (w) try { w.close(); } catch (e) { /* gone */ } if (this.ready) { this.ready = false; this.state(false); } this.dial(); } }
  end() { this.dead = true; clearTimeout(this.rt); clearInterval(this.pt); const w = this.ws; this.ws = null; this.ready = false; if (w) setTimeout(() => { try { w.close(); } catch (e) { /* gone */ } }, 300); }
}

const pair = () => S().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
const pub = async k => b64(await S().exportKey('raw', k.publicKey));
async function agree(mine, theirs, base) {
  const p = await S().importKey('raw', un64(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []), bits = await S().deriveBits({ name: 'ECDH', public: p }, mine.privateKey, 256), a = new Uint8Array(bits), t = enc.encode(base), all = new Uint8Array(a.length + t.length);
  all.set(a); all.set(t, a.length); return S().importKey('raw', await S().digest('SHA-256', all), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// bytes on the way: 0 + JSON (greeting) or 1 + guest number (16 characters) + iv (12) + scrambled { n: running number, m: message }
const plain = o => { const b = enc.encode(JSON.stringify(o)), r = new Uint8Array(b.length + 1); r.set(b, 1); return r; };

class Line {
  constructor(mq, to, id, key, side) {
    Object.assign(this, { mq, to, id, key, side, open: true, relay: true, h: {}, out: 0, seen: 0, sq: Promise.resolve(), rq: Promise.resolve(), at: Date.now(), last: 0 });
    let beat = Date.now(); this.t = setInterval(() => { const now = Date.now(); if (now - beat > 7000) this.at = now; beat = now; if (now - this.at > QUIET) { this.shut(); return; } if (now - this.last > PING - 500) this.push({ k: 1 }); }, PING / 2);
  }
  on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; }
  emit(e, v) { for (const f of this.h[e] || []) f(v); }
  // faces never take this way: they only travel directly from phone to phone
  send(m) { if (this.open && !(m && m.p === 'pic')) this.push({ m }); }
  push(o) {
    o.n = ++this.out; this.last = Date.now(); const text = enc.encode(JSON.stringify(o));
    this.sq = this.sq.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await S().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(this.side) }, this.key, text)), r = new Uint8Array(29 + c.length);
      r[0] = 1; r.set(enc.encode(this.id), 1); r.set(iv, 17); r.set(c, 29); this.mq.pub(this.to, r);
    }).catch(() => {});
  }
  take(b) {
    this.rq = this.rq.then(async () => {
      const o = JSON.parse(dec.decode(await S().decrypt({ name: 'AES-GCM', iv: b.slice(17, 29), additionalData: enc.encode(this.side === 'h' ? 'g' : 'h') }, this.key, b.slice(29)))); if (!this.open || !(o.n > this.seen)) return;
      this.seen = o.n; this.at = Date.now(); if (this.first) { const f = this.first; this.first = null; if (!o.bye) f(); } if (o.bye) this.shut(); else if ('m' in o) this.emit('data', o.m);
    }).catch(() => {});
  }
  shut() { if (!this.open) return; this.open = false; clearInterval(this.t); this.emit('close'); }
  close() { if (!this.open) return; this.push({ bye: 1 }); this.shut(); }
}

// the phone that opened the room listens on every server; got(line) for each phone that comes in this way
export function relayHost(room, code, got) {
  const lines = new Map(); let mqs = [], dead = false;
  (async () => {
    const list = servers(); if (!list.length) return; const base = await topic(room, code), keys = await pair(), mine = await pub(keys); if (dead) return;
    mqs = list.map(u => { const mq = new Mq(u, base + '/h', async b => {
      if (b[0] === 1) { const l = lines.get(dec.decode(b.slice(1, 17))); if (l && l.mq === mq) l.take(b); return; } if (b[0] !== 0 || b.length > 400) return;
      try {
        const m = JSON.parse(dec.decode(b.slice(1))); if (!/^[0-9a-f]{16}$/.test(m.g)) return; const old = lines.get(m.g);
        if (!old) { if (lines.size > 40) return; lines.set(m.g, { take() {} }); const key = await agree(keys, m.k, base), l = new Line(mq, base + '/' + m.g, m.g, key, 'h'); if (dead) { l.shut(); return; } lines.set(m.g, l); l.on('close', () => lines.delete(m.g)); mq.pub(l.to, plain({ k: mine })); l.first = () => got(l); }          // a phone asks on every server but only speaks on the one it keeps
        else if (old.mq === mq) mq.pub(base + '/' + m.g, plain({ k: mine }));                       // the answer got lost: once more
      } catch (e) { /* not from this game */ }
    }, up => { if (!up) for (const l of [...lines.values()]) if (l.mq === mq) l.shut(); }); return mq; });
  })().catch(() => {});
  return { wake() { mqs.forEach(m => m.wake()); }, get ready() { return mqs.filter(m => m.ready).length; }, end() { dead = true; for (const l of [...lines.values()]) if (l.close) l.close(); setTimeout(() => mqs.forEach(m => m.end()), 200); } };
}
// a joining phone asks on every server; the first one through which the host answers is kept. fail(): nobody answered
export function relayJoin(room, code, got, fail, ms = 8000) {
  let mqs = [], dead = false, line = null, tm = 0, again = 0; const stop = keep => { clearTimeout(tm); clearInterval(again); mqs.forEach(m => { if (m !== keep) m.end(); }); };
  (async () => {
    const list = servers(); if (!list.length) { fail('none'); return; } const base = await topic(room, code), keys = await pair(), hi = { k: await pub(keys) }; if (dead) return;
    tm = setTimeout(() => { if (line || dead) return; dead = true; const up = mqs.some(m => m.ready); stop(); fail(up ? 'host' : 'net'); }, ms);
    const own = new Map(); mqs = list.map(u => { const g = rid(), mq = new Mq(u, base + '/' + g, async b => {
      if (b[0] === 1) { if (line && line.mq === mq) line.take(b); return; } if (b[0] !== 0 || line || dead) return;
      try { const m = JSON.parse(dec.decode(b.slice(1))), key = await agree(keys, m.k, base); if (line || dead) return; line = new Line(mq, base + '/h', g, key, 'g'); line.on('close', () => setTimeout(() => mq.end(), 300)); stop(mq); line.push({ k: 1 }); got(line); } catch (e) { /* not from this game */ }
    }, up => { if (up) mq.pub(base + '/h', plain({ g, k: hi.k })); else if (line && line.mq === mq) line.shut(); }); own.set(mq, g); return mq; });
    again = setInterval(() => { for (const m of mqs) if (m.ready) m.pub(base + '/h', plain({ g: own.get(m), k: hi.k })); }, 3000);
  })().catch(() => { if (!dead && !line) { dead = true; fail('net'); } });
  return { end() { if (dead || line) return; dead = true; stop(); } };
}
