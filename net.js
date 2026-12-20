// Doston ke saath khelna: PeerJS (free, koi account nahi). Host = room banane wala, baaki usse jude.
/* global Peer */
const PREFIX = 'neonraid-v1-';
export function newCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c = '';
  for (let i = 0; i < 6; i++) c += L[Math.floor(Math.random() * L.length)];
  return c;
}
export class Net {
  constructor() { this.peer = null; this.conns = new Map(); this.hostConn = null; this.isHost = false; this.id = null; this.code = null; this.on = {}; }
  _open(id) {
    return new Promise((res, rej) => {
      const p = new Peer(id, { debug: 0 });
      const t = setTimeout(() => rej(new Error('Could not connect to the server')), 15000);
      p.on('open', (x) => { clearTimeout(t); this.id = x; res(x); });
      p.on('error', (e) => { clearTimeout(t); rej(e); this.on.error?.(e); });
      p.on('connection', (c) => this._setup(c));
      p.on('disconnected', () => { try { p.reconnect(); } catch (e) { /* ignore */ } });
      this.peer = p;
    });
  }
  async create() {
    this.isHost = true;
    for (let i = 0; i < 3; i++) {
      this.code = newCode();
      try { await this._open(PREFIX + this.code); return this.code; }
      catch (e) { if (e.type !== 'unavailable-id') throw e; this.peer?.destroy(); }
    }
    throw new Error('Could not create room, please try again');
  }
  async join(code) {
    this.code = code.toUpperCase().trim();
    await this._open(undefined);
    return new Promise((res, rej) => {
      const c = this.peer.connect(PREFIX + this.code, { reliable: true });
      const t = setTimeout(() => rej(new Error('Room not found. Check the code; the host must keep the game open.')), 12000);
      this.hostConn = c; this._setup(c, () => { clearTimeout(t); res(); });
    });
  }
  _setup(c, onOpen) {
    c.on('open', () => { this.conns.set(c.peer, c); onOpen?.(); this.on.connect?.(c.peer); });
    c.on('data', (d) => this._recv(c.peer, d));
    c.on('close', () => { this.conns.delete(c.peer); this.on.leave?.(c.peer); });
    c.on('error', () => {});
  }
  // Sabko bhejo
  send(msg) {
    msg.from = this.id;
    if (this.isHost) { for (const c of this.conns.values()) if (c.open) c.send(msg); }
    else if (this.hostConn?.open) this.hostConn.send(msg);
  }
  // Ek player ko bhejo
  sendTo(id, msg) {
    msg.from = this.id; msg.to = id;
    if (id === this.id) { this.on.msg?.(msg); return; }
    if (this.isHost) this.conns.get(id)?.send(msg);
    else if (this.hostConn?.open) this.hostConn.send(msg);
  }
  _recv(peerId, msg) {
    if (this.isHost) {
      if (msg.to && msg.to !== this.id) { this.conns.get(msg.to)?.send(msg); return; }
      if (!msg.to) for (const [id, c] of this.conns) if (id !== peerId && c.open) c.send(msg);
    }
    this.on.msg?.(msg);
  }
  close() { try { this.peer?.destroy(); } catch (e) { /* ignore */ } this.conns.clear(); this.hostConn = null; this.isHost = false; }
}
