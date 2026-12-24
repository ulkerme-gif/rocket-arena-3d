import { GROUPS } from './collisionGroups.js';

/**
 * Thin wrapper around a Rapier world.
 * Owns the world, the fixed timestep and reusable scene-query helpers.
 * RAPIER must already be initialized (await RAPIER.init()).
 */
export class PhysicsWorld {
  /**
   * @param {typeof import('@dimforge/rapier3d-compat')} RAPIER
   * @param {object} physicsConfig CONFIG.physics
   */
  constructor(RAPIER, physicsConfig) {
    if (!RAPIER || !RAPIER.World) throw new Error('PhysicsWorld: RAPIER is not initialized');
    this.RAPIER = RAPIER;
    this.config = physicsConfig;
    const w = physicsConfig.world;
    this.gravity = w.gravity;
    this.world = new RAPIER.World({ x: 0, y: w.gravity, z: 0 });
    this.world.timestep = 1 / w.tickRate;
    this.world.numSolverIterations = w.solverIterations;
    this.world.maxCcdSubsteps = w.maxCcdSubsteps;
    this.dt = this.world.timestep;
    this._ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this._hit = { distance: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, collider: null };
  }

  step() {
    this.world.step();
  }

  /**
   * Cast a ray against the arena only.
   * Returns a REUSED hit object (copy what you need) or null.
   */
  castArenaRay(origin, dir, maxDist, excludeBody = undefined) {
    const ray = this._ray;
    ray.origin.x = origin.x; ray.origin.y = origin.y; ray.origin.z = origin.z;
    ray.dir.x = dir.x; ray.dir.y = dir.y; ray.dir.z = dir.z;
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, GROUPS.arenaQuery, undefined, excludeBody);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    const out = this._hit;
    out.distance = t;
    out.point.x = origin.x + dir.x * t;
    out.point.y = origin.y + dir.y * t;
    out.point.z = origin.z + dir.z * t;
    out.normal.x = hit.normal.x; out.normal.y = hit.normal.y; out.normal.z = hit.normal.z;
    // Always report the normal facing back towards the ray origin.
    if (out.normal.x * dir.x + out.normal.y * dir.y + out.normal.z * dir.z > 0) {
      out.normal.x = -out.normal.x; out.normal.y = -out.normal.y; out.normal.z = -out.normal.z;
    }
    out.collider = hit.collider;
    return out;
  }

  /** Colliders of the static arena, registered by ArenaPhysics. */
  setArenaColliders(colliders) {
    this.arenaColliders = colliders;
  }

  /** Average normal (pointing into the arena) where `collider` touches the arena, or false. */
  arenaContactNormal(collider, out) {
    out.set(0, 0, 0);
    for (const wall of this.arenaColliders ?? []) {
      this.world.contactPair(wall, collider, (manifold, flipped) => {
        let touching = false;
        for (let i = 0; i < manifold.numContacts(); i++) if (manifold.contactDist(i) <= 0.02) { touching = true; break; }
        if (!touching) return;
        const n = manifold.normal(); // from collider 1 to collider 2
        const k = flipped ? -1 : 1;
        out.x += n.x * k; out.y += n.y * k; out.z += n.z * k;
      });
    }
    const len = out.length();
    if (len < 1e-3) return false;
    out.multiplyScalar(1 / len);
    return true;
  }

  dispose() {
    this.world.free();
  }
}
