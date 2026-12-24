import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoardTexture, createFieldTexture, createGrassDetail, createHexTexture, createNetTexture, createPanelTexture } from './textures.js';

export const TEAM_COLORS = { blue: new THREE.Color(0x2b8cff), orange: new THREE.Color(0xff7a1a) };

function toGeometry(arr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(arr.normals, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(arr.uvs, 2));
  g.setIndex(new THREE.BufferAttribute(arr.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/** Orange half (-z) to blue half (+z), with a soft change around the halfway line. */
const teamAt = (z, out) => out.copy(TEAM_COLORS.orange).lerp(TEAM_COLORS.blue, THREE.MathUtils.smoothstep(z, -10, 10));
/** A colour brighter than white paint: only these glow (see graphics.bloomThreshold). */
const light = (color, k) => new THREE.Color(color).multiplyScalar(k);

/** Small repeatable random numbers, so the crowd looks the same on every tablet. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Points on a rounded rectangle, counter-clockwise, with outward normals and running length. */
function roundedRing(halfX, halfZ, radius, step = 4) {
  const pts = [];
  const cx = halfX - radius, cz = halfZ - radius;
  const corners = [[cx, cz, 0], [-cx, cz, Math.PI / 2], [-cx, -cz, Math.PI], [cx, -cz, 1.5 * Math.PI]];
  const arc = Math.max(4, Math.round((Math.PI / 2) * radius / step));
  corners.forEach(([x, z, a0], i) => {
    for (let k = 0; k <= arc; k++) {
      const a = a0 + (k / arc) * (Math.PI / 2);
      pts.push({ x: x + radius * Math.cos(a), z: z + radius * Math.sin(a), nx: Math.cos(a), nz: Math.sin(a) });
    }
    const [nx, nz, a1] = corners[(i + 1) % 4];
    const from = pts.at(-1), to = { x: nx + radius * Math.cos(a1), z: nz + radius * Math.sin(a1) };
    const n = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / step));
    for (let k = 1; k < n; k++) pts.push({ x: from.x + ((to.x - from.x) * k) / n, z: from.z + ((to.z - from.z) * k) / n, nx: from.nx, nz: from.nz });
  });
  let s = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; p.s = s; s += Math.hypot(q.x - p.x, q.z - p.z); });
  return { pts, length: s };
}

/** Sweeps a profile [[outward, y], ...] around a ring. Flat shaded steps; faces the field. */
function sweep(ring, profile, colorAt = null) {
  const pos = [], uv = [], col = [], idx = [];
  const c = new THREE.Color();
  const n = ring.pts.length;
  for (let r = 0; r < profile.length - 1; r++) {
    const [d0, y0] = profile[r], [d1, y1] = profile[r + 1];
    const base = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const p = ring.pts[i % n], s = i === n ? ring.length : p.s;
      pos.push(p.x + p.nx * d0, y0, p.z + p.nz * d0, p.x + p.nx * d1, y1, p.z + p.nz * d1);
      uv.push(s, 0, s, 1);
      if (colorAt) { colorAt(p, r, c); col.push(c.r, c.g, c.b, c.r, c.g, c.b); }
    }
    for (let i = 0; i < n; i++) {
      const a = base + i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colorAt) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Static arena visuals built from the SAME ArenaGeometry data as the physics
 * colliders (floor outline, wall band, goals), plus stadium decoration.
 */
export class ArenaView {
  /** fast: cheaper shading and fewer spectators for tablets (see config/graphics.js). */
  constructor(scene, geometry, webglRenderer, { fast = false } = {}) {
    this.fast = fast;
    this.group = new THREE.Group();
    this.group.name = 'arena';
    scene.add(this.group);
    const aniso = webglRenderer ? Math.min(fast ? 4 : 8, webglRenderer.capabilities.getMaxAnisotropy()) : 4;
    this.textures = {
      field: createFieldTexture(geometry, aniso),
      grass: createGrassDetail(aniso),
      glass: createHexTexture({ alpha: 0.42 }),
      ceiling: createHexTexture({ alpha: 0.26, fill: 0 }),
      panel: createPanelTexture(aniso),
      net: createNetTexture(),
      board: createBoardTexture(),
    };
    this._buildFloor(geometry);
    this._buildShell(geometry);
    this._buildGoals(geometry);
    this._buildTrim(geometry);
    this._buildStadium(geometry.dims);
  }

  _buildFloor(geometry) {
    const d = geometry.dims;
    const shape = new THREE.Shape(geometry.floorOutline.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, uv = g.attributes.uv;
    const bT = d.b + d.gd;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + d.a) / (2 * d.a), (pos.getZ(i) + bT) / (2 * bT));
    uv.needsUpdate = true;
    const material = this.fast
      ? new THREE.MeshLambertMaterial({ map: this.textures.field, color: 0xf4fff0 })
      : new THREE.MeshStandardMaterial({ map: this.textures.field, roughness: 0.96, metalness: 0, envMapIntensity: 0.6 });
    // Two scales of grass over the painted field: sharp near the car, no visible tiling far away.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uGrass = { value: this.textures.grass };
      shader.uniforms.uGrassScale = { value: new THREE.Vector2(d.a, bT) };
      shader.fragmentShader = `uniform sampler2D uGrass; uniform vec2 uGrassScale;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `#include <map_fragment>
  vec2 grassUv = vMapUv * uGrassScale;
  float grass = ${this.fast ? 'texture2D(uGrass, grassUv * 0.7).r * 0.5' : 'texture2D(uGrass, grassUv * 0.9).r * texture2D(uGrass, grassUv.yx * 0.13).r'};
  diffuseColor.rgb *= 0.62 + 1.55 * grass;`);
    };
    const floor = new THREE.Mesh(g, material);
    floor.receiveShadow = true;
    this.group.add(floor);
  }

  _buildShell(geometry) {
    const d = geometry.dims;
    const t = this.textures;
    const rampMat = this.fast
      ? new THREE.MeshLambertMaterial({ map: t.panel, vertexColors: true })
      : new THREE.MeshStandardMaterial({ map: t.panel, vertexColors: true, roughness: 0.62, metalness: 0.08, envMapIntensity: 0.7 });
    const rampGeo = toGeometry(geometry.visual.ramp);
    const p = rampGeo.attributes.position, colors = new Float32Array(p.count * 3);
    const team = new THREE.Color(), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      // Light panels, more team colour higher up the ramp.
      teamAt(p.getZ(i), team);
      c.set(0xffffff).lerp(team, 0.12 + 0.5 * THREE.MathUtils.smoothstep(p.getY(i), d.Rf * 0.35, d.Rf));
      c.toArray(colors, i * 3);
    }
    rampGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const ramp = new THREE.Mesh(rampGeo, rampMat);
    ramp.receiveShadow = true;

    const glass = (map, opacity) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, fog: false });
    const wall = new THREE.Mesh(toGeometry(geometry.visual.wall), glass(t.glass, 0.5));
    wall.renderOrder = 2;
    const roofMat = glass(t.ceiling, 0.45);
    const ceilingRamp = new THREE.Mesh(toGeometry(geometry.visual.ceilingRamp), roofMat);
    ceilingRamp.renderOrder = 2;
    const cg = new THREE.ShapeGeometry(new THREE.Shape(geometry.ceilingOutline.map(([x, z]) => new THREE.Vector2(x, z))));
    cg.rotateX(Math.PI / 2);
    cg.translate(0, d.H, 0);
    const cp = cg.attributes.position, cu = cg.attributes.uv;
    for (let i = 0; i < cp.count; i++) cu.setXY(i, cp.getX(i) / 4, cp.getZ(i) / 4);
    const ceiling = new THREE.Mesh(cg, roofMat);
    ceiling.renderOrder = 2;
    this.group.add(ramp, wall, ceilingRamp, ceiling);
  }

  _buildGoals(geometry) {
    const d = geometry.dims;
    for (const goal of geometry.goals) {
      const color = TEAM_COLORS[goal.team];
      const netMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0xffffff).lerp(color, 0.45), map: this.textures.net,
        transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide,
      });
      const net = new THREE.Mesh(toGeometry(geometry.visual[goal.team === 'blue' ? 'goalBlue' : 'goalOrange']), netMat);
      net.renderOrder = 1;
      // Frame: a thick team-coloured tube with a bright line on the field side.
      const r = 0.2, z = goal.lineZ;
      const tubes = [], lines = [];
      const bar = (geo, x, y, len, horizontal, radius, dz) => {
        const g = new THREE.CylinderGeometry(radius, radius, len, 12);
        if (horizontal) g.rotateZ(Math.PI / 2);
        geo.push(g.translate(x, y, z + dz));
      };
      const inward = -goal.zSign * (r * 0.75);
      for (const xs of [1, -1]) { bar(tubes, xs * d.hg, d.gh / 2, d.gh, false, r, 0); bar(lines, xs * d.hg, d.gh / 2, d.gh, false, 0.07, inward); }
      bar(tubes, 0, d.gh, d.gw + 2 * r, true, r, 0);
      bar(lines, 0, d.gh, d.gw, true, 0.07, inward);
      this.group.add(
        net,
        new THREE.Mesh(mergeGeometries(tubes), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.2 })),
        new THREE.Mesh(mergeGeometries(lines), new THREE.MeshBasicMaterial({ color: light(color, 2.6) })),
      );
    }
  }

  /** Team-coloured light strip where the ramps meet the glass. */
  _buildTrim(geometry) {
    const d = geometry.dims;
    const st = geometry.stations;
    const pos = [], col = [], idx = [];
    const c = new THREE.Color();
    const push = (s, y) => {
      pos.push(s.x - s.nx * 0.03, y, s.z - s.nz * 0.03);
      teamAt(s.z, c).multiplyScalar(2.1);
      col.push(c.r, c.g, c.b);
    };
    for (let k = 0; k < st.length; k++) {
      const s0 = st[k], s1 = st[(k + 1) % st.length];
      if (s0.mouthAfter) continue;
      const base = pos.length / 3;
      push(s0, d.Rf); push(s1, d.Rf); push(s1, d.Rf + 0.16); push(s0, d.Rf + 0.16);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  /** One closed bowl of stands around the glass: boards, two tiers of seats, crowd and a canopy. */
  _buildStadium(d) {
    const g = new THREE.Group();
    const ground = new THREE.Mesh(new THREE.CircleGeometry(520, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5f7f56 }));
    ground.position.y = -0.4; // well below the field: no flicker between the two at a distance
    g.add(ground);

    const ring = roundedRing(d.a + 5, d.b + d.gd + 3.5, 26);
    const rows = 13, depth = 1.55, rise = 0.92, gap = 3.2; // gap: walkway between the tiers
    const profile = [[0, -0.4], [0, 6.2]];
    const seats = [];
    let out = 0.6, y = 6.2;
    profile.push([out, y]);
    for (let k = 0; k < rows; k++) {
      if (k === 6) { out += 0.9; profile.push([out, y]); y += gap; profile.push([out, y]); }
      seats.push([out + depth / 2, y]);
      out += depth; profile.push([out, y]);
      y += rise; profile.push([out, y]);
    }
    profile.push([out, y + 1.2]);
    const concrete = new THREE.Color(0x9fb0c2), dark = new THREE.Color(0x51647a), team = new THREE.Color();
    const stands = new THREE.Mesh(sweep(ring, profile, (p, r, c) => {
      c.copy(r % 2 ? concrete : dark).lerp(teamAt(p.z, team), 0.2);
    }), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    g.add(stands);

    // Boards along the front edge, in the colour of the half they stand on.
    const boards = sweep(ring, [[-0.05, 5.3], [-0.05, 7]], (p, _r, c) => teamAt(p.z, c).lerp(new THREE.Color(0xffffff), 0.3).multiplyScalar(1.1));
    const uv = boards.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 27.2);
    const boardMat = new THREE.MeshBasicMaterial({ map: this.textures.board, vertexColors: true, side: THREE.DoubleSide });
    g.add(new THREE.Mesh(boards, boardMat));
    const upperLine = sweep(ring, [[0.6 + 6 * depth + 0.88, 6.2 + 6 * rise + gap - 0.5], [0.6 + 6 * depth + 0.88, 6.2 + 6 * rise + gap - 0.15]],
      (p, _r, c) => teamAt(p.z, c).multiplyScalar(1.7));
    g.add(new THREE.Mesh(upperLine, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

    // Canopy over the upper tier with a light edge.
    const canopy = [[out + 1.5, y + 3.2], [out - 3, y + 6.2], [out - 11, y + 7.4]];
    g.add(new THREE.Mesh(sweep(ring, canopy, (p, r, c) => c.set(r ? 0xdfe7ef : 0x9fb0c1).lerp(teamAt(p.z, team), 0.14)),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    g.add(new THREE.Mesh(sweep(ring, [[out - 11.05, y + 7.1], [out - 11.05, y + 7.7]], (p, _r, c) => teamAt(p.z, c).multiplyScalar(1.8)),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));

    this._buildCrowd(g, ring, seats);
    this.group.add(g);
  }

  _buildCrowd(parent, ring, seats) {
    const rnd = seeded(41);
    const palette = {
      blue: [0x2b8cff, 0x5aa8ff, 0xe9f0f8, 0x1b4f99, 0x2b8cff],
      orange: [0xff7a1a, 0xffa25a, 0xf6efe2, 0xb8500f, 0xff7a1a],
      neutral: [0xd7dde6, 0xf0c94c, 0x5dbb63, 0xd9534f, 0x8e9aa8],
    };
    const people = [];
    for (const [offset, y] of seats) {
      for (let s = 0; s < ring.length; s += this.fast ? 1.45 : 1.0) {
        if (rnd() < 0.1) continue;
        const at = s + (rnd() - 0.5) * 0.4;
        let i = ring.pts.findIndex((p) => p.s > at);
        i = i < 0 ? ring.pts.length - 1 : Math.max(0, i - 1);
        const p = ring.pts[i], q = ring.pts[(i + 1) % ring.pts.length];
        const t = Math.max(0, Math.min(1, (at - p.s) / Math.max(1e-3, Math.hypot(q.x - p.x, q.z - p.z))));
        const x = p.x + (q.x - p.x) * t + p.nx * offset, z = p.z + (q.z - p.z) * t + p.nz * offset;
        const list = palette[rnd() < 0.22 ? 'neutral' : z > 0 ? 'blue' : 'orange'];
        people.push([x, y + 0.5, z, list[Math.floor(rnd() * list.length)], 0.85 + rnd() * 0.3]);
      }
    }
    const crowd = new THREE.InstancedMesh((this.fast ? new THREE.SphereGeometry(0.52, 4, 3) : new THREE.SphereGeometry(0.46, 5, 4)).scale(1, 1.3, 1), new THREE.MeshLambertMaterial(), people.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    people.forEach(([x, y, z, c, k], i) => {
      crowd.setMatrixAt(i, m.makeScale(k, k, k).setPosition(x, y, z));
      crowd.setColorAt(i, col.setHex(c));
    });
    crowd.instanceMatrix.needsUpdate = true;
    crowd.instanceColor.needsUpdate = true;
    crowd.frustumCulled = false;
    parent.add(crowd);
  }
}
