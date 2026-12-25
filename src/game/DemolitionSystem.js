import { Quaternion, Vector3 } from 'three';

const REMEMBER = 3; // ticks: a fast crash can be solved a tick or two before the boxes are measured as touching
const _dir = new Vector3();
const _p = new Vector3();
const _q = new Quaternion();

/**
 * Demolitions: a supersonic car that runs its nose into an opponent blows that car up.
 * The attacker drives on through the explosion with the speed it had; head-on, both explode.
 * Team mates and slower crashes only push each other (normal physics contact).
 *
 * Works on anything with { id, team, body, collider, cfg?.hitbox | car.hitbox, demolished }, so the guest's
 * local world (src/online/GuestWorld.js) uses the same rule against its copies of the other cars.
 */
export class DemolitionSystem {
  constructor(physicsConfig, physicsWorld) {
    this.cfg = physicsConfig.demolition;
    this.supersonicSpeed = physicsConfig.car.supersonicSpeed;
    this.world = physicsWorld.world;
    this.past = new Map(); // car id -> [{ v, w, fast }], newest first; entries are never changed
  }

  /** Remember how fast everybody is right before world.step(), which already slows down crashing cars. */
  capturePreStep(cars) {
    for (const car of cars) {
      if (car.demolished) { this.past.delete(car.id); continue; }
      const v = car.body.linvel(), w = car.body.angvel();
      const entry = { v: { x: v.x, y: v.y, z: v.z }, w: { x: w.x, y: w.y, z: w.z }, fast: !!car.state?.isSupersonic || Math.hypot(v.x, v.y, v.z) >= this.supersonicSpeed };
      this.past.set(car.id, [entry, ...(this.past.get(car.id) ?? [])].slice(0, REMEMBER));
    }
  }

  /**
   * Call after world.step(). attackers / victims: lists of cars (the same list for the full simulation).
   * Returns [{ attacker, victim, before }]; `before` is the attacker's motion before the crash.
   */
  detect(attackers, victims) {
    const hits = [];
    for (const attacker of attackers) {
      if (attacker.demolished) continue;
      const before = this.past.get(attacker.id)?.find((e) => e.fast);
      if (!before) continue;
      for (const victim of victims) {
        if (victim === attacker || victim.demolished || victim.team === attacker.team) continue;
        if (this._rams(attacker, victim, before)) hits.push({ attacker, victim, before });
      }
    }
    return hits;
  }

  _rams(attacker, victim, before) {
    const a = attacker.body.translation(), b = victim.body.translation();
    _dir.set(b.x - a.x, b.y - a.y, b.z - a.z);
    const reach = this._half(attacker).halfLength + this._half(victim).halfLength + 1.5;
    if (_dir.lengthSq() > reach * reach) return false; // cheap way out for nearly every pair
    _dir.normalize();
    const { v } = before;
    const towards = v.x * _dir.x + v.y * _dir.y + v.z * _dir.z;
    if (towards <= 0) return false;
    const u = this.past.get(victim.id)?.at(-1)?.v ?? victim.body.linvel();
    const away = (u.x * v.x + u.y * v.y + u.z * v.z) / Math.hypot(v.x, v.y, v.z);
    if (towards <= away) return false; // the other car is getting away: only a tap
    return this._noseContact(attacker, victim);
  }

  /** Do the two boxes really touch, with a point of contact at the attacker's front end? */
  _noseContact(attacker, victim) {
    const front = -this._half(attacker).halfLength * this.cfg.frontPart; // the nose points to -z
    const t = attacker.body.translation(), r = attacker.body.rotation();
    _q.set(r.x, r.y, r.z, r.w).invert();
    let found = false;
    this.world.contactPair(attacker.collider, victim.collider, (m, flipped) => {
      for (let i = 0; !found && i < m.numContacts(); i++) {
        if (m.contactDist(i) > 0.02) continue;
        const p = flipped ? m.localContactPoint2(i) : m.localContactPoint1(i); // in the attacker's frame
        if (p && p.z <= front) found = true;
      }
    });
    if (found) return true;
    // Sideways or tilted contacts report the edge of the other box: look where that car's middle is.
    const b = victim.body.translation();
    if (!this._touching(attacker, victim)) return false;
    _p.set(b.x - t.x, b.y - t.y, b.z - t.z).applyQuaternion(_q);
    return _p.z <= front && Math.abs(_p.x) <= this._half(attacker).halfWidth;
  }

  _touching(a, b) {
    let found = false;
    this.world.contactPair(a.collider, b.collider, (m) => { for (let i = 0; !found && i < m.numContacts(); i++) if (m.contactDist(i) <= 0.02) found = true; });
    return found;
  }

  _half(car) { return (car.cfg ?? car.car).hitbox; }

  /** The attacker keeps the speed it had: the wreck does not stop it. */
  static driveThrough({ attacker, before }) {
    attacker.body.setLinvel(before.v, true);
    attacker.body.setAngvel(before.w, true);
  }

  forget(carId) { this.past.delete(carId); }
  save() { return [...this.past].map(([id, list]) => [id, list]); }
  load(saved) { this.past = new Map(saved); }
  reset() { this.past.clear(); }
}
