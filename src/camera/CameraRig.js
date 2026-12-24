import { Vector3, MathUtils } from 'three';
import { clamp, smoothFactor } from '../core/math.js';

const WORLD_UP = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();

/**
 * Car camera + ball camera (RL style), plus broadcast/orbit cameras for the
 * menu and end screen. Works on interpolated render transforms only, so it
 * never jitters with the physics tick. All tuning lives in config/camera.js.
 */
export class CameraRig {
  constructor(camera, cameraConfig) {
    this.camera = camera;
    this.cfg = cameraConfig;
    this.ballCam = !!cameraConfig.defaultBallCam;
    this.pos = new Vector3(0, 14, 45);
    this.lookDir = new Vector3(0, -0.3, -1).normalize();
    this.up = new Vector3(0, 1, 0);
    this.heading = new Vector3(0, 0, -1);
    this.dir = new Vector3(0, 0, -1);     // flat view direction, shared by both cameras
    this.elevation = 0;                    // rad, view line above (+) / below (-) the horizon
    this.anchor = new Vector3();
    this.stretch = 1;
    this.lastMode = 'car';
    this.fov = cameraConfig.fov;
    this.initialized = false;
    this.orbit = 0.4;
  }

  setBallCam(on) {
    this.ballCam = !!on;
  }

  toggleBallCam() {
    this.ballCam = !this.ballCam;
    return this.ballCam;
  }

  /** Skip smoothing on the next update (after respawns / mode changes). */
  snap() {
    this.initialized = false;
  }

  _flatten(v, U) {
    v.addScaledVector(U, -v.dot(U));
    if (v.lengthSq() < 1e-6) v.crossVectors(U, Math.abs(U.x) < 0.9 ? X_AXIS : Z_AXIS);
    return v.normalize();
  }

  /** Turns the unit vector `dir` (perpendicular to U) towards `target` around U by the fraction k. */
  _turn(dir, target, U, k) {
    const angle = Math.atan2(_d.crossVectors(dir, target).dot(U), dir.dot(target));
    dir.applyAxisAngle(U, angle * k);
  }

  /**
   * Rocket League style chase camera.
   *  - Car cam: behind the car while driving. In the air it follows the direction of flight, never
   *    the spinning car, so flips and air rolls turn the car on screen and not the whole world.
   *  - Ball cam: on the line ball -> car. When the ball is high the camera drops below the car and
   *    looks up; when it is lower the camera looks down on both.
   *  - The horizon stays level in the air and tilts only while driving on walls.
   * @param {number} dt frame time
   * @param {{carPos, carQuat, carVel, grounded:boolean, ballPos, ballVisible:boolean, arenaHeight:number}} t
   */
  update(dt, t) {
    const cfg = this.cfg;
    const first = !this.initialized;
    const k = (rate) => (first ? 1 : smoothFactor(rate, dt));
    const fwd = _a.set(0, 0, -1).applyQuaternion(t.carQuat);
    const carUp = _b.set(0, 1, 0).applyQuaternion(t.carQuat);
    this.up.lerp(t.grounded ? carUp : WORLD_UP, k(cfg.upSmoothing));
    if (this.up.lengthSq() < 1e-4) this.up.copy(WORLD_UP);
    const U = this.up.normalize();
    const speed = t.carVel.length();

    // Where car cam points: the nose on the ground, the direction of flight in the air.
    const want = _c.copy(t.grounded || first ? fwd : t.carVel);
    want.addScaledVector(U, -want.dot(U));
    const usable = t.grounded || first ? want.lengthSq() > 0.02 : want.lengthSq() > 9;
    this._flatten(this.heading, U);
    if (usable) {
      want.normalize();
      // Flying backwards (back flip, half flip): hold the view until the car is on its wheels again.
      if (first) this.heading.copy(want);
      else if (t.grounded) this._turn(this.heading, want, U, k(cfg.swivelSmoothing));
      else if (want.dot(this.heading) > 0.2) this._turn(this.heading, want, U, k(cfg.airSwivelSmoothing));
    }

    const useBall = this.ballCam && t.ballVisible;
    this._flatten(this.dir, U);
    let elevation = t.grounded ? 0 : clamp(Math.atan2(t.carVel.dot(U), Math.max(8, speed)) * 0.35, -0.3, 0.3);
    if (useBall) {
      const toBall = _c.copy(t.ballPos).sub(t.carPos);
      const up = toBall.dot(U) - cfg.height * 0.5;
      toBall.addScaledVector(U, -toBall.dot(U));
      const flat = toBall.length();
      elevation = clamp(Math.atan2(up, Math.max(flat, 0.5)) * cfg.ballCamPitch, -cfg.ballCamMaxDown, cfg.ballCamMaxElevation);
      // Right under / over the ball its direction is meaningless: keep the current one.
      const trust = clamp((flat - 0.8) / 2.2, 0, 1);
      if (flat > 1e-3) this._turn(this.dir, toBall.divideScalar(flat), U, first ? 1 : trust * k(cfg.ballCamSmoothing));
    } else {
      this._turn(this.dir, this.heading, U, k(this.lastMode === 'ball' ? cfg.transitionRate : 40));
      if (this.dir.dot(this.heading) > 0.999) this.lastMode = 'car';
    }
    if (useBall) this.lastMode = 'ball';
    this.elevation += (elevation - this.elevation) * k(useBall ? cfg.ballCamSmoothing : cfg.airSwivelSmoothing);

    // The anchor follows the car exactly along the field and a little late in height, so a jump is
    // visible as the car leaving the ground instead of the whole stadium sinking.
    if (first) this.anchor.copy(t.carPos);
    const lag = clamp(U.y, 0, 1);
    const y = this.anchor.y + (t.carPos.y - this.anchor.y) * k(cfg.heightRate + (1 - lag) * 30);
    this.anchor.set(t.carPos.x, clamp(y, t.carPos.y - cfg.maxHeightLag, t.carPos.y + cfg.maxHeightLag), t.carPos.z);

    // Lower stiffness = the camera falls further back at speed.
    const stretch = 1 + (1 - clamp(cfg.stiffness, 0, 1)) * 0.45 * clamp(speed / 23, 0, 1);
    this.stretch += (stretch - this.stretch) * k(5);
    const back = cfg.distance * this.stretch;
    const ce = Math.cos(this.elevation), se = Math.sin(this.elevation);
    this.pos.copy(this.anchor).addScaledVector(this.dir, -back * ce).addScaledVector(U, cfg.height - back * se);
    if (t.arenaHeight) this.pos.y = clamp(this.pos.y, 0.35, t.arenaHeight - 0.35);

    // Look along the same line, but never lose the car at the bottom (or top) of the picture.
    const toCar = _c.copy(t.carPos).sub(this.pos).normalize();
    const carElevation = Math.asin(clamp(toCar.dot(U), -1, 1));
    const halfV = MathUtils.degToRad(this.fov) / 2;
    const look = clamp(this.elevation + MathUtils.degToRad(cfg.angle), carElevation - halfV * 0.55, carElevation + halfV * 0.78);
    this.lookDir.copy(this.dir).multiplyScalar(Math.cos(look)).addScaledVector(U, Math.sin(look));
    this.initialized = true;
    this._apply(U, cfg.fov + cfg.speedFovBoost * clamp(speed / 23, 0, 1), dt);
  }

  _apply(U, fov, dt) {
    this.fov += (fov - this.fov) * smoothFactor(4, dt);
    const cam = this.camera;
    cam.position.copy(this.pos);
    cam.up.copy(U);
    cam.lookAt(_c.copy(this.pos).add(this.lookDir));
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  _follow(dt, desired, focus, posRate, lookRate, fov) {
    const look = _b.copy(focus).sub(desired).normalize();
    if (!this.initialized) {
      this.pos.copy(desired);
      this.lookDir.copy(look);
      this.initialized = true;
    } else {
      this.pos.lerp(desired, smoothFactor(posRate, dt));
      this.lookDir.lerp(look, smoothFactor(lookRate, dt)).normalize();
    }
    this.up.copy(WORLD_UP);
    this._apply(this.up, fov, dt);
  }

  /** TV-style side camera that follows the ball (menu background demo). */
  updateBroadcast(dt, ballPos, dims) {
    const desired = _a.set(-(dims.a - 4), 12, clamp(ballPos.z * 0.7, -dims.b + 12, dims.b - 12));
    this._follow(dt, desired, ballPos, 1.2, 2.5, this.cfg.fov - 8);
  }

  /** Slow orbit inside the arena (end screen). */
  updateOrbit(dt, dims, focus) {
    this.orbit += dt * 0.15;
    const desired = _a.set(Math.sin(this.orbit) * (dims.a - 8), 14, Math.cos(this.orbit) * (dims.b - 12));
    this._follow(dt, desired, focus ?? _d.set(0, 1, 0), 2, 2, this.cfg.fov);
  }
}
