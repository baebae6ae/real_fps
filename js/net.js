// 1:1 peer-to-peer link between two phones (WebRTC via PeerJS; only the handshake goes through the free PeerJS server).
export const PREFIX = 'hexastrike-v2-';

export function peerOptions() {
  // ?peer=host:port lets you point at a self-hosted PeerJS server (used for local testing)
  const q = new URLSearchParams(location.search).get('peer');
  if (q) {
    const [host, port] = q.split(':');
    return { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost' };
  }
  return {};
}

export class Net {
  constructor(h) {
    this.h = h;           // { open, data, close, error }
    this.peer = null; this.conn = null; this.isHost = false; this.code = '';
    this.link = null;     // party cup: messages travel through the room's hub instead of a line of our own
    this.room = '';       // game mode tag inside the peer id, so codes of different modes never meet
  }
  host(onCode, tries = 0) {
    this.close();
    this.isHost = true;
    this.code = String(Math.floor(1000 + Math.random() * 9000));
    const peer = this.peer = new window.Peer(PREFIX + this.room + this.code, peerOptions());
    peer.on('open', () => onCode(this.code));
    peer.on('connection', c => {
      if (this.conn && this.conn.open) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 300); }); return; }
      this.attach(c);
    });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && tries < 5) this.host(onCode, tries + 1);
      else this.h.error(e);
    });
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  }
  join(code) {
    this.close();
    this.isHost = false;
    this.code = code;
    const peer = this.peer = new window.Peer(undefined, peerOptions());
    peer.on('open', () => this.attach(peer.connect(PREFIX + this.room + code, { reliable: true })));
    peer.on('error', e => this.h.error(e));
  }
  attach(c) {
    this.conn = c;
    c.on('open', () => this.h.open());
    c.on('data', d => this.h.data(d));
    c.on('close', () => { if (this.conn === c) { this.conn = null; this.h.close(); } });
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
    case 'webrtc': return 'P2P 연결 실패. 두 폰을 같은 Wi-Fi에 연결해 보세요.';
    default: return '연결 오류: ' + ((e && (e.type || e.message)) || '알 수 없음');
  }
}
