import * as THREE from 'three';
import { CONFIG } from '../config/index.js';
import { carShape, restSuspension, shapeRestHeight } from '../game/carPhysics.js';
import { DEFAULT_CAR, carInfo, cleanCar } from './cars.js';
import { carModel } from './carModels.js';

/** Team colours: the glow under every car (the cars keep their own paint). */
export const TEAM_GLOW = Object.freeze({ blue: 0x2a8cff, orange: 0xff7a1f });

const REST_SUSPENSION = restSuspension(CONFIG.physics);
const MAX_DROP = 0.05; // m a wheel can visibly hang down / compress beyond rest
const AIR_DROOP = 0.045; // m the wheels sink out of the arches when the car leaves the ground
const _acc = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Height of a car's body origin above the ground when it stands still. */
export const restHeightOf = (carId) => shapeRestHeight(carShape(cleanCar(carId)));

// Soft rounded glow, generated once (no canvas needed, so it also works in Node).
let glowTexture = null;
function glow() {
  if (glowTexture) return glowTexture;
  const w = 64, h = 64, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.max(0, Math.abs((x + 0.5) / w * 2 - 1) - 0.55) / 0.45;
    const dy = Math.max(0, Math.abs((y + 0.5) / h * 2 - 1) - 0.55) / 0.45;
    const a = Math.max(0, 1 - Math.hypot(dx, dy)) ** 1.6;
    data.set([255, 255, 255, Math.round(a * 255)], (y * w + x) * 4);
  }
  glowTexture = new THREE.DataTexture(data, w, h);
  glowTexture.needsUpdate = true;
  glowTexture.userData.shared = true;
  return glowTexture;
}

/**
 * One car on screen. Reads the CarController state each frame (interpolated
 * transform, wheel suspension/steer/spin, boost) and never writes back to physics.
 * The model is placed in the same frame as the physics hitbox (carCatalog.js shape),
 * so what you see is what the ball hits.
 */
export class CarView {
  constructor(car, parent, carId = DEFAULT_CAR) {
    this.car = car;
    this.group = new THREE.Group();
    this.group.name = `car-${car.id}`;
    this.shell = new THREE.Group();
    this.shell.name = 'shell';
    this.group.add(this.shell);
    // Suspension feel (visual only): the body squats, leans and settles on its wheels.
    this.lean = { pitch: 0, roll: 0, y: 0, vPitch: 0, vRoll: 0, vY: 0 };
    this.droop = 0;
    this.lastVelocity = null;
    this.wheelViews = [];

    this.glowMat = new THREE.MeshBasicMaterial({
      color: TEAM_GLOW[car.team] ?? TEAM_GLOW.blue, map: glow(), transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.glowMat);
    this.glow.renderOrder = 1;
    this.group.add(this.glow);

    // Boost flame, one per rocket nozzle (drawn for a nozzle of radius 0.12 m and scaled to the real one).
    const cone = (r, length) => new THREE.ConeGeometry(r, length, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, length / 2);
    const flameMat = (color, k, opacity) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flameParts = [[cone(0.12, 0.95), flameMat(0xff7a1c, 1.1, 0.5)], [cone(0.08, 0.6), flameMat(0xffc46a, 1.5, 0.8)], [cone(0.045, 0.3), flameMat(0xfff3d8, 2, 0.9)]];
    this.flame = new THREE.Group();
    this.flame.visible = false;
    this.group.add(this.flame);

    this.nozzleLocal = new THREE.Vector3();
    this.renderPos = new THREE.Vector3();
    this.renderQuat = new THREE.Quaternion();
    this.carId = null;
    this.setCar(carId);
    parent.add(this.group);
  }

  /** Swaps the car model (see cars.js). Unknown ids fall back to the default car. */
  setCar(id) {
    const next = cleanCar(id);
    if (next === this.carId) return;
    this.carId = next;
    for (const child of [...this.shell.children]) {
      this.shell.remove(child);
      child.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    }
    const shape = carShape(next);
    const yc = shapeRestHeight(shape);
    this.shell.position.set(0, -yc, 0); // model ground (y = 0) -> under the body origin
    const model = carModel(next);
    if (model) this._buildFromModel(model);
    else this._buildPlaceholder(shape);
    const hb = shape.hitbox;
    this.glow.scale.set(hb.halfWidth * 2 + 0.7, 1, hb.halfLength * 2 + 0.7);
    this.glow.position.set(0, -yc + 0.03, 0);
    this._placeFlames(carInfo(next).nozzles ?? [{ x: 0, y: hb.bottom + (hb.top - hb.bottom) * 0.3, z: hb.halfLength - 0.01, r: 0.12 }], yc);
  }

  /** nozzles: mouths of the rockets in model coordinates. The exhaust trail starts from their middle. */
  _placeFlames(nozzles, yc) {
    this.flame.clear(); // geometry and materials are reused
    this.nozzleLocal.set(0, 0, 0);
    for (const n of nozzles) {
      const one = new THREE.Group();
      for (const [geometry, material] of this.flameParts) one.add(new THREE.Mesh(geometry, material));
      const k = n.r / 0.12;
      one.position.set(n.x, n.y - yc, n.z - 0.06);
      one.scale.set(k, k, Math.sqrt(k));
      this.flame.add(one);
      this.nozzleLocal.add(_acc.set(n.x, n.y - yc, n.z + 0.03));
    }
    this.nozzleLocal.divideScalar(nozzles.length);
  }

  _buildFromModel(model) {
    this.body = new THREE.Group(); // its own group: the model's node keeps its built-in placement
    this.body.add(model.body.clone());
    this.shell.add(this.body);
    this.wheelViews = model.wheels.map((w) => {
      const steer = new THREE.Group();
      steer.position.copy(w.center);
      const spin = new THREE.Group(); // turns around the axle
      for (const mesh of w.part.children) spin.add(mesh.clone());
      steer.add(spin);
      this.shell.add(steer);
      return { steer, spin, base: w.center.clone() };
    });
  }

  /** Used when cars.glb could not be loaded (and in Node tests): a box the size of the hitbox. */
  _buildPlaceholder(shape) {
    const hb = shape.hitbox;
    const paint = new THREE.MeshStandardMaterial({ color: 0x8a96a3, roughness: 0.5 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(hb.halfWidth * 2, hb.top - hb.bottom, hb.halfLength * 2)
      .translate(0, (hb.top + hb.bottom) / 2, 0), paint);
    body.castShadow = true;
    this.body = new THREE.Group();
    this.body.add(body);
    this.shell.add(this.body);
    const r = shape.wheelRadius;
    const tire = new THREE.CylinderGeometry(r, r, 0.12, 16).rotateZ(Math.PI / 2);
    this.wheelViews = [shape.front, shape.front, shape.rear, shape.rear].map((p, i) => {
      const steer = new THREE.Group();
      steer.position.set(i % 2 ? p.x : -p.x, r, p.z);
      const spin = new THREE.Mesh(tire, trim);
      steer.add(spin);
      this.shell.add(steer);
      return { steer, spin, base: steer.position.clone() };
    });
  }

  /** dt = frame time; 0 (tests, garage) skips the suspension animation. */
  update(alpha, dt = 0) {
    const car = this.car;
    const s = car.state;
    car.getRenderTransform(alpha, this.renderPos, this.renderQuat);
    this.group.position.copy(this.renderPos);
    this.group.quaternion.copy(this.renderQuat);
    this.group.visible = !car.demolished;
    if (car.demolished) { this.lastVelocity = null; return; } // blown up: nothing to draw until it is back
    this._animateSuspension(dt);
    for (let i = 0; i < this.wheelViews.length; i++) {
      const w = car.wheels[i], v = this.wheelViews[i];
      if (!w) continue;
      const drop = THREE.MathUtils.clamp(w.suspension - REST_SUSPENSION, -MAX_DROP, MAX_DROP) + this.droop;
      v.steer.position.set(v.base.x, v.base.y - drop, v.base.z);
      v.steer.rotation.y = -w.steer;
      v.spin.rotation.x = -w.spin;
    }
    this.flame.visible = s.isBoosting;
    if (s.isBoosting) for (const one of this.flame.children) one.children[0].scale.z = one.children[1].scale.z = (s.isSupersonic ? 1.35 : 1) * (0.85 + Math.random() * 0.3);
    // The team light belongs to the ground under the car: it goes out as soon as the car takes off.
    const target = s.onGround ? 0.6 : 0;
    this.glowMat.opacity += (target - this.glowMat.opacity) * (dt > 0 ? 1 - Math.exp(-14 * dt) : 1);
    this.glow.visible = this.glowMat.opacity > 0.01;
  }

  _animateSuspension(dt) {
    const car = this.car, L = this.lean;
    if (dt <= 0 || !this.body) return;
    this.droop += ((car.state.onGround ? 0 : AIR_DROOP) - this.droop) * (1 - Math.exp(-16 * dt));
    if (!this.lastVelocity) { this.lastVelocity = car.velocity.clone(); return; }
    _acc.copy(car.velocity).sub(this.lastVelocity).divideScalar(dt).applyQuaternion(_q.copy(this.renderQuat).invert());
    this.lastVelocity.copy(car.velocity);
    if (_acc.lengthSq() > 250000) _acc.set(0, 0, 0); // respawn, not a movement
    const lim = THREE.MathUtils.clamp;
    const grounded = car.state.onGround;
    // Targets in the car's frame: x right, y up, -z forward.
    const pitch = grounded ? lim(-_acc.z * 0.0016, -0.035, 0.035) : 0;
    const roll = grounded ? lim(_acc.x * 0.0011, -0.045, 0.045) : 0;
    const y = lim(-_acc.y * 0.0007, -0.035, 0.02);
    const h = Math.min(dt, 1 / 30), k = 260, c = 20;
    for (const [name, v, target] of [['pitch', 'vPitch', pitch], ['roll', 'vRoll', roll], ['y', 'vY', y]]) {
      L[v] += (k * (target - L[name]) - c * L[v]) * h;
      L[name] += L[v] * h;
    }
    this.body.rotation.set(L.pitch, 0, L.roll);
    this.body.position.y = lim(L.y, -0.03, 0.03);
  }

  nozzleWorld(out) {
    return out.copy(this.nozzleLocal).applyQuaternion(this.renderQuat).add(this.renderPos);
  }
}
