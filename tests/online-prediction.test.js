import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { MatchHost } from '../src/net/MatchHost.js';
import { PROTOCOL_VERSION } from '../src/net/roomCode.js';
import { INPUT_TICKS, decodeInputs, decodeSnapshot, encodeInputs, encodeSnapshot, fromBase64, newer, quantizeControls, toBase64 } from '../src/net/wire.js';
import { GuestWorld } from '../src/online/GuestWorld.js';
import { seatList } from '../src/game/teams.js';
import { botCar } from '../src/visuals/cars.js';
import { C, createSim, initRapier, seeded, steps } from './helpers.js';

const RADIUS = 0.93;

test('snapshot packets: one network packet even in 3v3, and the numbers survive the trip', async () => {
  for (const size of [1, 2, 3]) {
    const seats = seatList(size);
    const sim = await createSim({ mode: 'match', players: seats.map((s) => ({ ...s, kind: 'human', car: 'poyraz-siyah' })) });
    steps(sim, 4, () => Object.fromEntries(seats.map((s) => [s.id, C({ throttle: 1, steer: 0.4, boost: true })])));
    sim.boostPads.pads[5].active = false;
    const buffer = encodeSnapshot(sim, { matchId: 7, sequence: 9, leadOf: () => 3 });
    assert.ok(buffer.byteLength < 300, `${size}v${size}: ${buffer.byteLength} bytes`);
    const s = decodeSnapshot(buffer, seats, RADIUS);
    assert.equal(s.tick, sim.tick); assert.equal(s.matchId, 7); assert.equal(s.sequence, 9); assert.equal(s.phase, 'playing');
    assert.equal(s.pads[5], '0'); assert.equal(s.pads[6], '1');
    sim.cars.forEach((car, i) => {
      const c = s.cars[i];
      assert.equal(c.id, car.id); assert.equal(c.lead, 3);
      assert.ok(car.position.distanceTo(new Vector3().copy(c.position)) < 0.003);
      assert.ok(car.velocity.distanceTo(new Vector3().copy(c.velocity)) < 0.002);
      assert.ok(car.quaternion.angleTo(new Quaternion().copy(c.quaternion)) < 0.001);
      assert.ok(Math.abs(car.boost - c.boost) < 0.01);
      assert.equal(c.jump.hasJumped, car.state.hasJumped);
    });
    assert.equal(decodeSnapshot(buffer.slice(0, 50), seats, RADIUS), null, 'cut packet');
    assert.equal(decodeSnapshot(buffer, seatList(size === 1 ? 2 : 1), RADIUS), null, 'other room size');
    assert.deepEqual(new Uint8Array(fromBase64(toBase64(buffer))), new Uint8Array(buffer));
    sim.dispose();
  }
});

test('input packets: controls survive, junk is refused, counters wrap', () => {
  const c = quantizeControls({ throttle: 1, steer: -0.5, pitch: 0.3, yaw: -1, roll: 0, jump: true, boost: false, handbrake: true });
  const entries = Array.from({ length: 20 }, () => c);
  const p = decodeInputs(encodeInputs({ matchId: 3, tick: 500, entries }));
  assert.equal(p.tick, 500); assert.equal(p.entries.length, INPUT_TICKS);
  assert.deepEqual(p.entries[0], c, 'the guest predicts with exactly what the host will read');
  for (const junk of [null, 'x', new ArrayBuffer(3), new ArrayBuffer(40), new Uint8Array([2, 0, 0, 0, 0, 0, 99]).buffer]) assert.equal(decodeInputs(junk), null);
  assert.ok(newer(1, 255) && newer(5, 4) && !newer(4, 5) && !newer(4, 4));
});

/** Host and guest on virtual tablets joined by a lossy, jittery network. */
async function match(net, { teamSize = 1, seconds = 20, controls, onFrame, mutator } = {}) {
  const RAPIER = await initRapier();
  let now = 0;
  const rnd = seeded(9), luck = seeded(77);
  const pipe = () => {
    const q = [];
    let stall = 0;
    return {
      send(m) {
        if (luck() < net.loss) return;
        if (luck() < (net.spikes ?? 0) / 60) stall = now + net.spikeMs;
        q.push([Math.max(now + net.delay + rnd() * net.jitter, stall), m]);
      },
      take() { q.sort((a, b) => a[0] - b[0]); const out = []; while (q.length && q[0][0] <= now) out.push(q.shift()[1]); return out; },
    };
  };
  const up = pipe(), down = pipe();
  const host = new MatchHost({ RAPIER, roomCode: 'K7M2', teamSize, mutator, random: seeded(3), now: () => now });
  const local = { send() {} };
  host.join(local, 'Kurucu', { local: true, car: 'poyraz-siyah' });
  const link = { send() {}, sendFast(b) { down.send(b.slice(0)); return true; } };
  host.handlePacket(link, { type: 'join', name: 'Misafir', version: PROTOCOL_VERSION, car: 'kartal-kirmizi' });
  if (!host.sim) host.startMatch();
  const seats = seatList(teamSize), myId = host.playerFor(link).id;
  const guest = new GuestWorld({ RAPIER, mutator: host.mutator, seats, myId, carOf: (id) => (id === myId ? 'kartal-kirmizi' : id === 'blue-1' ? 'poyraz-siyah' : botCar(id)) });
  let acc = 0, hostAt = 0, guestAt = 5, last = 0;
  const truth = new Map();
  for (now = 0; now < seconds * 1000; now++) {
    if (now >= hostAt) {
      const dt = 16.67 + (rnd() - 0.5) * 2;
      hostAt += dt; acc += dt;
      for (const b of up.take()) host.handleBinary(link, b);
      host.setLocalControls(local, C({ throttle: 1, steer: 0.3 }));
      while (acc >= 1000 / 120) { acc -= 1000 / 120; host.step(); truth.set(host.sim.tick, { car: host.sim.carById.get(myId).position.clone(), ball: host.sim.ball.position.clone() }); }
    }
    if (now >= guestAt) {
      guestAt += 16.67 + (rnd() - 0.5) * 2;
      for (const b of down.take()) guest.onSnapshot(decodeSnapshot(b, seats, RADIUS), now);
      guest.advance((now - last) / 1000, controls(now, guest), now);
      last = now;
      const packet = guest.inputPacket();
      if (packet) up.send(packet);
      if (guest.tick !== null) onFrame?.(now, guest, host);
    }
  }
  return { host, guest, truth, myId };
}
const chase = (now, g) => {
  const f = g.me.forward, dx = g.ball.position.x - g.me.position.x, dz = g.ball.position.z - g.me.position.z;
  const angle = Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz);
  return C({ throttle: 1, steer: Math.max(-1, Math.min(1, angle * 2)), boost: Math.abs(angle) < 0.3, jump: now % 3000 > 2900 });
};
const percentile = (list, p) => [...list].sort((a, b) => a - b)[Math.floor(list.length * p)];

const NETWORKS = {
  'home Wi-Fi': { delay: 4, jitter: 14, loss: 0.015, spikes: 0.6, spikeMs: 70 },
  'bad Wi-Fi': { delay: 8, jitter: 25, loss: 0.05, spikes: 1, spikeMs: 110 },
  'far away': { delay: 50, jitter: 15, loss: 0.02, spikes: 0.3, spikeMs: 70 },
};
for (const [name, net] of Object.entries(NETWORKS)) {
  test(`guest on ${name}: moves evenly, agrees with the host, few corrections`, async () => {
    const guesses = [], pos = new Vector3(), quat = new Quaternion(), prev = new Vector3();
    let at = null, uneven = 0, frames = 0;
    const { host, guest, truth } = await match(net, {
      seconds: 30, controls: chase,
      onFrame(now, g) {
        guesses.push([g.tick, g.me.position.clone(), g.ball.position.clone()]);
        g.myPose(pos, quat);
        const speed = g.me.velocity.length();
        if (at !== null && now > 5000 && speed > 4) {
          const moved = pos.distanceTo(prev);
          if (moved < 4) { frames++; if (Math.abs(moved / ((speed * (now - at)) / 1000) - 1) > 0.3) uneven++; }
        }
        prev.copy(pos); at = now;
      },
    });
    const errors = guesses.filter(([t]) => t > 600 && truth.has(t)).map(([t, car, ball]) => [car.distanceTo(truth.get(t).car), ball.distanceTo(truth.get(t).ball)]);
    assert.ok(errors.length > 1000);
    assert.ok(percentile(errors.map((e) => e[0]), 0.9) < 0.1, `car p90 ${percentile(errors.map((e) => e[0]), 0.9)}`);
    assert.ok(percentile(errors.map((e) => e[1]), 0.9) < 0.1, `ball p90 ${percentile(errors.map((e) => e[1]), 0.9)}`);
    assert.ok(uneven / frames < 0.02, `uneven frames ${((100 * uneven) / frames).toFixed(1)} %`);
    const corrected = guest.stats.corrections / guest.stats.snapshots;
    assert.ok(corrected < 0.15, `corrected ${(100 * corrected).toFixed(0)} % of the snapshots`);
    assert.ok(guest.tick > host.sim.tick, 'the guest runs ahead by the travel time of its inputs');
    host.dispose(); guest.dispose();
  });
}

test('controls act in the same frame, and every jump tap also reaches the host', async () => {
  const taps = [];
  let pressed = false, hostJumps = 0, hooked = false;
  const { host, guest, myId } = await match(NETWORKS['bad Wi-Fi'], {
    seconds: 32,
    controls(now, g) {
      const down = now > 5000 && now < 30000 && now % 1700 < 50; // 50 ms taps
      if (down && !pressed && g.me.state.onGround) taps.push({ now, seen: null });
      pressed = down;
      return C({ jump: down });
    },
    onFrame(now, g, h) {
      if (!hooked) { hooked = true; h.sim.events.on('jump', (e) => { if (e.carId === h.players.find((p) => !p.local).id) hostJumps++; }); }
      const t = taps.at(-1);
      if (t && t.seen === null && g.me.velocity.y > 1) t.seen = now;
    },
  });
  assert.ok(taps.length >= 12);
  for (const t of taps) assert.ok(t.seen - t.now <= 1, `visible after ${t.seen - t.now} ms`);
  assert.equal(hostJumps, taps.length, `${myId}: jumps on the host`);
  host.dispose(); guest.dispose();
});

test('kickoff, goal and rematch: the guest cuts to the new positions and ignores packets of the old match', async () => {
  const net = { delay: 5, jitter: 5, loss: 0 };
  let cuts = 0;
  const { host, guest } = await match(net, { seconds: 6, controls: () => C({ throttle: 1 }), onFrame(_n, g) { g.onTeleport ??= () => cuts++; } });
  const seats = seatList(1);
  const send = (extra) => decodeSnapshot(encodeSnapshot(host.sim, { matchId: host.matchId, leadOf: () => 4, ...extra }), seats, RADIUS);
  host.sim.ball.reset({ x: 0, y: 1, z: 53.5 });
  for (let i = 0; i < 4; i++) host.step();
  assert.equal(host.sim.rules.phase, 'goal');
  assert.ok(guest.onSnapshot(send()));
  guest.advance(1 / 60, C({}));
  assert.equal(guest.ball.enabled, false, 'no ball during the goal celebration');
  while (host.sim.rules.phase === 'goal') host.step();
  cuts = 0;
  assert.ok(guest.onSnapshot(send()));
  guest.advance(1 / 60, C({}));
  assert.ok(cuts > 0 && guest.ball.enabled && guest.ball.position.length() < 2, 'back to the kickoff');
  assert.ok(guest.me.position.distanceTo(host.sim.carById.get('orange-1').position) < 0.6);

  const old = send();
  host.sim.rules._endMatch();
  host.rematch();
  for (let i = 0; i < 3; i++) host.step();
  assert.ok(guest.onSnapshot(send()), 'first packet of the rematch, lower tick');
  guest.advance(1 / 60, C({}));
  assert.ok(guest.tick < 60);
  assert.equal(guest.onSnapshot(old), false, 'late packet of the finished match');
  host.dispose(); guest.dispose();
});

test('a guest that goes silent stops, one that floods or lies about ticks is ignored', async () => {
  const { host, myId } = await match({ delay: 5, jitter: 5, loss: 0 }, { seconds: 5, controls: () => C({ throttle: 1 }) });
  const link = host.players.find((p) => !p.local).handle;
  const player = host.playerFor(link);
  const before = player.ticks.newest;
  host.handleBinary(link, encodeInputs({ matchId: host.matchId, tick: host.sim.tick + 5000, entries: [quantizeControls(C({ boost: true }))] }));
  host.handleBinary(link, encodeInputs({ matchId: host.matchId + 1, tick: host.sim.tick + 5, entries: [quantizeControls(C({ boost: true }))] }));
  host.handleBinary(link, new ArrayBuffer(12));
  assert.equal(player.ticks.newest, before);
  player.updatedAt -= 1000; // no packet for a second
  for (let i = 0; i < 20; i++) host.step();
  assert.equal(host.sim.carById.get(myId).controls.throttle, 0);
  host.dispose();
});

test('zero gravity and endless boost behave the same on the guest', async () => {
  for (const mutator of ['zero-gravity', 'infinite-boost']) {
    const { host, guest, truth } = await match(NETWORKS['home Wi-Fi'], { seconds: 12, mutator, controls: chase });
    const t = host.sim.tick;
    guest.onSnapshot(decodeSnapshot(encodeSnapshot(host.sim, { matchId: host.matchId, leadOf: () => 4 }), seatList(1), RADIUS));
    assert.equal(guest.me.unlimitedBoost, mutator === 'infinite-boost');
    assert.ok(guest.stats.corrections / guest.stats.snapshots < 0.15, `${mutator}: ${guest.stats.corrections} / ${guest.stats.snapshots}`);
    assert.ok(truth.has(t));
    host.dispose(); guest.dispose();
  }
});

test('mid-match joiner in 3v3 with bots gets a working prediction', async () => {
  const { host, guest } = await match(NETWORKS['home Wi-Fi'], { teamSize: 3, seconds: 15, controls: chase });
  assert.equal(guest.ghosts.size, 5);
  assert.ok(guest.stats.corrections / guest.stats.snapshots < 0.25);
  for (const g of guest.ghosts.values()) {
    const real = host.sim.carById.get(g.id).position;
    assert.ok(g.position.distanceTo(real) < 5, `${g.id} ${g.position.distanceTo(real)}`);
  }
  host.dispose(); guest.dispose();
});
