// The 1:1 link between two phones, on top of room.js. In a party the messages travel through the room's hub instead.
import { hostRoom, joinRoom, newSecret } from './room.js';

export class Net {
  constructor(h) {
    this.h = h;           // { open, data, close, error }
    this.rm = null; this.conn = null; this.isHost = false; this.code = '';
    this.link = null;     // party cup: messages travel through the room's hub instead of a line of our own
    this.room = 'v';      // v 1:1, d duel: part of the invitation, so nobody lands in the wrong game
  }
  // state(true): friends can come in now; state(false): the server cannot be reached for the moment (it keeps trying)
  host(state) {
    this.close(); this.isHost = true; this.code = newSecret(); let rm = null;
    rm = this.rm = hostRoom(this.room, this.code, c => { if (this.rm !== rm) return; if (this.conn && this.conn.open) { c.send({ t: 'full' }); setTimeout(() => c.close(), 400); return; } this.attach(c); }, up => { if (this.rm === rm) state(up); });
    return this.code;
  }
  join(code) {
    this.close(); this.isHost = false; this.code = code; let rm = null;
    rm = this.rm = joinRoom(this.room, code, c => { if (this.rm === rm) this.attach(c); else c.close(); }, why => { if (this.rm === rm) { this.close(); this.h.error(why); } }, 14000);
  }
  attach(c) {
    this.conn = c; c.on('data', d => { if (this.conn === c) this.h.data(d); }); c.on('close', () => { if (this.conn === c) { this.conn = null; this.h.close(); } }); this.h.open();
  }
  get connected() { return !!this.link || !!(this.conn && this.conn.open); }
  send(m) { if (this.link) this.link(m); else if (this.connected) this.conn.send(m); }
  close() { this.link = null; const r = this.rm, c = this.conn; this.rm = this.conn = null; if (c) c.close(); if (r) r.end(); }
}
