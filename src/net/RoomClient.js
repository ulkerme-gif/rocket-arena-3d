// Rocket Arena – Pi oda sunucusuna bağlanan istemci
//
// Kullanım:
//   import { RoomClient } from './net/RoomClient.js';
//   const net = new RoomClient();
//
//   // Host (odayı kuran, fiziği hesaplayan cihaz):
//   const { code } = await net.createRoom('Oyuncu1');   // code'u ekranda göster
//   net.on('peer-join', ({ id, name }) => { /* araba ekle */ });
//   net.on('msg', ({ from, d }) => { if (d.type === 'input') inputs[from] = d; });
//   // ~20 kez/sn: net.send({ type: 'state', ball: {...}, cars: [...], score: [...] });
//
//   // Misafir:
//   await net.joinRoom('K7QP', 'Oyuncu2');
//   net.on('msg', ({ d }) => { if (d.type === 'state') stateBuffer.push(d); });
//   // her karede: net.send({ type: 'input', throttle, steer, boost, jump });
//
//   net.on('room-closed', () => { /* menüye dön */ });
//   net.on('disconnected', () => { /* bağlantı koptu */ });

// Pi'nin Tailscale Funnel adresi. Test için adres çubuğuna ?server=wss://... da yazılabilir.
export const ROOM_SERVER_URL = 'wss://BURAYA-PI-ADRESIN.ts.net';

function resolveUrl(url) {
  try {
    const q = new URLSearchParams(location.search).get('server');
    if (q) return q;
  } catch { /* tarayıcı dışı */ }
  return url || ROOM_SERVER_URL;
}

export class RoomClient {
  constructor(url) {
    this.url = resolveUrl(url);
    this.ws = null;
    this.id = -1;          // 0 = host
    this.code = null;
    this.players = new Map();
    this._handlers = new Map();
    this._pending = null;  // create/join cevabını bekleyen promise
  }

  get isHost() { return this.id === 0; }
  get inRoom() { return this.code !== null; }

  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this._handlers.get(type).delete(fn);
  }

  _emit(type, data) {
    const set = this._handlers.get(type);
    if (set) for (const fn of set) fn(data);
  }

  connect() {
    if (this.ws && this.ws.readyState <= 1) {
      return this.ws.readyState === 1 ? Promise.resolve() : this._opening;
    }
    this._opening = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      const timer = setTimeout(() => { ws.close(); reject(new Error('Sunucuya bağlanılamadı (zaman aşımı)')); }, 8000);
      ws.onopen = () => { clearTimeout(timer); resolve(); };
      ws.onerror = () => { clearTimeout(timer); reject(new Error('Sunucuya bağlanılamadı')); };
      ws.onclose = () => {
        const wasInRoom = this.inRoom;
        this._reset();
        if (this._pending) { this._pending.reject(new Error('Bağlantı koptu')); this._pending = null; }
        this._emit('disconnected', { wasInRoom });
      };
      ws.onmessage = (e) => this._onMessage(JSON.parse(e.data));
    });
    return this._opening;
  }

  async createRoom(name) {
    await this.connect();
    return this._request({ t: 'create', name });
  }

  async joinRoom(code, name) {
    await this.connect();
    return this._request({ t: 'join', code: String(code).toUpperCase().trim(), name });
  }

  /** Host: to verilmezse tüm misafirlere gider. Misafir: her zaman host'a gider. */
  send(data, to) {
    if (!this.ws || this.ws.readyState !== 1 || !this.inRoom) return;
    const msg = { t: 'send', d: data };
    if (typeof to === 'number') msg.to = to;
    this.ws.send(JSON.stringify(msg));
  }

  leave() {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'leave' }));
    this._reset();
  }

  disconnect() {
    if (this.ws) this.ws.close();
  }

  _request(msg) {
    return new Promise((resolve, reject) => {
      this._pending = { resolve, reject };
      this.ws.send(JSON.stringify(msg));
    });
  }

  _reset() {
    this.id = -1;
    this.code = null;
    this.players.clear();
  }

  _onMessage(m) {
    switch (m.t) {
      case 'created':
      case 'joined':
        this.id = m.id;
        this.code = m.code;
        this.players = new Map(m.players.map((p) => [p.id, p]));
        if (this._pending) { this._pending.resolve({ code: m.code, id: m.id, players: m.players }); this._pending = null; }
        break;
      case 'error':
        if (this._pending) { this._pending.reject(Object.assign(new Error(m.message), { code: m.code })); this._pending = null; }
        else this._emit('error', m);
        break;
      case 'peer-join':
        this.players.set(m.id, { id: m.id, name: m.name, host: false });
        this._emit('peer-join', m);
        break;
      case 'peer-leave':
        this.players.delete(m.id);
        this._emit('peer-leave', m);
        break;
      case 'room-closed':
        this._reset();
        this._emit('room-closed', m);
        break;
      case 'msg':
        this._emit('msg', { from: m.from, d: m.d });
        break;
    }
  }
}
