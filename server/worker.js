// The room server of HEXA STRIKE (Cloudflare Worker + one Durable Object per room, free plan).
// It only passes sealed bytes on: a guest's bytes go to the host, the host's bytes to the guest they are addressed to.
// It cannot read them (the key is in the QR code and never comes here), stores nothing and sleeps while nobody speaks.
//   wss://…/r/<room: 32 hex>?h=<host's own number: 16 hex>     the phone that opened the room
//   wss://…/r/<room>?g=<line number: 16 hex>                   a phone that joins
// Bytes from and to the host carry the 16 letters of the line number in front. Words from the server: '+' / '-' (the host is
// here / away) to guests, '+<line>' / '-<line>' to the host. '?' is answered with '!' without waking the room.
import { DurableObject } from 'cloudflare:workers';

const HOME = /^(https:\/\/baebae6ae\.github\.io|https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|capacitor:\/\/localhost)$/;
const GUESTS = 12, BYTES = 32768, BURST = 900, SPAN = 10000;          // lines per room; bytes per message; messages per 10 s and phone

export default {
  fetch(req, env) {
    const u = new URL(req.url), m = u.pathname.match(/^\/r\/([0-9a-f]{32})$/);
    if (u.pathname === '/') return new Response('hexa-room 1\n');
    if (!m || !/^[0-9a-f]{16}$/.test(u.searchParams.get('h') || u.searchParams.get('g') || '')) return new Response('not found\n', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only\n', { status: 426 });
    if (!HOME.test(req.headers.get('Origin') || '')) return new Response('not from the game\n', { status: 403 });
    return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(req);
  },
};

const say = (ws, m) => { try { ws.send(m); } catch (e) { /* closing */ } };
const shut = (ws, code, why) => { try { ws.close(code, why); } catch (e) { /* closed already */ } };

export class Room extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.count = new Map(); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('?', '!')); }
  live(tag, not) { return this.ctx.getWebSockets(tag).filter(w => w !== not && w.readyState === 1); }
  fetch(req) {
    const q = new URL(req.url).searchParams, host = q.has('h'), id = q.get(host ? 'h' : 'g'), [mine, ws] = Object.values(new WebSocketPair());
    const no = (code, why) => { ws.accept(); ws.close(code, why); return new Response(null, { status: 101, webSocket: mine }); };
    const old = this.live(host ? 'host' : id);
    if (host && old.some(w => w.deserializeAttachment().id !== id)) return no(4001, 'room taken');
    if (!host && !old.length && this.live('guest').length >= GUESTS) return no(4002, 'room full');
    this.ctx.acceptWebSocket(ws, host ? ['host'] : ['guest', id]); ws.serializeAttachment({ id, host });
    for (const w of old) shut(w, 4000, 'replaced');             // the same phone came back before its old line was missed
    if (host) for (const g of this.live('guest')) { say(ws, '+' + g.deserializeAttachment().id); say(g, '+'); }
    else { const h = this.live('host')[0]; say(ws, h ? '+' : '-'); if (h) say(h, '+' + id); }
    return new Response(null, { status: 101, webSocket: mine });
  }
  webSocketMessage(ws, m) {
    if (typeof m === 'string') return; if (m.byteLength > BYTES) { shut(ws, 1009, 'too long'); return; }
    const now = Date.now(); let c = this.count.get(ws); if (!c || now - c.at > SPAN) this.count.set(ws, c = { at: now, n: 0 }); if (++c.n > BURST) { shut(ws, 1008, 'too many'); return; }
    const a = ws.deserializeAttachment(), b = new Uint8Array(m);
    if (a.host) { if (b.length > 16) { const to = String.fromCharCode(...b.subarray(0, 16)); if (/^[0-9a-f]{16}$/.test(to)) for (const g of this.live(to)) say(g, b.slice(16)); } return; }
    const o = new Uint8Array(16 + b.length); for (let i = 0; i < 16; i++) o[i] = a.id.charCodeAt(i); o.set(b, 16); for (const h of this.live('host')) say(h, o);
  }
  gone(ws) {
    this.count.delete(ws); const a = ws.deserializeAttachment(); if (!a || this.live(a.host ? 'host' : a.id, ws).length) return;
    if (a.host) for (const g of this.live('guest')) say(g, '-'); else for (const h of this.live('host')) say(h, '-' + a.id);
  }
  webSocketClose(ws, code) { shut(ws, code === 1005 || code === 1006 ? 1000 : code); this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }
}
