import test from 'node:test';
import assert from 'node:assert/strict';
import { Color, Group, PerspectiveCamera } from 'three';
import { CONFIG } from '../src/config/index.js';
import { CarView } from '../src/visuals/CarView.js';
import { Effects } from '../src/visuals/Effects.js';
import { carInfo } from '../src/visuals/cars.js';
import { MatchHost } from '../src/net/MatchHost.js';
import { PROTOCOL_VERSION } from '../src/net/roomCode.js';
import { decodeSnapshot, encodeSnapshot } from '../src/net/wire.js';
import { compactState } from '../src/net/snapshot.js';
import { GuestWorld } from '../src/online/GuestWorld.js';
import { BotController } from '../src/ai/BotController.js';
import { demolishedText } from '../src/ui/dom.js';
import { isInsideArena } from '../src/arena/ArenaGeometry.js';
import { C, createSim, initRapier, place, seeded, steps } from './helpers.js';

const DELAY = CONFIG.physics.demolition.respawnDelay;
const GAS = C({ throttle: 1, boost: true });

/** Two cars on an empty field, already playing. speeds along each car's nose. */
async function duel({ me = {}, other = {}, team = 'orange', cars = ['kartal-kirmizi', 'pars-kum'] } = {}) {
  const sim = await createSim({ mode: 'match', players: [{ id: 'me', team: 'blue', car: cars[0] }, { id: 'other', team, car: cars[1] }] });
  sim.rules.countdown = 0; sim.step({});
  sim.ball.setEnabled(false);
  const put = (id, o, d) => {
    const { x, z, heading, speed } = { ...d, ...o };
    const car = sim.carById.get(id);
    place(car, x, z, heading);
    car.body.setLinvel({ x: car.forward.x * speed, y: 0, z: car.forward.z * speed }, true);
    return car;
  };
  const a = put('me', me, { x: 0, z: 12, heading: 0, speed: 23 });
  const b = put('other', other, { x: 0, z: 0, heading: Math.PI / 2, speed: 0 });
  const booms = [], backs = [];
  sim.events.on('demolish', (e) => booms.push(e));
  sim.events.on('respawn', (e) => backs.push({ ...e, tick: sim.tick }));
  return { sim, a, b, booms, backs };
}

test('supersonic nose into an opponent: it explodes, the attacker drives on, it is back at its own end after 3 s', async () => {
  for (const car of ['kartal-kirmizi', 'poyraz-beyaz', 'pars-kum', 'lodos-bordo', 'manda-yesil', 'muz']) {
    const { sim, a, b, booms, backs } = await duel({ cars: [car, 'manda-yesil'] });
    let at = null, during = null;
    steps(sim, 1, () => ({ me: GAS }), () => {
      if (booms.length && at === null) { at = sim.tick; assert.ok(a.velocity.length() > 22, `${car} keeps its speed: ${a.velocity.length()}`); }
      if (at !== null && sim.tick === at + 30) during = { ...sim.getState().cars.find((c) => c.id === 'other') };
    });
    assert.equal(booms.length, 1, car);
    assert.deepEqual([booms[0].carId, booms[0].byId], ['other', 'me']);
    assert.ok(during.demolished && Math.hypot(during.velocity.x, during.velocity.y, during.velocity.z) === 0);
    steps(sim, DELAY, () => ({ me: C(), other: C({ throttle: 1 }) }));
    assert.equal(backs.length, 1);
    assert.ok(Math.abs((backs[0].tick - at) / 120 - DELAY) < 0.02, 'three seconds later');
    assert.ok(!b.demolished && b.boost > 30 && backs[0].position.z < -40, 'orange comes back in front of the orange goal line');
    assert.equal(b.state.numWheelsContact, 4);
    assert.ok(b.velocity.length() > 1, 'and drives again');
    sim.dispose();
  }
});

test('no explosion: too slow, own team, or touched with the side', async () => {
  const cases = {
    'too slow': { me: { speed: 17 }, controls: C({ throttle: 1 }) },
    'team mate': { team: 'blue' },
    'side first': { me: { x: -2.2, z: 0, heading: 0, speed: 0 }, slide: 23 },
  };
  for (const [name, { controls = GAS, slide, ...o }] of Object.entries(cases)) {
    const { sim, a, booms } = await duel(o);
    if (slide) a.body.setLinvel({ x: slide, y: 0, z: 0 }, true);
    let touched = false;
    steps(sim, 1.2, () => ({ me: slide ? C() : controls }), () => { sim.physics.world.contactPair(a.collider, sim.carById.get('other').collider, (m) => { if (m.numContacts()) touched = true; }); });
    assert.ok(touched, `${name}: they really met`);
    assert.equal(booms.length, 0, name);
    sim.dispose();
  }
});

test('head-on both explode; the ball rolls on and the match goes on without them', async () => {
  const { sim, booms, backs } = await duel({ other: { z: -12, heading: Math.PI, speed: 23 } });
  sim.ball.setEnabled(true); sim.ball.reset({ x: 15, y: 0.93, z: 0 }, { x: 3, y: 0, z: 0 });
  steps(sim, 1, () => ({ me: GAS, other: GAS }));
  assert.equal(booms.length, 2);
  assert.ok(sim.cars.every((c) => c.demolished));
  const x = sim.ball.position.x;
  steps(sim, 1);
  assert.ok(sim.ball.position.x > x + 1);
  steps(sim, 2);
  assert.deepEqual(backs.map((e) => e.carId).sort(), ['me', 'other']);
  assert.ok(backs.find((e) => e.carId === 'me').position.z > 40, 'blue at the blue end');
  sim.dispose();
});

test('a wreck takes no boost pads and no ball touches; a kickoff brings it back early', async () => {
  const { sim, b, booms } = await duel();
  const pad = sim.boostPads.pads.find((p) => p.big);
  steps(sim, 0.8, () => ({ me: GAS }));
  assert.equal(booms.length, 1);
  sim.carById.get('me').reset({ x: 10, z: 30 });
  b.body.setTranslation({ x: pad.x, y: 0.3, z: pad.z }, true); b._readBody();
  sim.ball.setEnabled(true); sim.ball.reset({ x: pad.x, y: 0.93, z: pad.z });
  steps(sim, 0.5);
  assert.ok(pad.active, 'pad untouched');
  assert.equal(sim.rules.lastTouch, null);
  assert.ok(Math.abs(sim.ball.position.x - pad.x) < 0.05, 'the ball goes through the wreck');
  sim.rules._kickoff();
  assert.ok(sim.cars.every((c) => !c.demolished && c.body.isEnabled()));
  sim.dispose();
});

test('respawn spots: inside the arena, on the floor, never on top of somebody', async () => {
  const players = ['blue-1', 'blue-2', 'blue-3', 'orange-1', 'orange-2', 'orange-3'].map((id) => ({ id, team: id.split('-')[0], car: 'poyraz-beyaz' }));
  const sim = await createSim({ mode: 'match', players, random: seeded(4) });
  sim.rules.countdown = 0; sim.step({}); sim.ball.setEnabled(false);
  for (let round = 0; round < 8; round++) {
    for (const car of sim.cars) car.demolish(0.01 + 0.01 * round);
    steps(sim, 0.5);
    for (const car of sim.cars) {
      const p = car.position;
      assert.ok(!car.demolished && car.state.numWheelsContact === 4 && car.up.y > 0.99, `${car.id} stands`);
      assert.ok(isInsideArena(sim.dims, p.x, 3, p.z, 1), `${car.id} at ${p.x}, ${p.z}`);
      assert.equal(p.z > 0, car.team === 'blue');
      for (const o of sim.cars) if (o !== car) assert.ok(o.position.distanceTo(p) > 3, `${car.id} next to ${o.id}`);
    }
  }
  sim.dispose();
});

test('bots: a blown up bot rests, the others keep playing', async () => {
  const sim = await createSim({ mode: 'match', random: seeded(5), players: ['blue-1', 'blue-2', 'orange-1', 'orange-2'].map((id) => ({ id, team: id.split('-')[0], kind: 'bot', car: 'lodos-nane' })) });
  for (const c of sim.cars) sim.attachBot(c.id, new BotController({ carId: c.id, team: c.team, config: CONFIG.bot, random: seeded(6) }));
  steps(sim, 5);
  sim.carById.get('blue-1').demolish(DELAY);
  steps(sim, 1);
  assert.equal(sim.carById.get('blue-1').controls.throttle, 0);
  assert.ok(sim.carById.get('blue-2').velocity.length() > 1);
  steps(sim, 4);
  assert.ok(!sim.carById.get('blue-1').demolished && sim.carById.get('blue-1').velocity.length() > 1, 'drives again');
  sim.dispose();
});

test('picture: the car disappears with an explosion and pieces, and comes back', async () => {
  const { sim, b, booms } = await duel();
  const root = new Group(), camera = new PerspectiveCamera(), team = new Color(0xff7a1f);
  const effects = new Effects(root), view = new CarView(b, root, 'manda-sari');
  sim.events.on('demolish', (e) => effects.demolition(e.position, e.velocity, team, carInfo('manda-sari').paint));
  const frame = () => { steps(sim, 1 / 60, () => ({ me: booms.length ? C() : GAS })); view.update(1, 1 / 60); effects.car(1 / 60, view, team, camera); effects.update(1 / 60, 400); };
  while (!booms.length) frame();
  assert.equal(view.group.visible, false);
  assert.ok(effects.count > 100 && effects.debris.visible && effects.debris.count > 20);
  for (let i = 0; i < 150; i++) frame();
  assert.equal(effects.debris.visible, false, 'pieces are gone after two seconds');
  for (let i = 0; i < 45; i++) frame();
  assert.equal(view.group.visible, true);
  sim.dispose();
  assert.equal(demolishedText(2.4), 'PATLADIN! 3'); assert.equal(demolishedText(0), 'PATLADIN! 1');
});

test('packets carry it: binary and readable snapshots', async () => {
  const seats = [{ id: 'me', team: 'blue' }, { id: 'other', team: 'orange' }];
  const { sim, b } = await duel();
  b.demolish(3);
  assert.deepEqual(decodeSnapshot(encodeSnapshot(sim), seats, 0.93).cars.map((c) => c.demolished), [false, true]);
  assert.deepEqual(compactState(sim.getState()).cars.map((c) => c.demolished), [false, true]);
  sim.dispose();
});

/** Host + guest over a slow, jittery line. script(now, host) may move cars on the host. */
async function online({ delay, seconds, attacker }) {
  const RAPIER = await initRapier();
  let now = 0;
  const rnd = seeded(9), pipe = () => { const q = []; return { send: (m) => { if (rnd() > 0.02) q.push([now + delay + rnd() * 12, m]); }, take() { q.sort((a, b) => a[0] - b[0]); const out = []; while (q.length && q[0][0] <= now) out.push(q.shift()[1]); return out; } }; };
  const up = pipe(), down = pipe(), said = [];
  const host = new MatchHost({ RAPIER, roomCode: 'K7M2', teamSize: 1, random: seeded(3), now: () => now });
  const local = { send() {} }, link = { send: (m) => said.push(m), sendFast(b) { down.send(b.slice(0)); return true; } };
  host.join(local, 'Kurucu', { local: true, car: 'manda-mavi' });
  host.handlePacket(link, { type: 'join', name: 'Misafir', version: PROTOCOL_VERSION, car: 'kartal-gece' });
  const seats = [{ id: 'blue-1', team: 'blue' }, { id: 'orange-1', team: 'orange' }], myId = host.playerFor(link).id;
  assert.equal(myId, 'orange-1');
  const guest = new GuestWorld({ RAPIER, seats, myId, carOf: (id) => (id === myId ? 'kartal-gece' : 'manda-mavi') });
  const log = { host: [], guestSaw: [], guestMe: [], teleports: 0 }, ghost = guest.ghosts.get('blue-1');
  guest.onTeleport = () => log.teleports++;
  let acc = 0, hostAt = 0, guestAt = 5, last = 0, set = false, wasGhost = false, wasMe = false, bound = null;
  for (now = 0; now < seconds * 1000; now++) {
    if (now >= hostAt) {
      hostAt += 16.67; acc += 16.67;
      for (const b of up.take()) host.handleBinary(link, b);
      if (!set && now > 5000) { // line them up
        set = true;
        host.sim.ball.reset({ x: 25, y: 0.93, z: 20 });
        const a = host.sim.carById.get(attacker), v = host.sim.carById.get(attacker === myId ? 'blue-1' : myId);
        place(v, 0, 0, Math.PI / 2); place(a, 0, 30, 0);
      }
      if (bound !== host.sim) { bound = host.sim; host.sim.events.on('demolish', (e) => log.host.push({ ...e, tick: host.sim.tick, now })); }
      host.setLocalControls(local, attacker === 'blue-1' && set && !log.host.length ? GAS : C());
      while (acc >= 1000 / 120) { acc -= 1000 / 120; host.step(); }
    }
    if (now >= guestAt) {
      guestAt += 16.67;
      for (const b of down.take()) guest.onSnapshot(decodeSnapshot(b, seats, 0.93), now);
      const drive = attacker === myId && set && !log.guestSaw.length;
      guest.advance((now - last) / 1000, drive ? GAS : C(), now);
      last = now;
      const packet = guest.inputPacket(); if (packet) up.send(packet);
      if (ghost.demolished !== wasGhost) { wasGhost = ghost.demolished; log.guestSaw.push({ gone: wasGhost, tick: guest.tick, now, speed: guest.me.velocity.length() }); }
      if (guest.me.demolished !== wasMe) { wasMe = guest.me.demolished; log.guestMe.push({ gone: wasMe, now }); }
    }
  }
  return { host, guest, log, said, myId };
}

for (const delay of [5, 60]) {
  test(`online, ${delay} ms away: the guest rams the host and sees it at once, exactly once`, async () => {
    const { host, guest, log, said } = await online({ delay, seconds: 11.5, attacker: 'orange-1' });
    assert.equal(log.host.length, 1, 'one explosion on the host');
    assert.deepEqual(log.guestSaw.map((e) => e.gone), [true, false], `no flicker: ${JSON.stringify(log.guestSaw)}`);
    assert.ok(log.guestSaw[0].now <= log.host[0].now + 20, `guest ${log.guestSaw[0].now} ms, host ${log.host[0].now} ms: no waiting for the network`);
    assert.ok(Math.abs(log.guestSaw[0].tick - log.host[0].tick) <= 3, 'on the same tick');
    assert.ok(log.guestSaw[0].speed > 21, 'drives on through the explosion');
    assert.ok(Math.abs(log.guestSaw[1].now - log.guestSaw[0].now - 3000) < 2 * delay + 100);
    assert.deepEqual(said.filter((m) => m.type === 'demolish'), [{ type: 'demolish', carId: 'blue-1', byId: 'orange-1' }]);
    assert.ok(guest.me.position.distanceTo(host.sim.carById.get('orange-1').position) < 1);
    host.dispose(); guest.dispose();
  });

  test(`online, ${delay} ms away: the host rams the guest, who comes back with a camera cut and can drive`, async () => {
    const { host, guest, log, myId } = await online({ delay, seconds: 11.5, attacker: 'blue-1' });
    assert.equal(log.host.length, 1);
    assert.equal(log.host[0].carId, myId);
    assert.deepEqual(log.guestMe.map((e) => e.gone), [true, false], JSON.stringify(log.guestMe));
    assert.ok(log.guestMe[0].now - log.host[0].now < delay + 60);
    assert.ok(log.teleports >= 2, 'start and respawn cut the camera');
    const here = guest.me, there = host.sim.carById.get(myId);
    assert.ok(!here.demolished && here.body.isEnabled() && here.position.distanceTo(there.position) < 0.2);
    assert.ok(here.position.z < -40, 'orange end');
    host.dispose(); guest.dispose();
  });
}
