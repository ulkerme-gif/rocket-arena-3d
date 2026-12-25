/**
 * Compact binary packets for the fast (unordered, never re-sent) data channel.
 *
 * Snapshot (host -> guests): ~60 bytes + 40 per car, so even 3v3 fits into one network packet.
 * Every tablet knows the seat order (seatList), so cars travel without ids.
 * Inputs (guest -> host): the controls of the last INPUT_TICKS physics ticks. Each packet repeats
 * what the previous ones said, so losing a few packets in a row loses no input.
 */
export const KIND = Object.freeze({ SNAPSHOT: 1, INPUTS: 2 });
export const INPUT_TICKS = 14;
export const LEAD_UNKNOWN = -128;

const PHASES = ['idle', 'countdown', 'playing', 'goal', 'ended'];
const POS = 500, VEL = 1000, BALL_VEL = 500, ANG = 5000, QUAT = 32767; // units per metre, m/s, rad/s, 1
const HEADER = 25, BALL = 18, CAR = 40;

const i16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));
const i8 = (v) => Math.max(-128, Math.min(127, Math.round(v)));
const u8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const u16 = (v) => Math.max(0, Math.min(65535, Math.round(v)));

class Writer {
  constructor(size) { this.view = new DataView(new ArrayBuffer(size)); this.at = 0; }
  u8(v) { this.view.setUint8(this.at, u8(v)); this.at += 1; }
  i8(v) { this.view.setInt8(this.at, i8(v)); this.at += 1; }
  u16(v) { this.view.setUint16(this.at, u16(v), true); this.at += 2; }
  i16(v) { this.view.setInt16(this.at, i16(v), true); this.at += 2; }
  u32(v) { this.view.setUint32(this.at, v >>> 0, true); this.at += 4; }
  vec(v, k) { this.i16(v.x * k); this.i16(v.y * k); this.i16(v.z * k); }
}
class Reader {
  constructor(buffer) { this.view = new DataView(buffer); this.at = 0; }
  u8() { return this.view.getUint8(this.at++); }
  i8() { return this.view.getInt8(this.at++); }
  u16() { const v = this.view.getUint16(this.at, true); this.at += 2; return v; }
  i16() { const v = this.view.getInt16(this.at, true); this.at += 2; return v; }
  u32() { const v = this.view.getUint32(this.at, true); this.at += 4; return v; }
  vec(k) { return { x: this.i16() / k, y: this.i16() / k, z: this.i16() / k }; }
}
const bits = (...flags) => flags.reduce((n, f, i) => n | (f ? 1 << i : 0), 0);

/** leadOf(carId) -> how many ticks ahead of the simulation this player's newest input is (or LEAD_UNKNOWN). */
export function encodeSnapshot(sim, { matchId = 0, sequence = 0, leadOf = () => LEAD_UNKNOWN } = {}) {
  const w = new Writer(HEADER + BALL + CAR * sim.cars.length);
  const r = sim.rules, ball = sim.ball;
  w.u8(KIND.SNAPSHOT);
  w.u8(matchId & 255);
  w.u8(sequence & 255);
  w.u32(sim.tick);
  w.u8(PHASES.indexOf(r.phase));
  w.u8(bits(r.overtime, ball.enabled, r.regulationOver));
  w.u16((r.countdown ?? 0) * 8000);
  w.u8(r.score.blue);
  w.u8(r.score.orange);
  w.u16(r.timeRemaining * 100);
  w.u16(r.overtimeElapsed * 10);
  let pads = 0n;
  sim.boostPads.pads.forEach((p, i) => { if (p.active) pads |= 1n << BigInt(i); });
  for (let i = 0; i < 5; i++) w.u8(Number((pads >> BigInt(8 * i)) & 255n));
  w.u8(sim.cars.length);
  w.u8(0); // reserved
  w.vec(ball.position, POS);
  w.vec(ball.velocity, BALL_VEL);
  w.vec(ball.angularVelocity, ANG);
  for (const car of sim.cars) {
    const s = car.state, q = car.quaternion;
    w.vec(car.position, POS);
    w.i16(q.x * QUAT); w.i16(q.y * QUAT); w.i16(q.z * QUAT); w.i16(q.w * QUAT);
    w.vec(car.velocity, VEL);
    w.vec(car.angularVelocity, ANG);
    w.u16(car.boost * 100);
    w.u8(bits(s.onGround, s.isBoosting, s.isSupersonic, s.prevJump, s.isJumping, s.hasJumped, s.hasDoubleJumped, s.hasFlipped));
    w.u8(bits(s.isFlipping, s.autoFlip, car.controls.handbrake, car.demolished));
    w.u8(s.jumpTime * 250);
    w.u8(s.airTimeSinceJump * 100);
    w.u8(s.flipTime * 100);
    w.u8(s.timeSinceJump * 100);
    w.i8(s.flipFwd * 127);
    w.i8(s.flipSide * 127);
    w.u8(s.handbrake * 255);
    w.i8(car.controls.steer * 127);
    w.i8(car.controls.throttle * 127);
    w.i8(leadOf(car.id));
  }
  return w.view.buffer;
}

/** seats: seatList(teamSize). Returns null for anything that is not a valid snapshot of this room. */
export function decodeSnapshot(buffer, seats, ballRadius) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength !== HEADER + BALL + CAR * seats.length) return null;
  const r = new Reader(buffer);
  if (r.u8() !== KIND.SNAPSHOT) return null;
  const s = { matchId: r.u8(), sequence: r.u8(), tick: r.u32(), phase: PHASES[r.u8()] ?? 'idle' };
  const f = r.u8();
  s.isOvertime = !!(f & 1);
  const ballEnabled = !!(f & 2);
  s.countdown = r.u16() / 8000;
  s.score = { blue: r.u8(), orange: r.u8() };
  s.timeRemaining = r.u16() / 100;
  s.overtimeElapsed = r.u16() / 10;
  s.pads = '';
  for (let i = 0; i < 5; i++) { const b = r.u8(); for (let k = 0; k < 8; k++) s.pads += b & (1 << k) ? '1' : '0'; }
  if (r.u8() !== seats.length) return null;
  r.u8();
  s.ball = { position: r.vec(POS), velocity: r.vec(BALL_VEL), angularVelocity: r.vec(ANG), radius: ballRadius, enabled: ballEnabled };
  s.cars = seats.map(({ id, team }) => {
    const c = { id, team, position: r.vec(POS) };
    const q = { x: r.i16(), y: r.i16(), z: r.i16(), w: r.i16() };
    const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    c.quaternion = { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
    c.velocity = r.vec(VEL);
    c.angularVelocity = r.vec(ANG);
    c.boost = r.u16() / 100;
    const a = r.u8(), b = r.u8();
    c.onGround = !!(a & 1); c.isBoosting = !!(a & 2); c.isSupersonic = !!(a & 4);
    c.jump = {
      prevJump: !!(a & 8), isJumping: !!(a & 16), hasJumped: !!(a & 32), hasDoubleJumped: !!(a & 64), hasFlipped: !!(a & 128),
      isFlipping: !!(b & 1),
      jumpTime: r.u8() / 250, airTimeSinceJump: r.u8() / 100, flipTime: r.u8() / 100, timeSinceJump: r.u8() / 100,
      flipFwd: r.i8() / 127, flipSide: r.i8() / 127, handbrake: r.u8() / 255,
    };
    c.autoFlip = !!(b & 2);
    c.demolished = !!(b & 8);
    c.steer = r.i8() / 127;
    c.throttle = r.i8() / 127;
    c.lead = r.i8();
    return c;
  });
  return s;
}

/** entries: newest first, one per consecutive tick: [{ throttle, steer, pitch, yaw, roll, jump, boost, handbrake }] */
export function encodeInputs({ matchId, tick, entries }) {
  const n = Math.min(INPUT_TICKS, entries.length);
  const w = new Writer(7 + 6 * n);
  w.u8(KIND.INPUTS);
  w.u8(matchId & 255);
  w.u32(tick);
  w.u8(n);
  for (let i = 0; i < n; i++) {
    const c = entries[i];
    for (const k of ['throttle', 'steer', 'pitch', 'yaw', 'roll']) w.i8(c[k] * 127);
    w.u8(bits(c.jump, c.boost, c.handbrake));
  }
  return w.view.buffer;
}

export function decodeInputs(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 7) return null;
  const r = new Reader(buffer);
  if (r.u8() !== KIND.INPUTS) return null;
  const out = { matchId: r.u8(), tick: r.u32(), entries: [] };
  const n = r.u8();
  if (n > INPUT_TICKS || buffer.byteLength !== 7 + 6 * n) return null;
  for (let i = 0; i < n; i++) {
    const axis = () => Math.max(-1, r.i8() / 127);
    const c = { throttle: axis(), steer: axis(), pitch: axis(), yaw: axis(), roll: axis() };
    const b = r.u8();
    c.jump = !!(b & 1); c.boost = !!(b & 2); c.handbrake = !!(b & 4);
    out.entries.push(c);
  }
  return out;
}

/** What the controls become after a trip through a packet; the guest predicts with exactly these. */
export function quantizeControls(c) {
  const axis = (v) => Math.max(-1, i8((Number.isFinite(v) ? v : 0) * 127) / 127);
  return { throttle: axis(c.throttle), steer: axis(c.steer), pitch: axis(c.pitch), yaw: axis(c.yaw), roll: axis(c.roll), jump: !!c.jump, boost: !!c.boost, handbrake: !!c.handbrake };
}

/** 0..127 = b is newer than a, on counters that wrap at 256. */
export const newer = (b, a) => ((b - a) & 255) > 0 && ((b - a) & 255) < 128;

/** For links without the fast channel the same packets travel as text on the reliable one. */
export function toBase64(buffer) {
  let s = '';
  for (const b of new Uint8Array(buffer)) s += String.fromCharCode(b);
  return btoa(s);
}
export function fromBase64(text) {
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out.buffer;
  } catch { return null; }
}
