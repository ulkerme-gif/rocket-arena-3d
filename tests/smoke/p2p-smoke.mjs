/**
 * Production smoke check run by GitHub Actions after `npm run build`.
 * 1) The built site contains both pages, their assets and the on-demand PeerJS chunk.
 * 2) A full room runs end to end without a server: a host tablet (MatchHost) and two
 *    guests connect through the PeerTransport layer (in-memory PeerJS stand-in),
 *    a 2v2 match starts with a bot in the empty seat, a guest drives its own predicted car,
 *    and a guest leaving hands the seat to a bot.
 * This is not a WebGL/browser test.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import { MatchHost } from '../../src/net/MatchHost.js';
import { HostedRoom, joinHostedRoom } from '../../src/net/PeerTransport.js';
import { PROTOCOL_VERSION } from '../../src/net/roomCode.js';
import { decodeSnapshot } from '../../src/net/wire.js';
import { GuestWorld } from '../../src/online/GuestWorld.js';
import { seatList } from '../../src/game/teams.js';
import { createFakeBroker, until } from '../fake-peer.js';

const dist = new URL('../../dist/', import.meta.url);
for (const page of ['index.html', 'online.html']) {
  assert.ok(existsSync(new URL(page, dist)), `dist/${page} missing — run npm run build first`);
  const html = readFileSync(new URL(page, dist), 'utf8');
  for (const [, asset] of html.matchAll(/(?:src|href)="[^"]*?(assets\/[^"]+)"/g)) {
    assert.ok(existsSync(new URL(asset, dist)), `${page} references missing ${asset}`);
  }
}
const chunks = readdirSync(new URL('assets/', dist)).filter((f) => f.endsWith('.js'));
assert.ok(chunks.some((f) => readFileSync(new URL(`assets/${f}`, dist), 'utf8').includes('0.peerjs.com')), 'PeerJS chunk not bundled');
console.log(`SMOKE: build ok (${chunks.length} JS chunks)`);

await RAPIER.init();
const broker = createFakeBroker();
const room = await HostedRoom.open({ Peer: broker.Peer });
const local = { inbox: [], send(m) { this.inbox.push(m); } };
const match = new MatchHost({ RAPIER, roomCode: room.code, teamSize: 2, onReject: (link) => link.close('rejected') });
room.onConnection = (link) => {
  link.onMessage = (data) => match.handlePacket(link, data);
  link.onBinary = (buffer) => match.handleBinary(link, buffer);
  link.onClose = () => match.leave(link);
};
match.join(local, 'Kurucu', { local: true });

async function guest(name) {
  const g = await joinHostedRoom({ Peer: broker.Peer, code: room.code });
  const inbox = [], state = { newest: null };
  g.link.onMessage = (m) => inbox.push(m);
  g.link.onBinary = (buffer) => { state.newest = decodeSnapshot(buffer, seatList(2), 0.93) ?? state.newest; };
  g.link.send({ type: 'join', name, version: PROTOCOL_VERSION });
  await until(() => inbox.some((m) => m.type === 'joined'));
  return { ...g, inbox, state, last: (type) => inbox.filter((m) => m.type === type).at(-1) };
}

const a = await guest('Ali');
const b = await guest('Ayşe');
assert.deepEqual([a.last('joined').playerId, b.last('joined').playerId], ['orange-1', 'blue-2']);
match.handlePacket(local, { type: 'start' });
assert.deepEqual([...match.sim.bots.keys()], ['orange-2'], 'one bot fills the empty seat');

const world = new GuestWorld({ RAPIER, seats: seatList(2), myId: 'orange-1' });
const start = { ...match.sim.carById.get('orange-1').position };
let before = performance.now(), owed = 0;
const timer = setInterval(() => {
  const now = performance.now(), dt = (now - before) / 1000;
  before = now;
  for (owed += dt * 120; owed >= 1; owed--) match.step();
  if (a.state.newest && a.state.newest !== world.newest) world.onSnapshot(a.state.newest, now);
  world.advance(dt, { throttle: 1, steer: 0, pitch: 0, yaw: 0, roll: 0, jump: false, boost: false, handbrake: false }, now);
  const packet = world.inputPacket();
  if (packet) a.link.sendFast(packet);
}, 1000 / 60);
try {
  const car = match.sim.carById.get('orange-1');
  const moved = () => Math.hypot(car.position.x - start.x, car.position.z - start.z);
  await until(() => match.sim.rules.phase === 'playing' && moved() > 3, 15000); // after the kickoff countdown
  assert.ok(world.me.position.distanceTo(car.position) < 4, 'the guest sees its car where the host has it');
  assert.ok(b.state.newest.tick >= 120);
  assert.equal(a.last('roomStatus').status, 'playing');
  assert.equal(b.state.newest.cars.length, 4);

  b.close();
  await until(() => match.sim?.bots.has('blue-2'), 4000);
  assert.equal(a.link.open, true, 'the others keep playing');
  console.log('SMOKE PASS: serverless room code, 2v2 with bot, guest drives its own car on the fast channel, leaver replaced by a bot');
} finally {
  clearInterval(timer);
  a.close();
  world.dispose();
  match.dispose();
  room.close();
}
