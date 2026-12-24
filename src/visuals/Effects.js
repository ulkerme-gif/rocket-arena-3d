import * as THREE from 'three';

const MAX = 1600;
const VERT = `attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying vec3 vColor; varying float vAlpha; uniform float uScale;
void main() {
  vColor = aColor; vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `varying vec3 vColor; varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = 1.0 - d * 2.0;
  gl_FragColor = vec4(vColor, a * a * vAlpha);
}`;

const RIBBON_POINTS = 22;
const RIBBON_LIFE = 0.42; // s
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();

/** A camera-facing streak behind a fast object; fades out from its tail. */
class Ribbon {
  constructor(parent, color, width, strength) {
    this.width = width;
    this.points = []; // newest first: { x, y, z, age }
    const n = RIBBON_POINTS;
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 3);
    this.color = new THREE.Color(color).multiplyScalar(strength);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    parent.add(this.mesh);
  }

  /** position = null stops feeding; the streak then fades out. */
  update(dt, position, camera) {
    const pts = this.points;
    for (const p of pts) p.age += dt;
    while (pts.length && pts.at(-1).age > RIBBON_LIFE) pts.pop();
    if (position) {
      const last = pts[0];
      if (last && (position.x - last.x) ** 2 + (position.y - last.y) ** 2 + (position.z - last.z) ** 2 > 16) pts.length = 0; // respawn
      pts.unshift({ x: position.x, y: position.y, z: position.z, age: 0 });
      if (pts.length > RIBBON_POINTS) pts.length = RIBBON_POINTS;
    }
    this.mesh.visible = pts.length > 1;
    if (!this.mesh.visible) return;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      _a.set(o.x - q.x, o.y - q.y, o.z - q.z);
      _b.set(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z);
      _a.cross(_b);
      const f = Math.max(0, 1 - p.age / RIBBON_LIFE);
      const w = (this.width * (0.35 + 0.65 * f)) / Math.max(1e-4, _a.length());
      _a.multiplyScalar(w * 0.5);
      this.pos.set([p.x + _a.x, p.y + _a.y, p.z + _a.z, p.x - _a.x, p.y - _a.y, p.z - _a.z], i * 6);
      const k = f * f;
      const { r, g, b } = this.color;
      this.col.set([r * k, g * k, b * k, r * k, g * k, b * k], i * 6);
    }
    this.mesh.geometry.setDrawRange(0, (pts.length - 1) * 6);
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

/** Pooled additive particles (boost trail, hits, pickups, goal explosion), streaks + shockwaves. */
export class Effects {
  constructor(parent) {
    this.parent = parent;
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX);
    this.alpha = new Float32Array(MAX);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.maxLife = new Float32Array(MAX);
    this.base = new Float32Array(MAX);
    this.drag = new Float32Array(MAX);
    this.grav = new Float32Array(MAX);
    this.count = 0;
    const g = new THREE.BufferGeometry();
    const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    this.attrs = [attr(this.pos, 3), attr(this.col, 3), attr(this.size, 1), attr(this.alpha, 1)];
    g.setAttribute('position', this.attrs[0]);
    g.setAttribute('aColor', this.attrs[1]);
    g.setAttribute('aSize', this.attrs[2]);
    g.setAttribute('aAlpha', this.attrs[3]);
    g.setDrawRange(0, 0);
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 400 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    parent.add(this.points);
    this.waves = [];
    this._c = new THREE.Color();
    this._white = new THREE.Color(0xffffff);
    this._gold = new THREE.Color(0xffc531);
    this._fire = new THREE.Color(0xff8a24);
    this._dust = new THREE.Color(0xbfc8b0);
    this.ribbons = new Map();
    this.nozzles = new Map(); // car id -> last nozzle position while boosting
    // Hidden stand-ins for objects that appear later (streaks, goal wave): lets Renderer.prepare() compile them.
    this._ribbon('ball', 0xffffff, 0.9, 0.42);
    const wave = new THREE.Mesh(new THREE.SphereGeometry(1, 3, 2), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    wave.visible = false;
    parent.add(wave);
  }

  emit(x, y, z, vx, vy, vz, color, size, life, drag = 1.5, grav = 0) {
    if (this.count >= MAX) return;
    const i = this.count++, i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = color.r; this.col[i3 + 1] = color.g; this.col[i3 + 2] = color.b;
    this.base[i] = size; this.size[i] = size; this.alpha[i] = 1;
    this.life[i] = life; this.maxLife[i] = life; this.drag[i] = drag; this.grav[i] = grav;
  }

  explosion(p, color) {
    for (let i = 0; i < 260; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const speed = 6 + Math.random() * 24;
      const c = this._c.copy(color).lerp(this._white, Math.random() * 0.5).multiplyScalar(1.8);
      this.emit(p.x, p.y, p.z, s * Math.cos(th) * speed, Math.abs(u) * speed * 0.8 + 2, s * Math.sin(th) * speed, c, 0.5 + Math.random() * 0.9, 0.8 + Math.random() * 0.9, 1.4, -5);
    }
    const wave = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    wave.position.set(p.x, p.y, p.z);
    this.parent.add(wave);
    this.waves.push({ mesh: wave, t: 0 });
  }

  sparks(p, strength) {
    const n = Math.min(40, 6 + strength * 1.2);
    for (let i = 0; i < n; i++) {
      const v = 2 + Math.random() * strength * 0.4;
      this.emit(p.x, p.y, p.z, (Math.random() - 0.5) * v, Math.random() * v, (Math.random() - 0.5) * v, this._c.copy(this._gold).lerp(this._white, Math.random()).multiplyScalar(1.6), 0.18 + Math.random() * 0.2, 0.3 + Math.random() * 0.3, 2, -6);
    }
  }

  pickup(pad, big) {
    const n = big ? 36 : 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.emit(pad.x + Math.cos(a) * 0.8, 0.2, pad.z + Math.sin(a) * 0.8, Math.cos(a) * 1.5, 3 + Math.random() * 3, Math.sin(a) * 1.5, this._c.copy(this._gold).multiplyScalar(1.6), big ? 0.35 : 0.22, 0.6, 1.2, -2);
    }
  }

  _ribbon(key, color, width, strength) {
    let r = this.ribbons.get(key);
    if (!r) this.ribbons.set(key, (r = new Ribbon(this.parent, color, width, strength)));
    return r;
  }

  /** Boost exhaust: spread evenly along the path of the nozzle, so it is one flame and not single dots. */
  _exhaust(id, p, forward, velocity, teamColor) {
    const last = this.nozzles.get(id) ?? p;
    const dist = Math.min(4, _a.copy(p).sub(last).length());
    const n = Math.max(1, Math.min(9, Math.round(dist / 0.11)));
    for (let i = 0; i < n; i++) {
      _b.copy(p).lerp(last, i / n);
      const c = this._c.copy(this._fire).lerp(this._gold, Math.random() * 0.7).lerp(teamColor, Math.random() < 0.3 ? 0.7 : 0).multiplyScalar(0.8);
      const j = () => (Math.random() - 0.5) * 0.9;
      this.emit(_b.x + j() * 0.09, _b.y + j() * 0.09, _b.z + j() * 0.09,
        velocity.x * 0.12 - forward.x * 3 + j(), velocity.y * 0.12 - forward.y * 3 + j() + 0.3, velocity.z * 0.12 - forward.z * 3 + j(),
        c, 0.26 + Math.random() * 0.2, 0.28 + Math.random() * 0.34, 3.5, 0);
    }
    this.nozzles.set(id, last === p ? p.clone() : last.copy(p));
  }

  /** Everything that trails behind one car. Call once per frame after its view moved; moving = false (pause, end screen) only lets it fade. */
  car(dt, view, teamColor, camera, moving = true) {
    const car = view.car, s = car.state;
    if (s.isBoosting && moving) this._exhaust(car.id, view.nozzleWorld(_p), car.forward, car.velocity, teamColor);
    else if (!s.isBoosting) this.nozzles.delete(car.id);
    for (const side of [0, 1]) {
      const key = `${car.id}:${side}`;
      const fast = s.isSupersonic && moving;
      if (!fast && !this.ribbons.get(key)?.points.length) continue;
      const wheel = view.wheelViews[2 + side];
      if (!wheel) continue;
      wheel.steer.getWorldPosition(_p);
      this._ribbon(key, teamColor, 0.15, 1.3).update(dt, fast ? _p : null, camera);
    }
  }

  /** Streak behind a hard hit ball. */
  ballStreak(dt, position, speed, visible, camera) {
    const fast = visible && speed > 17;
    if (!fast && !this.ribbons.get('ball')?.points.length) return;
    this._ribbon('ball', 0xffffff, 0.9, 0.42).update(dt, fast ? position : null, camera);
  }

  /** Small puff under the car for jumps, double jumps and flips. */
  puff(car, strength = 1) {
    const p = car.position, up = car.up, w = car.cfg?.hitbox ?? { halfWidth: 0.4, halfLength: 0.9 };
    for (let i = 0; i < 12; i++) {
      const x = (i % 2 ? 1 : -1) * w.halfWidth, z = (i % 4 < 2 ? 1 : -1) * w.halfLength * 0.6;
      _a.set(x, -0.25, z).applyQuaternion(car.quaternion).add(p);
      const v = 1 + Math.random() * 2;
      this.emit(_a.x, Math.max(0.05, _a.y), _a.z, -up.x * v + (Math.random() - 0.5) * 2 + car.velocity.x * 0.3, -up.y * v * 0.3 + Math.random() * 0.8, -up.z * v + (Math.random() - 0.5) * 2 + car.velocity.z * 0.3,
        this._c.copy(this._dust).multiplyScalar(0.5 * strength), 0.3 + Math.random() * 0.25, 0.25 + Math.random() * 0.2, 3, 0);
    }
  }

  update(dt, scale) {
    this.material.uniforms.uScale.value = scale;
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this._move(--this.count, i);
        continue;
      }
      const i3 = i * 3;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k + this.grav[i] * dt;
      this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      this.alpha[i] = f;
      this.size[i] = this.base[i] * (0.5 + 0.5 * f);
      i++;
    }
    this.geometry.setDrawRange(0, this.count);
    for (const a of this.attrs) a.needsUpdate = true;
    for (let w = this.waves.length - 1; w >= 0; w--) {
      const wave = this.waves[w];
      wave.t += dt;
      wave.mesh.scale.setScalar(1 + wave.t * 40);
      wave.mesh.material.opacity = Math.max(0, 0.55 * (1 - wave.t / 0.6));
      if (wave.t > 0.6) {
        this.parent.remove(wave.mesh);
        wave.mesh.geometry.dispose();
        wave.mesh.material.dispose();
        this.waves.splice(w, 1);
      }
    }
  }

  _move(from, to) {
    if (from === to) return;
    const f3 = from * 3, t3 = to * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[t3 + k] = this.pos[f3 + k];
      this.vel[t3 + k] = this.vel[f3 + k];
      this.col[t3 + k] = this.col[f3 + k];
    }
    this.size[to] = this.size[from]; this.alpha[to] = this.alpha[from]; this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from]; this.base[to] = this.base[from]; this.drag[to] = this.drag[from]; this.grav[to] = this.grav[from];
  }
}
