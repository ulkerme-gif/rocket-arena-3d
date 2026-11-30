// Rocket Arena oda sunucusu (Raspberry Pi'de çalışır)
//
// Fikir: Odayı kuran cihaz (host) oyunun fiziğini hesaplar.
// Bu sunucu fizik HESAPLAMAZ; sadece oda kodu dağıtır ve mesajları taşır:
//   - misafir -> sadece host'a
//   - host    -> tüm misafirlere (ya da "to" ile tek bir misafire)
// Böylece 1v1, 2v2 ve 3v3 (en fazla 6 oyuncu) aynı sunucuyla çalışır.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 8787;
const MAX_PLAYERS = 6;          // 3v3
const MAX_ROOMS = 200;
const MAX_MSGS_PER_SEC = 150;   // bundan fazlası sessizce atılır
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan harfler (O/0, I/1) yok

// Hangi sitelerden bağlanılabilir (virgülle ayır). Kendi adresi, localhost ve
// Codespaces önizlemeleri (*.app.github.dev) her zaman serbest.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://ulkerme-gif.github.io')
  .split(',').map((s) => s.trim()).filter(Boolean);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_PAGE = path.join(__dirname, 'test.html');

/** @type {Map<string, {code:string, players:Map<number, any>, nextId:number}>} */
const rooms = new Map();

function originAllowed(origin, host) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.host === host) return true;                              // test sayfası
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (u.hostname.endsWith('.app.github.dev')) return true;      // Codespaces
    return ALLOWED_ORIGINS.includes(u.origin);
  } catch {
    return false;
  }
}

function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function cleanName(n) {
  return String(n ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Oyuncu';
}

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function playerList(room) {
  return [...room.players.values()].map((p) => ({ id: p.id, name: p.name, host: p.id === 0 }));
}

function leaveRoom(ws, reason = 'left') {
  const room = ws.room;
  if (!room) return;
  room.players.delete(ws.id);
  ws.room = null;

  if (ws.id === 0) {
    // Host çıktı: oda kapanır (fiziği o hesaplıyordu)
    for (const p of room.players.values()) {
      send(p, { t: 'room-closed', reason: 'host-left' });
      p.room = null;
    }
    rooms.delete(room.code);
    log(`oda ${room.code} kapandı (${reason})`);
  } else {
    for (const p of room.players.values()) send(p, { t: 'peer-leave', id: ws.id });
    log(`oda ${room.code}: oyuncu ${ws.id} çıktı (${reason})`);
  }
}

function log(msg) {
  console.log(`${new Date().toISOString()}  ${msg}`);
}

// ---- HTTP: test sayfası + sağlık kontrolü ----
const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health') {
    let players = 0;
    for (const r of rooms.values()) players += r.players.size;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, players }));
    return;
  }
  if (url === '/' || url === '/test') {
    fs.readFile(TEST_PAGE, (err, data) => {
      if (err) { res.writeHead(500); res.end('test.html bulunamadı'); return; }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404); res.end('bulunamadı');
});

// ---- WebSocket ----
const wss = new WebSocketServer({
  server,
  maxPayload: 64 * 1024,
  verifyClient: ({ origin, req }, done) => {
    const ok = originAllowed(origin, req.headers.host);
    if (!ok) log(`reddedildi: origin=${origin}`);
    done(ok, 403, 'Origin izinli değil');
  },
});

wss.on('connection', (ws) => {
  ws.room = null;
  ws.id = -1;
  ws.name = 'Oyuncu';
  ws.alive = true;
  ws.msgCount = 0;
  ws.msgWindow = Date.now();

  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw, isBinary) => {
    // Basit hız sınırı
    const now = Date.now();
    if (now - ws.msgWindow >= 1000) { ws.msgWindow = now; ws.msgCount = 0; }
    if (++ws.msgCount > MAX_MSGS_PER_SEC) return;

    if (isBinary) return send(ws, { t: 'error', code: 'BAD_MESSAGE', message: 'Sadece JSON metin' });
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return send(ws, { t: 'error', code: 'BAD_MESSAGE', message: 'JSON değil' }); }
    if (!m || typeof m.t !== 'string') return send(ws, { t: 'error', code: 'BAD_MESSAGE', message: 't alanı yok' });

    switch (m.t) {
      case 'create': {
        if (ws.room) leaveRoom(ws, 'new-room');
        if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', code: 'SERVER_FULL', message: 'Sunucu dolu' });
        const code = newCode();
        if (!code) return send(ws, { t: 'error', code: 'SERVER_FULL', message: 'Kod üretilemedi' });
        const room = { code, players: new Map(), nextId: 1 };
        ws.id = 0;
        ws.name = cleanName(m.name);
        ws.room = room;
        room.players.set(0, ws);
        rooms.set(code, room);
        send(ws, { t: 'created', code, id: 0, players: playerList(room) });
        log(`oda ${code} kuruldu (${ws.name})`);
        break;
      }

      case 'join': {
        const code = String(m.code ?? '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) return send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: 'Oda bulunamadı' });
        if (room.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', code: 'ROOM_FULL', message: 'Oda dolu' });
        if (ws.room) leaveRoom(ws, 'switch-room');
        ws.id = room.nextId++;
        ws.name = cleanName(m.name);
        ws.room = room;
        room.players.set(ws.id, ws);
        send(ws, { t: 'joined', code, id: ws.id, players: playerList(room) });
        for (const p of room.players.values()) {
          if (p !== ws) send(p, { t: 'peer-join', id: ws.id, name: ws.name });
        }
        log(`oda ${code}: ${ws.name} katıldı (id ${ws.id})`);
        break;
      }

      case 'send': {
        const room = ws.room;
        if (!room) return send(ws, { t: 'error', code: 'NOT_IN_ROOM', message: 'Önce odaya gir' });
        const out = JSON.stringify({ t: 'msg', from: ws.id, d: m.d });
        if (ws.id === 0) {
          // Host -> belirli misafir ya da hepsi
          if (typeof m.to === 'number') {
            const p = room.players.get(m.to);
            if (p && p.readyState === p.OPEN) p.send(out);
          } else {
            for (const p of room.players.values()) if (p !== ws && p.readyState === p.OPEN) p.send(out);
          }
        } else {
          // Misafir -> sadece host
          const host = room.players.get(0);
          if (host && host.readyState === host.OPEN) host.send(out);
        }
        break;
      }

      case 'leave':
        leaveRoom(ws, 'left');
        send(ws, { t: 'left' });
        break;

      default:
        send(ws, { t: 'error', code: 'BAD_MESSAGE', message: `Bilinmeyen tür: ${m.t}` });
    }
  });

  ws.on('close', () => leaveRoom(ws, 'disconnected'));
  ws.on('error', () => {});
});

// Kopan bağlantıları temizle (mobilde sık olur)
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 15000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  log(`Rocket Arena oda sunucusu ${PORT} portunda çalışıyor`);
  log(`İzinli siteler: ${ALLOWED_ORIGINS.join(', ')} (+ localhost, *.app.github.dev)`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    log('kapanıyor...');
    for (const ws of wss.clients) ws.close(1001, 'sunucu kapanıyor');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
