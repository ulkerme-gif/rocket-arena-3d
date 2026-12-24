import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { CameraRig } from '../src/camera/CameraRig.js';
import { CONFIG } from '../src/config/index.js';
import { createSim, C, place, steps } from './helpers.js';

const DT = 1 / 60;
function rig(ballCam) {
  const r = new CameraRig(new PerspectiveCamera(72, 4 / 3, 0.1, 600), { ...CONFIG.camera });
  r.setBallCam(ballCam);
  return r;
}
const follow = (r, sim) => {
  const car = sim.cars[0];
  r.update(DT, { carPos: car.position, carQuat: car.quaternion, carVel: car.velocity, grounded: car.state.onGround, ballPos: sim.ball.position, ballVisible: true, arenaHeight: sim.dims.H });
  r.camera.updateMatrixWorld();
};
const onScreen = (r, p) => p.clone().project(r.camera);

test('car cam does not whip around during a front flip and keeps the horizon level', async () => {
  const sim = await createSim();
  const car = sim.cars[0], r = rig(false);
  place(car, 6, 42, 0);
  steps(sim, 1, () => ({ player: C({ throttle: 1 }) }));
  for (let i = 0; i < 30; i++) follow(r, sim);
  let turn = 0, roll = 0;
  for (let f = 0; f < 80; f++) {
    const t = f * DT;
    for (let k = 0; k < 2; k++) sim.step({ player: C({ throttle: 1, jump: t < 0.1 || (t > 0.15 && t < 0.2), pitch: t > 0.15 && t < 0.2 ? 1 : 0 }) });
    follow(r, sim);
    turn = Math.max(turn, new Vector3(0, 0, -1).angleTo(r.lookDir.clone().setY(0).normalize()));
    roll = Math.max(roll, new Vector3(0, 1, 0).angleTo(r.up));
  }
  assert.ok(turn < 0.05, `view turned ${turn}`);
  assert.ok(roll < 0.05, `horizon tilted ${roll}`);
  sim.dispose();
});

test('ball cam: a high ball is seen above the car, the car stays in the picture, the camera stays above the grass', async () => {
  const sim = await createSim();
  const car = sim.cars[0], r = rig(true);
  place(car, 0, 14, 0);
  for (const [y, z] of [[2, 0], [8, 2], [15, 5], [18, 12]]) {
    sim.ball.reset({ x: 1, y, z });
    r.snap();
    for (let i = 0; i < 40; i++) follow(r, sim);
    const c = onScreen(r, car.position), b = onScreen(r, sim.ball.position);
    assert.ok(Math.abs(c.y) < 1 && Math.abs(c.x) < 0.6, `ball at ${y}: car at ${c.x.toFixed(2)}, ${c.y.toFixed(2)}`);
    assert.ok(b.y > c.y, `ball at ${y}: drawn above the car`);
    if (z < 10) assert.ok(Math.abs(b.y) < 1, `ball at ${y} visible (${b.y.toFixed(2)})`);
    assert.ok(r.pos.y >= 0.35, 'camera above the floor');
  }
  sim.dispose();
});

test('switching ball cam on with the ball straight behind never produces a broken view', async () => {
  const sim = await createSim();
  const car = sim.cars[0], r = rig(false);
  place(car, 0, 10, 0);
  sim.ball.reset({ x: 0, y: 1, z: 30 });
  for (let i = 0; i < 20; i++) follow(r, sim);
  r.setBallCam(true);
  for (let i = 0; i < 90; i++) { follow(r, sim); assert.ok(Number.isFinite(r.pos.x + r.lookDir.y)); }
  assert.ok(r.lookDir.z > 0.8, 'looks at the ball');
  sim.dispose();
});
