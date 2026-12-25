import * as THREE from 'three';
import { CarView } from './CarView.js';
import { BallView } from './BallView.js';
import { BoostPadView } from './BoostPadView.js';
import { Effects } from './Effects.js';
import { TEAM_COLORS } from './ArenaView.js';
import { botCar, carInfo } from './cars.js';
import { disposeTree } from './carModels.js';

/**
 * Per-session visuals (cars, ball, pads, effects) for one Simulation.
 * Read-only consumer of simulation state and events.
 */
export class GameView {
  /** carFor(carId) -> car model id; defaults to the bots' choice for every seat. */
  constructor(renderer, sim, { carFor = botCar } = {}) {
    this.renderer = renderer;
    this.sim = sim;
    this.time = 0;
    this.root = new THREE.Group();
    this.root.name = 'session';
    renderer.scene.add(this.root);
    this.carViews = new Map(sim.cars.map((car) => [car.id, new CarView(car, this.root, carFor(car.id))]));
    this.ballView = new BallView(sim.ball.radius, this.root, sim.dims);
    this.padsView = new BoostPadView(sim.boostPads.pads, this.root);
    this.effects = new Effects(this.root);
    this.ballRenderPos = new THREE.Vector3(0, sim.ball.radius, 0);
    this.ballRenderQuat = new THREE.Quaternion();
    const ev = sim.events;
    this._unsubs = [
      ev.on('goal', (e) => this.effects.explosion(e.position, TEAM_COLORS[e.team])),
      ev.on('ballHit', (e) => e.relativeSpeed > 4 && this.effects.sparks(e.position, e.relativeSpeed)),
      ev.on('demolish', (e) => this.effects.demolition(e.position, e.velocity, TEAM_COLORS[e.team], carInfo(this.carViews.get(e.carId)?.carId).paint)),
      ev.on('respawn', (e) => this.effects.respawn(e.position, TEAM_COLORS[e.team])),
      ev.on('jump', (e) => this._puff(e.carId, 0.8)),
      ev.on('doubleJump', (e) => this._puff(e.carId, 1.2)),
      ev.on('dodge', (e) => this._puff(e.carId, 1.2)),
      ev.on('flipReset', (e) => this._puff(e.carId, 1.8)),
      ev.on('boostPickup', (e) => this.effects.pickup(sim.boostPads.pads[e.padIndex], e.big)),
    ];
  }

  _puff(carId, strength) {
    const car = this.sim.carById.get(carId);
    if (car) this.effects.puff(car, strength);
  }

  update(alpha, dt) {
    this.time += dt;
    const sim = this.sim;
    const moving = sim.tick !== this.lastTick;
    this.lastTick = sim.tick;
    sim.ball.getRenderTransform(alpha, this.ballRenderPos, this.ballRenderQuat);
    this.ballView.update(this.ballRenderPos, this.ballRenderQuat, sim.ball.enabled);
    for (const view of this.carViews.values()) {
      view.update(alpha, dt);
      this.effects.car(dt, view, TEAM_COLORS[view.car.team], this.renderer.camera, moving);
    }
    this.effects.ballStreak(dt, this.ballRenderPos, sim.ball.velocity.length(), sim.ball.enabled && moving, this.renderer.camera);
    this.padsView.update(this.time);
    const fov = THREE.MathUtils.degToRad(this.renderer.camera.fov);
    this.effects.update(dt, this.renderer.pixelHeight / (2 * Math.tan(fov / 2)));
  }

  dispose() {
    this._unsubs.forEach((u) => u());
    this.renderer.scene.remove(this.root);
    disposeTree(this.root);
  }
}
