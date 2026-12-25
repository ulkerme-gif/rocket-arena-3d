import { Quaternion, Vector3 } from 'three';
import { CONFIG } from '../config/index.js';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { CarController, NEUTRAL_CONTROLS } from '../physics/CarController.js';
import { Ball } from '../physics/Ball.js';
import { BallHitSystem } from '../physics/BallHitSystem.js';
import { GROUPS } from '../physics/collisionGroups.js';
import { DemolitionSystem } from '../game/DemolitionSystem.js';
import { buildArenaGeometry } from '../arena/ArenaGeometry.js';
import { ArenaPhysics } from '../arena/ArenaPhysics.js';
import { carPhysicsConfig } from '../game/carPhysics.js';
import { configForMutator } from '../game/mutators.js';
import { clamp, evalCurve } from '../core/math.js';
import { INPUT_TICKS, LEAD_UNKNOWN, encodeInputs, newer, quantizeControls } from '../net/wire.js';

const HISTORY = 128;          // ticks kept for rewinding (~1 s)
const MAX_AHEAD = 60;         // stop predicting this many ticks after the last word from the host
const TELEPORT = 4;           // m; bigger corrections are respawns and are shown at once
const LEAD_TARGET = 2.5;      // ticks an input should reach the host before it is needed
const LEAD_WINDOW = 60;       // snapshots (~1 s) used to measure it
// Differences below these are left alone: packets are rounded and both worlds are not bit-identical.
const CAR_TOLERANCE = { position: 0.05, velocity: 0.3, angle: 0.035, spin: 0.35 };
const BALL_TOLERANCE = { position: 0.05, velocity: 0.3 };

const _v = new Vector3();
const _q = new Quaternion();
const _r = new Quaternion();
const _axis = new Vector3();
const _drawn = new Vector3();
const _drawnQ = new Quaternion();
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Turns q by the angular velocity w over dt. */
function spinBy(q, w, dt) {
  const angle = w.length() * dt;
  if (angle > 1e-6) q.premultiply(_r.setFromAxisAngle(_axis.copy(w).normalize(), angle)).normalize();
}

/**
 * Pose for drawing one body: smooth between the last two ticks, plus a correction offset that fades
 * out. When the host disagrees, the body itself jumps to the right place but the picture glides there.
 */
class Drawn {
  constructor(rate) {
    this.rate = rate;
    this.offset = new Vector3();
    this.turn = new Quaternion();
  }

  pose(body, alpha, outPos, outQuat) {
    outPos.lerpVectors(body.prevPosition, body.position, alpha).add(this.offset);
    outQuat.slerpQuaternions(body.prevQuaternion, body.quaternion, alpha).premultiply(this.turn);
  }

  /** Call around a change of the body: keeps the picture where it was. */
  absorb(body, alpha, change) {
    this.pose(body, alpha, _drawn, _drawnQ);
    const from = _drawn.clone(), fromQ = _drawnQ.clone();
    change();
    this.offset.set(0, 0, 0);
    this.turn.identity();
    this.pose(body, alpha, _drawn, _drawnQ);
    this.offset.copy(from).sub(_drawn);
    if (this.offset.length() > TELEPORT) { this.offset.set(0, 0, 0); return true; }
    this.turn.copy(fromQ).multiply(_drawnQ.invert()).normalize();
    return false;
  }

  fade(dt) {
    const k = Math.exp(-this.rate * dt);
    this.offset.multiplyScalar(k);
    this.turn.slerp(_q.identity(), 1 - k);
  }
}

/** Another player's car: drawn (and solid) where it should be by now, judging from the last snapshot. */
class Ghost {
  constructor(physics, config, id, team) {
    this.id = id;
    this.team = team;
    this.demolished = false;
    this.goneAt = null; // tick on which this tablet saw the car explode, until the host has had its say
    this.physics = physics;
    this.position = new Vector3(); this.quaternion = new Quaternion();
    this.velocity = new Vector3(); this.angularVelocity = new Vector3();
    this.prevPosition = new Vector3(); this.prevQuaternion = new Quaternion();
    this.forward = new Vector3(0, 0, -1);
    this.drawn = new Drawn(11);
    this.info = null; // last snapshot entry
    this.body = physics.world.createRigidBody(physics.RAPIER.RigidBodyDesc.dynamic().setCanSleep(false).setGravityScale(0));
    this.collider = null;
    this.setShape(config);
  }

  setShape(config) {
    const R = this.physics.RAPIER, c = config.car, h = c.hitbox;
    const gone = this.demolished;
    this.setDemolished(false);
    this.car = c;
    this.boost = config.boost;
    if (this.collider) this.physics.world.removeCollider(this.collider, false);
    this.collider = this.physics.world.createCollider(R.ColliderDesc.cuboid(h.halfWidth, h.halfHeight, h.halfLength)
      .setMass(c.mass).setFriction(c.friction).setRestitution(0)
      .setRestitutionCombineRule(R.CoefficientCombineRule.Min).setCollisionGroups(GROUPS.car), this.body);
    this.setDemolished(gone);
  }

  setDemolished(on) {
    if (this.demolished === on) return;
    this.demolished = on;
    this.body.setEnabled(!on);
  }

  /** Places the car where the snapshot says and moves it `seconds` ahead with its own controls. */
  setFrom(info, seconds, gravity) {
    this.info = info;
    this.position.copy(info.position);
    this.quaternion.copy(info.quaternion);
    this.velocity.copy(info.velocity);
    this.angularVelocity.copy(info.angularVelocity);
    if (info.demolished) seconds = 0;
    const steps = Math.ceil(seconds / 0.02);
    const dt = steps ? seconds / steps : 0;
    for (let i = 0; i < steps; i++) this._drive(dt, gravity);
    this.write();
  }

  _drive(dt, gravity) {
    const info = this.info, v = this.velocity, max = this.car.maxSpeed;
    this.forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    if (info.onGround) {
      // Rolling: the speed turns together with the car; gas and boost keep working.
      const along = v.dot(this.forward);
      let a = info.throttle * along >= 0 ? info.throttle * evalCurve(this.car.drive.throttleAccelCurve, Math.abs(along)) : -Math.sign(along) * this.car.drive.brakeAccel;
      if (info.isBoosting) a = this.boost.groundAccel + evalCurve(this.car.drive.throttleAccelCurve, Math.abs(along));
      v.addScaledVector(this.forward, a * dt);
      const angle = this.angularVelocity.length() * dt;
      if (angle > 1e-6) v.applyAxisAngle(_axis.copy(this.angularVelocity).normalize(), angle);
    } else {
      v.y += gravity * dt;
      if (info.isBoosting) v.addScaledVector(this.forward, this.boost.airAccel * dt);
    }
    if (v.length() > max) v.setLength(max);
    this.position.addScaledVector(v, dt);
    if (this.position.y < 0.25) { this.position.y = 0.25; v.y = Math.max(0, v.y); }
    spinBy(this.quaternion, this.angularVelocity, dt);
  }

  write() {
    const { position: p, quaternion: q, velocity: v, angularVelocity: w } = this;
    this.body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    this.body.setAngvel({ x: w.x, y: w.y, z: w.z }, true);
  }

  capturePrevious() { this.prevPosition.copy(this.position); this.prevQuaternion.copy(this.quaternion); }

  /** One tick on its own course (it is only pushed around inside the physics step, never steered by it). */
  tick(dt, gravity) { if (this.demolished) return; this._drive(dt, gravity); this.write(); }
}

/**
 * The guest's own copy of the match, running AHEAD of the host by the travel time of its inputs.
 *
 * - Your car reacts to your controls in the same frame, with exactly the host's car physics.
 * - The ball is simulated here too, so your touches are immediate and look right.
 * - Inputs are tagged with the tick they belong to; the host applies them on that tick, so both worlds
 *   normally agree and nothing has to be corrected. When they do not (someone else hit the ball, a
 *   packet came late), the world rewinds to the host's state, replays your inputs, and the picture
 *   glides to the new position within ~0.1 s.
 */
export class GuestWorld {
  /** seats: [{ id, team }] in seatList order; carOf(id) -> car model id. */
  constructor({ RAPIER, config = CONFIG, mutator, seats, myId, carOf = () => null, geometry = null }) {
    this.config = configForMutator(config, mutator);
    const physics = this.config.physics;
    this.physics = new PhysicsWorld(RAPIER, physics);
    this.dt = this.physics.dt;
    this.geometry = geometry ?? buildArenaGeometry(config.arena);
    this.arena = new ArenaPhysics(this.physics, this.geometry, physics.arenaSurface);
    this.ball = new Ball(this.physics, physics.ball);
    this.ballDrawn = new Drawn(13);
    this.myId = myId;
    this.models = new Map(seats.map((s) => [s.id, carOf(s.id)]));
    const mine = seats.find((s) => s.id === myId);
    this.me = new CarController(this.physics, { id: myId, team: mine.team, physicsConfig: carPhysicsConfig(physics, this.models.get(myId)) });
    this.me.unlimitedBoost = !!this.config.mutatorSettings.infiniteBoost;
    this.me.ball = this.ball;
    this.me.onEvent = (type, payload) => { if (!this.replaying) this.onEvent?.(type, payload); };
    this.meDrawn = new Drawn(12);
    this.ghosts = new Map(seats.filter((s) => s.id !== myId).map((s) => [s.id, new Ghost(this.physics, carPhysicsConfig(physics, this.models.get(s.id)), s.id, s.team)]));
    this.ballHits = new BallHitSystem(physics, this.physics);
    this.demolitions = new DemolitionSystem(physics, this.physics);
    this.physics.step(); // builds the scene queries the wheels need

    this.onEvent = null;     // (type, payload) for your own jumps, flips, touches
    this.onTeleport = null;  // kickoff / respawn: cut the camera
    this.replaying = false;
    this.tick = null;        // last simulated tick
    this.alpha = 0;
    this.accumulator = 0;
    this.rate = 1;
    this.history = new Array(HISTORY).fill(null);
    this.latest = null;      // newest snapshot worked into this world
    this.newest = null;      // newest snapshot received
    this.incoming = null;    // waiting for the next frame
    this.leads = [];
    this.sentAt = new Map(); // tick -> time, for the ping display
    this.stats = { ping: null, received: 0, lost: 0, corrections: 0, snapshots: 0 };
  }

  setCar(id, model) {
    if (!this.models.has(id) || this.models.get(id) === model) return;
    this.models.set(id, model);
    const shape = carPhysicsConfig(this.config.physics, model);
    if (id === this.myId) this.me.setShape(shape);
    else this.ghosts.get(id).setShape(shape);
  }

  // ---------------------------------------------------------------- time

  /** Call once per frame with this frame's controls. */
  advance(frameDt, controls, now = performance.now()) {
    if (this.incoming) this._apply(this.incoming);
    if (this.tick === null) return;
    const input = quantizeControls(controls ?? NEUTRAL_CONTROLS);
    this.accumulator += Math.min(frameDt, 0.1) * this.config.physics.world.tickRate * this.rate;
    let steps = Math.floor(this.accumulator);
    this.accumulator -= steps;
    while (steps-- > 0) {
      if (this.tick - this.latest.tick >= MAX_AHEAD) break; // host silent: wait instead of guessing on
      this._step(this.tick + 1, input);
    }
    this.sentAt.set(this.tick, now);
    if (this.sentAt.size > 90) this.sentAt.delete(this.sentAt.keys().next().value);
    this.alpha = this.accumulator;
    this.meDrawn.fade(frameDt);
    this.ballDrawn.fade(frameDt);
    for (const g of this.ghosts.values()) g.drawn.fade(frameDt);
  }

  /** The packet to send after advance(): the controls of the last few ticks. */
  inputPacket() {
    if (this.tick === null) return null;
    const entries = [];
    for (let t = this.tick; t > this.tick - INPUT_TICKS; t--) {
      const h = this.history[((t % HISTORY) + HISTORY) % HISTORY];
      if (h?.tick !== t) break;
      entries.push(h.input);
    }
    return entries.length ? encodeInputs({ matchId: this.latest.matchId, tick: this.tick, entries }) : null;
  }

  _controlsEnabled(tick) {
    const s = this.latest;
    if (s.phase === 'playing' || s.phase === 'goal') return true;
    // The kickoff is predicted too, so everybody starts on the same tick as on the host.
    return s.phase === 'countdown' && tick >= s.tick + Math.ceil(s.countdown / this.dt - 0.05);
  }

  _step(tick, input) {
    const { me, ball, dt } = this;
    me.setControls(this._controlsEnabled(tick) ? input : null);
    ball.capturePrevious();
    me.capturePrevious();
    for (const g of this.ghosts.values()) g.capturePrevious();
    const mine = me.demolished ? [] : [me];
    const others = [...this.ghosts.values()].filter((g) => !g.demolished);
    for (const car of mine) car.preStep(dt);
    this.ballHits.capturePreStep(mine, ball);
    this.demolitions.capturePreStep([...mine, ...others]);
    this.physics.step();
    // Your own rams explode at once on this tablet. Being rammed is the host's decision.
    for (const hit of this.demolitions.detect(mine, others)) {
      DemolitionSystem.driveThrough(hit);
      hit.victim.goneAt = tick;
      hit.victim.setDemolished(true);
    }
    ball.postStep(dt);
    for (const car of mine) car.postStep(dt);
    const touches = this.ballHits.update(mine, ball, tick * dt);
    if (!this.replaying) for (const t of touches) if (t.isNewTouch) this.onEvent?.('ballHit', { carId: me.id, relativeSpeed: t.relativeSpeed });
    for (const g of this.ghosts.values()) g.tick(dt, this.physics.gravity);
    this.tick = tick;
    this.history[tick % HISTORY] = { tick, input, car: me.save(), ball: this._saveBall(), hits: this.ballHits.save(), rams: this.demolitions.save() };
  }

  _saveBall() {
    const b = this.ball;
    return { position: b.position.clone(), quaternion: b.quaternion.clone(), velocity: b.velocity.clone(), angularVelocity: b.angularVelocity.clone(), enabled: b.enabled };
  }

  _loadBall(s) {
    const b = this.ball;
    if (b.enabled !== s.enabled) b.setEnabled(s.enabled);
    b.body.setTranslation({ x: s.position.x, y: s.position.y, z: s.position.z }, true);
    if (s.quaternion) b.body.setRotation({ x: s.quaternion.x, y: s.quaternion.y, z: s.quaternion.z, w: s.quaternion.w }, true);
    b.body.setLinvel({ x: s.velocity.x, y: s.velocity.y, z: s.velocity.z }, true);
    b.body.setAngvel({ x: s.angularVelocity.x, y: s.angularVelocity.y, z: s.angularVelocity.z }, true);
    b.readState();
  }

  // ---------------------------------------------------------------- host's word

  /** Takes a decoded snapshot; it is worked in with the next frame. Returns false for late or foreign packets. */
  onSnapshot(s, now = performance.now()) {
    const last = this.newest;
    if (last) {
      if (s.matchId !== last.matchId) {
        if (!newer(s.matchId, last.matchId)) return false;
        this.tick = null; // a new match
        this.latest = null;
        this.leads.length = 0;
      } else if (s.tick <= last.tick) return false;
      else {
        const gap = (s.sequence - last.sequence) & 255;
        if (gap > 1 && gap < 100) this.stats.lost += gap - 1;
      }
    }
    this.stats.received++;
    this.newest = this.incoming = s;
    this._measure(s, s.cars.find((c) => c.id === this.myId), now);
    return true;
  }

  _apply(s) {
    this.incoming = null;
    this.stats.snapshots++;
    const last = this.latest;
    this.latest = s;
    const mine = s.cars.find((c) => c.id === this.myId);
    if (this.tick === null) { this._start(s, mine); return; }
    // Way off the host's clock (tablet slept, host paused): start over from this snapshot.
    if (s.tick > this.tick + 2 || this.tick - s.tick > MAX_AHEAD + 20) { this._start(s, mine); return; }

    const kickoff = last && last.phase === 'goal' && s.phase === 'countdown';
    const back = this.me.demolished && !mine.demolished; // after an explosion: a new place, not a movement
    this._reconcile(s, mine);
    if (back) { this.meDrawn.offset.set(0, 0, 0); this.meDrawn.turn.identity(); }
    if (kickoff || back) this.onTeleport?.();
  }

  /** Keeps inputs arriving at the host just before they are needed by running very slightly faster or slower. */
  _measure(s, mine, now) {
    if (!mine || mine.lead === LEAD_UNKNOWN) return;
    const sent = this.sentAt.get(s.tick + mine.lead);
    if (sent !== undefined) {
      const ping = now - sent;
      this.stats.ping = this.stats.ping === null ? ping : this.stats.ping + (ping - this.stats.ping) * 0.08;
    }
    this.leads.push(mine.lead);
    if (this.leads.length > LEAD_WINDOW) this.leads.shift();
    const sorted = [...this.leads].sort((a, b) => a - b);
    const low = sorted[Math.floor(sorted.length * 0.1)];
    const error = LEAD_TARGET - low;
    if (this.leads.length >= 12 && Math.abs(error) > 8) {
      this.accumulator += error; // far off (first second, network change): jump once
      if (this.accumulator < 0) this.accumulator = Math.max(this.accumulator, -20);
      this.leads.length = 0;
      this.rate = 1;
      return;
    }
    this.rate = this.leads.length < 12 ? 1 : 1 + clamp(error * 0.008, -0.03, 0.04);
  }

  _start(s, mine) {
    this.history.fill(null);
    this.accumulator = 0;
    this.rate = 1;
    this._applyHost(s, mine, null);
    this.tick = s.tick;
    this.history[s.tick % HISTORY] = { tick: s.tick, input: quantizeControls(NEUTRAL_CONTROLS), car: this.me.save(), ball: this._saveBall(), hits: this.ballHits.save(), rams: this.demolitions.save() };
    this._ghostsAt(s, 0);
    this.replaying = true;
    for (let i = 0; i < 10; i++) this._step(this.tick + 1, quantizeControls(NEUTRAL_CONTROLS));
    this.replaying = false;
    for (const d of [this.meDrawn, this.ballDrawn, ...[...this.ghosts.values()].map((g) => g.drawn)]) { d.offset.set(0, 0, 0); d.turn.identity(); }
    this._placeGhosts(s, false);
    this.onTeleport?.();
  }

  /** Puts your car and the ball exactly where the host has them at tick s.tick. */
  _applyHost(s, mine, then) {
    const base = then?.car ?? this.me.save();
    const state = { ...base.state, ...mine.jump, onGround: mine.onGround, isSupersonic: mine.isSupersonic, isBoosting: mine.isBoosting };
    state.autoFlip = mine.autoFlip && base.state.autoFlip;
    this.me.load({
      position: mine.position, quaternion: mine.quaternion, velocity: mine.velocity, angularVelocity: mine.angularVelocity,
      boost: mine.boost, state, demolished: mine.demolished,
    });
    this._loadBall({ ...s.ball, quaternion: then?.ball.quaternion ?? null });
    if (then) { this.ballHits.load(then.hits); this.demolitions.load(then.rams); }
    else { this.ballHits.reset(); this.demolitions.reset(); }
  }

  _agrees(s, mine, h) {
    const a = h.car, b = h.ball;
    if (!!a.demolished !== !!mine.demolished) return false;
    if (distance(a.position, mine.position) > CAR_TOLERANCE.position) return false;
    if (distance(a.velocity, mine.velocity) > CAR_TOLERANCE.velocity) return false;
    if (distance(a.angularVelocity, mine.angularVelocity) > CAR_TOLERANCE.spin) return false;
    if (a.quaternion.angleTo(_q.copy(mine.quaternion)) > CAR_TOLERANCE.angle) return false;
    if (a.state.hasFlipped !== mine.jump.hasFlipped || a.state.hasDoubleJumped !== mine.jump.hasDoubleJumped || a.state.hasJumped !== mine.jump.hasJumped) return false;
    if (b.enabled !== s.ball.enabled) return false;
    if (!s.ball.enabled) return true;
    return distance(b.position, s.ball.position) <= BALL_TOLERANCE.position && distance(b.velocity, s.ball.velocity) <= BALL_TOLERANCE.velocity;
  }

  _reconcile(s, mine) {
    const h = this.history[s.tick % HISTORY];
    const then = h?.tick === s.tick ? h : null;
    const target = this.tick;
    if (then && this._agrees(s, mine, then)) {
      const boost = mine.boost - then.car.boost; // pads picked up on the host
      if (Math.abs(boost) > 0.6) {
        this.me.boost = clamp(this.me.boost + boost, 0, this.config.physics.boost.max);
        for (let t = s.tick; t <= target; t++) { const q = this.history[t % HISTORY]; if (q?.tick === t) q.car.boost += boost; }
      }
    } else {
      this.stats.corrections++;
      const replay = () => {
        this._applyHost(s, mine, then);
        this.tick = s.tick;
        const old = this.history[s.tick % HISTORY];
        this.history[s.tick % HISTORY] = { tick: s.tick, input: old?.input ?? quantizeControls(NEUTRAL_CONTROLS), car: this.me.save(), ball: this._saveBall(), hits: this.ballHits.save(), rams: this.demolitions.save() };
        this._ghostsAt(s, 0);
        this.me.snapInterpolation();
        this.ball.snapInterpolation();
        this.replaying = true;
        let input = this.history[s.tick % HISTORY].input;
        while (this.tick < target) {
          const next = this.history[(this.tick + 1) % HISTORY];
          if (next?.tick === this.tick + 1) input = next.input;
          this._step(this.tick + 1, input);
        }
        this.replaying = false;
      };
      let jumped = false;
      this.ballDrawn.absorb(this.ball, this.alpha, () => { jumped = this.meDrawn.absorb(this.me, this.alpha, replay); });
      if (jumped) this.onTeleport?.();
    }
    this._placeGhosts(s, true);
  }

  _ghostsAt(s, seconds) {
    for (const info of s.cars) {
      const g = this.ghosts.get(info.id);
      if (!g) continue;
      if (g.goneAt !== null && g.goneAt > s.tick) g.goneAt = null; // the replay decides again
      this._hostSays(g, info, s.tick);
      g.setFrom(info, seconds, this.physics.gravity);
    }
  }

  /** Is that car on the field? Your own ram stays an explosion until a snapshot from after it arrives. */
  _hostSays(g, info, tick) {
    if (g.goneAt !== null && tick >= g.goneAt + 2) g.goneAt = null;
    g.setDemolished(info.demolished || g.goneAt !== null);
  }

  /** Other cars: always follow the newest snapshot, carried forward to the present. */
  _placeGhosts(s, smooth) {
    const ahead = clamp((this.tick - s.tick) * this.dt, 0, 0.35);
    for (const info of s.cars) {
      const g = this.ghosts.get(info.id);
      if (!g) continue;
      const wasGone = g.demolished;
      this._hostSays(g, info, s.tick);
      if (g.demolished && !info.demolished) continue; // exploded here, not yet in this snapshot
      const place = () => {
        g.setFrom(info, ahead, this.physics.gravity);
        // Previous tick of the new course, so drawing between ticks stays even.
        g.prevPosition.copy(g.position).addScaledVector(g.velocity, -this.dt);
        g.prevQuaternion.copy(g.quaternion);
        spinBy(g.prevQuaternion, _v.copy(g.angularVelocity).negate(), this.dt);
      };
      if (smooth && !wasGone) g.drawn.absorb(g, this.alpha, place);
      else { place(); g.drawn.offset.set(0, 0, 0); g.drawn.turn.identity(); }
    }
  }

  // ---------------------------------------------------------------- picture

  myPose(outPos, outQuat) { this.meDrawn.pose(this.me, this.alpha, outPos, outQuat); }
  ballPose(outPos, outQuat) { this.ballDrawn.pose(this.ball, this.alpha, outPos, outQuat); }
  ghostPose(id, outPos, outQuat) { const g = this.ghosts.get(id); g.drawn.pose(g, this.alpha, outPos, outQuat); return g; }

  dispose() { this.physics.dispose(); }
}
