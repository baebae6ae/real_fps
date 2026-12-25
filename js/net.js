// 1:1 peer-to-peer link between two phones (WebRTC via PeerJS; only the handshake goes through the free PeerJS server).
export const PREFIX = 'hexastrike-v2-';

const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }];

export function peerOptions() {
  // ?peer=host:port lets you point at a self-hosted PeerJS server (used for local testing)
  const q = new URLSearchParams(location.search).get('peer'), config = { iceServers: ICE, sdpSemantics: 'unified-plan' };
  if (q) {
    const [host, port] = q.split(':');
    return { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', config };
  }
  return { config };
}
// The free server drops a phone that was in another app or asleep, and the phone may not notice: come back under the same number at once
export function stayFound(get) {
  let away = 0; document.addEventListener('visibilitychange', () => {
    if (document.hidden) { away = Date.now(); return; } const p = get(); if (!p || p.destroyed || !p.known) return;
    if (p.disconnected) { try { p.reconnect(); } catch (e) { /* already on its way */ } } else if (away && Date.now() - away > 4000) p.disconnect();      // 'disconnected' brings it back; lines to other phones stay open
  });
}
// why a call was not answered: 'path' = the other phone replied but there is no way between the two, 'host' = it never replied
export const whyNot = c => { const pc = c && c.peerConnection; return pc && pc.remoteDescription ? 'path' : 'host'; };

export class Net {
  constructor(h) {
    this.h = h;           // { open, data, close, error }
    this.peer = null; this.conn = null; this.isHost = false; this.code = '';
    this.link = null;     // party cup: messages travel through the room's hub instead of a line of our own
    stayFound(() => (this.isHost ? this.peer : null));
    this.room = '';       // game mode tag inside the peer id, so codes of different modes never meet
  }
  host(onCode, tries = 0) {
    this.close();
    this.isHost = true;
    this.code = String(Math.floor(1000 + Math.random() * 9000));
    const peer = this.peer = new window.Peer(PREFIX + this.room + this.code, peerOptions());
    peer.on('open', () => { if (!peer.known) { peer.known = true; onCode(this.code); } });
    peer.on('connection', c => {
      if (this.conn && this.conn.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      this.attach(c);
    });
    peer.on('error', e => {
      if (this.peer !== peer) return;
      if (peer.known) return;                          // the room exists: 'disconnected' keeps bringing it back under the same number
      if (e.type === 'unavailable-id' && tries < 5) this.host(onCode, tries + 1);
      else this.h.error(e);
    });
    peer.on('disconnected', () => { setTimeout(() => { if (this.peer === peer && peer.known && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 800); });
  }
  join(code) {
    this.close();
    this.isHost = false;
    this.code = code;
    const peer = this.peer = new window.Peer(undefined, peerOptions());
    let up = false; const fail = e => { if (this.peer !== peer || up) return; this.close(); this.h.error(e); };
    peer.on('open', () => {
      if (this.conn) return; const c = peer.connect(PREFIX + this.room + code, { reliable: true }); this.attach(c);
      c.on('open', () => { up = true; }); setTimeout(() => fail({ type: 'no-' + whyNot(c) }), 15000);
    });
    peer.on('error', e => { if (up) this.h.error(e); else fail(e); });
  }
  attach(c) {
    this.conn = c;
    c.on('open', () => this.h.open());
    c.on('data', d => this.h.data(d));
    c.on('close', () => { if (this.conn === c && this.peer) { this.conn = null; this.h.close(); } });
    c.on('error', e => this.h.error(e));
  }
  get connected() { return !!this.link || !!(this.conn && this.conn.open); }
  send(m) { if (this.link) { this.link(m); return; } if (this.connected) { try { this.conn.send(m); } catch (e) { /* ignore */ } } }
  close() {
    this.link = null;
    const c = this.conn; this.conn = null;
    if (c) try { c.close(); } catch (e) { /* ignore */ }
    if (this.peer) try { this.peer.destroy(); } catch (e) { /* ignore */ }
    this.peer = null;
  }
}

export function netErrorText(e) {
  switch (e && e.type) {
    case 'peer-unavailable': return '방을 찾을 수 없어요. 코드를 확인하세요.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed': return '서버에 연결할 수 없어요. 인터넷 연결을 확인하세요.';
    case 'browser-incompatible': return '이 브라우저는 P2P 연결을 지원하지 않아요.';
    case 'webrtc': case 'negotiation-failed': case 'no-path': return '상대 폰은 찾았는데 두 폰이 이어지지 않아요. 둘 다 같은 와이파이에 연결하거나, 한 폰의 핫스팟에 붙어 주세요.';
    case 'no-host': return '방을 만든 폰이 대답하지 않아요. 그 폰에서 게임 화면을 켜 두고 다시 해 보세요.';
    default: return '연결 오류: ' + ((e && (e.type || e.message)) || '알 수 없음');
  }
}
