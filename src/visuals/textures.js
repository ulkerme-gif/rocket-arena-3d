import * as THREE from 'three';

/** Procedural canvas textures (no external image assets). */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Small repeatable random numbers so every tablet draws the same field and sky. */
function noise(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tileable value noise, size x size, values 0..1. */
function valueNoise(size, cells, seed) {
  const rnd = noise(seed);
  const grid = Float32Array.from({ length: cells * cells }, rnd);
  const out = new Float32Array(size * size);
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells, y0 = Math.floor(fy), ty = smooth(fy - y0);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, x0 = Math.floor(fx), tx = smooth(fx - x0);
      const g = (i, j) => grid[(j % cells) * cells + (i % cells)];
      const top = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * tx;
      const low = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * tx;
      out[y * size + x] = top + (low - top) * ty;
    }
  }
  return out;
}

/** Turf and markings drawn in world coordinates (x across, z along the field). */
export function createFieldTexture(geometry, anisotropy = 8) {
  const d = geometry.dims;
  const bT = d.b + d.gd;
  const W = 2048, H = Math.round((W * bT) / d.a);
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const sx = W / (2 * d.a), sz = H / (2 * bT);
  const X = (x) => (x + d.a) * sx;
  const Z = (z) => (bT - z) * sz;
  const BLUE = '#2f7fe0', ORANGE = '#ee7a20';
  g.fillStyle = '#4b7836';
  g.fillRect(0, 0, W, H);

  // Mowing pattern: broad stripes, slightly crossed.
  const band = (2 * d.b) / 20;
  for (let i = -12; i < 12; i++) {
    if (i & 1) continue;
    g.fillStyle = 'rgba(200,220,130,0.15)';
    g.fillRect(0, Z((i + 1) * band), W, band * sz);
  }
  for (let i = -4; i < 4; i++) {
    if (i & 1) continue;
    g.fillStyle = 'rgba(0,35,10,0.10)';
    g.fillRect(X(i * (d.a / 4)), 0, (d.a / 4) * sx, H);
  }
  // Each half leans towards its team colour near the goal.
  for (const [s, rgb] of [[1, '30,110,220'], [-1, '235,110,25']]) {
    const y0 = Z(s * bT), y1 = Z(s * 14);
    const grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, `rgba(${rgb},0.34)`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  }

  const line = (w, style) => { g.lineWidth = w * sx; g.strokeStyle = style; };
  const WHITE = 'rgba(236,243,236,0.82)';
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  const circle = (r, from = 0, to = Math.PI * 2) => { g.beginPath(); g.ellipse(X(0), Z(0), r * sx, r * sz, 0, from, to); };

  // Centre: a two-colour ring between two white circles.
  for (const [from, color] of [[Math.PI, ORANGE], [0, BLUE]]) {
    // canvas y grows towards -z, so the lower half (0..PI) is the orange side
    circle(8.3, from === 0 ? Math.PI : 0, from === 0 ? Math.PI * 2 : Math.PI);
    line(1.1, color);
    g.globalAlpha = 0.5;
    g.stroke();
    g.globalAlpha = 1;
  }
  line(0.2, WHITE);
  circle(9.2); g.stroke();
  line(0.13, WHITE);
  circle(7.45); g.stroke();
  circle(2.4); g.stroke();
  g.fillStyle = WHITE;
  circle(0.35); g.fill();

  // Halfway line, outer line, and a dashed line down the middle.
  line(0.2, WHITE);
  for (const s of [1, -1]) {
    g.beginPath(); g.moveTo(X(s * 9.2), Z(0)); g.lineTo(X(s * (d.a - d.Rf)), Z(0)); g.stroke();
  }
  g.beginPath();
  geometry.floorOutline.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
  g.closePath();
  line(0.35, WHITE);
  g.stroke();
  line(0.16, 'rgba(236,243,236,0.5)');
  g.setLineDash([2.2 * sz, 2.2 * sz]);
  for (const x of [-20, 20]) {
    for (const s of [1, -1]) { g.beginPath(); g.moveTo(X(x), Z(s * 3)); g.lineTo(X(x), Z(s * (d.b - d.Rf - 3))); g.stroke(); }
  }
  g.setLineDash([]);

  for (const s of [1, -1]) {
    const color = s > 0 ? BLUE : ORANGE;
    const zIn = s * (d.b - d.Rf);
    // Goal floor in the team colour.
    g.fillStyle = color;
    g.globalAlpha = 0.75;
    g.fillRect(X(-d.hg), Math.min(Z(s * bT), Z(s * (d.b - d.Rf))), d.gw * sx, (d.gd + d.Rf) * sz);
    g.globalAlpha = 1;
    // Penalty box with a wide painted border and an arc.
    const box = (halfW, depth) => g.strokeRect(X(-halfW), Math.min(Z(zIn), Z(zIn - s * depth)), 2 * halfW * sx, depth * sz);
    g.globalAlpha = 0.55; line(0.9, color); box(16.4, 12.4); g.globalAlpha = 1;
    line(0.2, WHITE); box(17, 13); box(10.4, 5);
    g.beginPath();
    g.ellipse(X(0), Z(zIn - s * 13), 5 * sx, 5 * sz, 0, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI : Math.PI * 2);
    g.stroke();
    // Arrows towards the goal, so each half is readable at speed.
    g.fillStyle = color;
    g.globalAlpha = 0.4;
    for (const x of [-27, 27]) for (let k = 0; k < 3; k++) {
      const z0 = s * (17 + k * 4.2);
      g.beginPath();
      g.moveTo(X(x - 2.6), Z(z0)); g.lineTo(X(x), Z(z0 + s * 2.4)); g.lineTo(X(x + 2.6), Z(z0));
      g.lineTo(X(x + 2.6), Z(z0 + s * 1.3)); g.lineTo(X(x), Z(z0 + s * 3.7)); g.lineTo(X(x - 2.6), Z(z0 + s * 1.3));
      g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    line(0.4, WHITE);
    g.beginPath(); g.moveTo(X(-d.hg), Z(s * d.b)); g.lineTo(X(d.hg), Z(s * d.b)); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Grass blades / mottling, multiplied over the field so it stays sharp right in front of the car. */
export function createGrassDetail(anisotropy = 8) {
  const size = 256;
  const fine = valueNoise(size, 128, 3), mid = valueNoise(size, 40, 5), wide = valueNoise(size, 6, 9);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = 0.5 * fine[i] + 0.32 * mid[i] + 0.18 * wide[i];
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (v - 0.5) * 1.5)));
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Honeycomb glass for walls and ceiling. One tile = one period; texture.repeat sets its size. */
export function createHexTexture({ alpha = 0.5, cell = 0.9, uvMeters = 4, fill = 0.03 } = {}) {
  const h = 384, w = Math.round(h / Math.sqrt(3)), r = h / 3;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = `rgba(235,246,255,${fill})`;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = `rgba(245,251,255,${alpha})`;
  g.lineWidth = 6;
  const hex = (cx, cy) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      g[i ? 'lineTo' : 'moveTo'](cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
    g.closePath();
    g.stroke();
  };
  for (const [x, y] of [[w / 2, r], [0, r * 2.5], [w, r * 2.5], [0, -r / 2], [w, -r / 2]]) hex(x, y);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(uvMeters / (cell * Math.sqrt(3)), uvMeters / (cell * 3));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Light wall panels for the curved ramps (one tile = 4 x 4 m). */
export function createPanelTexture(anisotropy = 4) {
  const s = 256;
  const c = makeCanvas(s, s);
  const g = c.getContext('2d');
  g.fillStyle = '#b4bfcc';
  g.fillRect(0, 0, s, s);
  const grad = g.createLinearGradient(0, 0, 0, s);
  grad.addColorStop(0, 'rgba(60,78,102,0.28)');
  grad.addColorStop(1, 'rgba(255,255,255,0.12)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  g.fillStyle = 'rgba(70,88,112,0.55)';
  g.fillRect(0, 0, 5, s);
  g.fillStyle = 'rgba(70,88,112,0.30)';
  g.fillRect(0, s / 2 - 1, s, 3);
  g.fillRect(s / 2, 0, 2, s);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/** Sideline boards around the stands. */
export function createBoardTexture() {
  const w = 1024, h = 64;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#1b2430';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.fillRect(0, h - 5, w, 5);
  g.font = "900 46px 'Barlow Condensed','Arial Narrow',Impact,sans-serif";
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText('ROCKET ARENA', w * 0.25, h / 2 + 2);
  g.fillText('3D CAR SOCCER', w * 0.75, h / 2 + 2);
  for (const x of [0, w / 2]) for (let k = 0; k < 3; k++) {
    g.beginPath();
    g.moveTo(x + 8 + k * 16, 14); g.lineTo(x + 22 + k * 16, h / 2); g.lineTo(x + 8 + k * 16, h - 14);
    g.lineTo(x + 15 + k * 16, h - 14); g.lineTo(x + 29 + k * 16, h / 2); g.lineTo(x + 15 + k * 16, 14);
    g.closePath(); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Top of a boost pad: dark plate, bright ring, arrowheads. White parts take the pad's glow colour. */
export function createPadTexture(big) {
  const s = 256, m = s / 2;
  const c = makeCanvas(s, s);
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#fff';
  g.lineWidth = big ? 10 : 14;
  g.beginPath(); g.arc(m, m, m - 16, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#fff';
  const n = big ? 6 : 3, r0 = big ? 56 : 30;
  for (let i = 0; i < n; i++) {
    g.save();
    g.translate(m, m);
    g.rotate((i / n) * Math.PI * 2);
    g.beginPath();
    g.moveTo(0, -r0 - 34); g.lineTo(18, -r0); g.lineTo(0, -r0 - 12); g.lineTo(-18, -r0);
    g.closePath(); g.fill();
    g.restore();
  }
  g.beginPath(); g.arc(m, m, big ? 26 : 16, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Soft round halo (generated without a canvas, so it also works in Node tests). */
export function createHaloTexture() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
    data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r) ** 2)], (y * size + x) * 4);
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createNetTexture() {
  const s = 128;
  const c = makeCanvas(s, s);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(0, s / 2);
  g.lineTo(s / 2, 0);
  g.lineTo(s, s / 2);
  g.lineTo(s / 2, s);
  g.closePath();
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

let ballTexture = null;
/** Classic ball pattern: 12 dark pentagons around icosahedron vertices (cached). */
export function getBallTexture() {
  if (ballTexture) return ballTexture;
  const W = 1024, H = 512;
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const img = g.createImageData(W, H);
  const data = img.data;
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw = [[0, 1, phi], [0, -1, phi], [0, 1, -phi], [0, -1, -phi], [1, phi, 0], [-1, phi, 0], [1, -phi, 0], [-1, -phi, 0], [phi, 0, 1], [-phi, 0, 1], [phi, 0, -1], [-phi, 0, -1]];
  const V = raw.map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  });
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const frames = V.map((v) => {
    let best = null, bd = -2;
    for (const u of V) {
      const dd = dot(u, v);
      if (dd < 0.99 && dd > bd) { bd = dd; best = u; }
    }
    const t0 = [best[0] - v[0] * bd, best[1] - v[1] * bd, best[2] - v[2] * bd];
    const l = Math.hypot(t0[0], t0[1], t0[2]);
    t0[0] /= l; t0[1] /= l; t0[2] /= l;
    const t1 = [v[1] * t0[2] - v[2] * t0[1], v[2] * t0[0] - v[0] * t0[2], v[0] * t0[1] - v[1] * t0[0]];
    return { v, t0, t1 };
  });
  const Rin = 0.2956, seam = 0.014, seg = (2 * Math.PI) / 5;
  for (let py = 0; py < H; py++) {
    const th = (Math.PI * (py + 0.5)) / H, st = Math.sin(th), ct = Math.cos(th);
    for (let px = 0; px < W; px++) {
      const ph = (2 * Math.PI * (px + 0.5)) / W;
      const d = [-Math.cos(ph) * st, ct, Math.sin(ph) * st];
      let f = frames[0], bd = -2;
      for (const fr of frames) {
        const dd = dot(d, fr.v);
        if (dd > bd) { bd = dd; f = fr; }
      }
      const tanT = Math.sqrt(Math.max(0, 1 - bd * bd)) / bd;
      let a = Math.atan2(dot(d, f.t1), dot(d, f.t0));
      a = (((a % seg) + seg) % seg) - seg / 2;
      const r = Rin / Math.cos(a);
      let R = 244, G = 246, B = 248;
      if (tanT < r - seam) { R = 28; G = 36; B = 50; }
      else if (tanT < r + seam) { R = 120; G = 132; B = 148; }
      const i = (py * W + px) * 4;
      data[i] = R; data[i + 1] = G; data[i + 2] = B; data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  ballTexture = new THREE.CanvasTexture(c);
  ballTexture.colorSpace = THREE.SRGBColorSpace;
  ballTexture.anisotropy = 4;
  return ballTexture;
}

/** Daytime sky: gradient, sun glow and soft clouds, painted once into a texture. */
export function createSkyDome(top = 0x2a74cf, horizon = 0xcfe6f6, sunDirection = new THREE.Vector3(0.4, 0.8, 0.3)) {
  const W = 1024, H = 256; // upper hemisphere plus a little below the horizon
  const data = new Uint8Array(W * H * 4);
  const octaves = [[8, 11, 0.5], [16, 12, 0.27], [32, 13, 0.14], [64, 14, 0.09]].map(([cells, seed, k]) => [valueNoise(256, cells, seed), k]);
  const cloudAt = (u, v) => {
    let sum = 0;
    for (const [n, k] of octaves) {
      const x = ((u % 1) + 1) % 1 * 256, y = ((v % 1) + 1) % 1 * 256;
      const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
      const at = (i, j) => n[(j & 255) * 256 + (i & 255)];
      sum += k * ((at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty);
    }
    return sum;
  };
  const T = new THREE.Color(top).convertLinearToSRGB(), Z = new THREE.Color(horizon).convertLinearToSRGB();
  const sun = sunDirection.clone().normalize();
  const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < H; j++) {
    const elevation = -0.12 + (j / (H - 1)) * (Math.PI / 2 + 0.12);
    const y = Math.sin(elevation), flat = Math.cos(elevation);
    for (let i = 0; i < W; i++) {
      const az = (i / W) * Math.PI * 2;
      const x = Math.cos(az) * flat, z = Math.sin(az) * flat;
      const h = smooth(-0.02, 0.62, y);
      let r = Z.r + (T.r - Z.r) * h, g = Z.g + (T.g - Z.g) * h, b = Z.b + (T.b - Z.b) * h;
      const glow = Math.max(0, x * sun.x + y * sun.y + z * sun.z);
      const halo = 0.35 * glow ** 24 + 0.12 * glow ** 5;
      r += halo; g += halo * 0.95; b += halo * 0.8;
      if (y > 0.02) {
        // Clouds on a flat layer, so they shrink and flatten towards the horizon.
        const s = 0.16 / (y + 0.18);
        const c = smooth(0.5, 0.72, cloudAt(x * s + 0.31, z * s + 0.17)) * smooth(0.02, 0.2, y) * 0.9;
        const shade = 0.9 + 0.1 * glow;
        r += (shade - r) * c; g += (shade * 1.005 - g) * c; b += (shade * 1.02 - b) * c;
      }
      data.set([r, g, b, 1].map((v) => Math.round(255 * Math.min(1, Math.max(0, v)))), (j * W + i) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { map: { value: tex } },
    vertexShader: `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // Sampled per pixel by direction: no seams or stretched triangles at the top of the dome.
    fragmentShader: `uniform sampler2D map; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float u = atan(d.z, d.x) / 6.2831853;
  float v = (asin(clamp(d.y, -1.0, 1.0)) + 0.12) / (1.5707963 + 0.12);
  gl_FragColor = vec4(textureLod(map, vec2(u, clamp(v, 0.002, 0.998)), 0.0).rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
