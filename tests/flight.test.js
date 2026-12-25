import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, steps, C, place } from './helpers.js';

// Reference numbers: RocketSim (measured Rocket League car physics), same inputs, metres and seconds.
const RAD = Math.PI / 180;
async function carSim(car = 'kartal-kirmizi') {
  const sim = await createSim({ players: [{ id: 'player', team: 'blue', kind: 'human', car }] });
  sim.ball.setEnabled(false);
  return { sim, car: sim.cars[0] };
}
/** Drives at 14 m/s, jumps, and flips 0.15 s later in the given direction. Calls each(t) after every tick. */
async function flip(sim, car, dir, each, after = () => ({}), seconds = 1.7) {
  place(car, 6, 42, 0);
  steps(sim, 0.5);
  car.body.setLinvel({ x: 0, y: 0, z: -14 }, true);
  steps(sim, seconds, (t) => ({ player: C({
    throttle: 1,
    jump: t < 0.1 || (t >= 0.15 && t < 0.2),
    ...(t >= 0.15 && t < 0.2 ? dir : after(t)),
  }) }), each);
}
/** Turned angle around the car's own axis, measured from its orientation (not from angular velocity). */
function turnMeter(car, axis) {
  const prev = car.quaternion.clone();
  let total = 0;
  return () => {
    const d = prev.clone().invert().multiply(car.quaternion);
    total += 2 * Math.atan2(d[axis], d.w) * (d.w < 0 ? -1 : 1);
    prev.copy(car.quaternion);
    return total / RAD;
  };
}

test('front, back and side flips turn all the way round and land on the wheels', async () => {
  for (const id of ['kartal-kirmizi', 'poyraz-beyaz', 'pars-kum', 'lodos-bordo', 'manda-yesil']) {
    for (const [name, dir, axis] of [['front', { pitch: 1 }, 'x'], ['back', { pitch: -1 }, 'x'], ['side', { yaw: 1, steer: 1 }, 'z']]) {
      const { sim, car } = await carSim(id);
      let meter = null, turned = 0;
      await flip(sim, car, dir, () => { meter ??= turnMeter(car, axis); turned = meter(); }, undefined, 2);
      assert.ok(Math.abs(turned) > 340 && Math.abs(turned) < 380, `${id} ${name} flip turned ${turned.toFixed(0)}`);
      assert.ok(car.up.y > 0.98 && car.state.onGround, `${id} ${name}: up ${car.up.y} ground ${car.state.onGround}`);
      sim.dispose();
    }
  }
});

test('a flip keeps rising for a moment, then hangs flat instead of dropping', async () => {
  const { sim, car } = await carSim();
  const vy = {};
  await flip(sim, car, { pitch: 1 }, (t) => { vy[t.toFixed(2)] = car.velocity.y; });
  assert.ok(vy['0.25'] > 2, `0.1 s into the flip it still rises: ${vy['0.25']}`);          // RL 2.2
  for (const t of ['0.50', '0.60', '0.70']) assert.ok(Math.abs(vy[t]) < 0.4, `t ${t}: ${vy[t]}`); // RL -0.16
  sim.dispose();
});

test('flip cancel: pulling the stick back stops a front flip (half flip / speed flip)', async () => {
  const { sim, car } = await carSim();
  let meter = null, turned = 0, at08 = 0;
  await flip(sim, car, { pitch: 1 }, (t) => { meter ??= turnMeter(car, 'x'); turned = meter(); if (t < 0.8) at08 = turned; },
    (t) => (t >= 0.2 && t < 0.9 ? { pitch: -1 } : {}));
  assert.ok(Math.abs(at08) < 130, `cancelled flip turned ${at08.toFixed(0)} by 0.8 s (a full one: ~270)`);
  sim.dispose();
});

test('no stick control during a flip, pitch stays locked for a moment after it', async () => {
  const wobble = async (after) => {
    const { sim, car } = await carSim();
    const q = {};
    await flip(sim, car, { pitch: 1 }, (t) => { q[t.toFixed(2)] = car.quaternion.clone(); }, after);
    sim.dispose();
    return q;
  };
  const plain = await wobble(() => ({}));
  const stirred = await wobble((t) => (t >= 0.2 ? { yaw: 1, pitch: 1 } : {}));
  assert.ok(plain['0.70'].angleTo(stirred['0.70']) < 0.02, 'yaw has no effect while flipping');
});

test('stall: yaw and roll against each other hang in the air without spinning', async () => {
  const { sim, car } = await carSim();
  let spin = 0, vyMid = null;
  await flip(sim, car, { yaw: 1, roll: -1 }, (t) => { if (t < 0.7) spin = Math.max(spin, Math.abs(car.angularVelocity.dot(car.right))); if (t > 0.6) vyMid ??= car.velocity.y; });
  assert.ok(spin < 0.5 && Math.abs(vyMid) < 0.4, `spin ${spin} vy ${vyMid}`);
  sim.dispose();
});

test('heights: tap, held and double jump match the reference', async () => {
  const peak = async (jump) => {
    const { sim, car } = await carSim();
    steps(sim, 0.75);
    const y0 = car.position.y;
    let top = 0;
    steps(sim, 2.4, (t) => ({ player: C({ jump: jump(t) }) }), () => (top = Math.max(top, car.position.y - y0)));
    sim.dispose();
    return top;
  };
  assert.ok(Math.abs(await peak((t) => t < 0.05) - 0.89) < 0.15);
  assert.ok(Math.abs(await peak((t) => t < 0.25) - 2.15) < 0.2);
  assert.ok(Math.abs(await peak((t) => t < 0.2 || (t > 0.3 && t < 0.35)) - 4.42) < 0.3);
});

test('fast aerial: jump + tilt + boost + second jump reaches the ceiling area in 2 s', async () => {
  const { sim, car } = await carSim();
  place(car, 0, 20, 0);
  steps(sim, 0.5);
  const y0 = car.position.y;
  let h = 0;
  steps(sim, 2, (t) => ({ player: C({ jump: t < 0.2 || (t > 0.3 && t < 0.35), pitch: t < 0.3 || (t > 0.35 && t < 0.45) ? -1 : 0, boost: t > 0.05 }) }), () => (h = car.position.y - y0));
  assert.ok(Math.abs(h - 16.26) < 1.2, `height ${h}`);
  sim.dispose();
});

test('auto roll: gas on the side puts the car back on its wheels', async () => {
  const { sim, car } = await carSim();
  car.reset({ x: 0, y: 0.5, z: 20 }, 0);
  car.body.setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }, true);
  car._readBody();
  steps(sim, 0.6);
  assert.ok(car.up.y < 0.5, 'lies on its side');
  steps(sim, 1.5, () => ({ player: C({ throttle: 1 }) }));
  assert.ok(car.up.y > 0.95 && car.state.onGround, `up ${car.up.y}`);
  sim.dispose();
});

test('flip reset: four wheels on the ball give the flip back', async () => {
  const { sim, car } = await carSim();
  let resets = 0;
  sim.events.on('flipReset', () => resets++);
  steps(sim, 0.5);
  steps(sim, 0.4, (t) => ({ player: C({ jump: t < 0.1 || (t > 0.2 && t < 0.25) }) }));
  assert.equal(car.hasFlipAvailable, false, 'double jump used up');
  sim.ball.setEnabled(true);
  const p = car.position;
  car.reset({ x: 0, y: 8, z: 10 }, 0); // keep the used-up state across the move
  Object.assign(car.state, { hasJumped: true, hasDoubleJumped: true, timeSinceJump: 1 });
  sim.ball.reset({ x: p.x, y: 8 - sim.ball.radius - car.cfg.hitbox.halfHeight - 0.15, z: 10 });
  steps(sim, 0.3);
  assert.ok(resets >= 1 && car.hasFlipAvailable, `resets ${resets}`);
  sim.dispose();
});
