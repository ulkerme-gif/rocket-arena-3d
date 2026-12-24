/**
 * Height and normal of the arena floor under a point, including the curved ramps.
 * Pure math on the arena dimensions; used to lay markers (ball ring) on the ground.
 */
export function floorAt(d, x, z, out = {}) {
  const ax = Math.abs(x), az = Math.abs(z);
  const sx = Math.sign(x) || 1, sz = Math.sign(z) || 1;
  out.y = 0; out.nx = 0; out.ny = 1; out.nz = 0;
  if (ax < d.hg && az > d.b - d.Rf) return out; // goal mouth: flat
  const cx = d.a - d.Rc, cz = d.b - d.Rc;
  let dist, nx = 0, nz = 0; // distance to the wall and the direction towards it
  if (ax > cx && az > cz) {
    const r = Math.hypot(ax - cx, az - cz) || 1;
    dist = d.Rc - r; nx = ((ax - cx) / r) * sx; nz = ((az - cz) / r) * sz;
  } else if (d.a - ax < d.b - az) { dist = d.a - ax; nx = sx; }
  else { dist = d.b - az; nz = sz; }
  const t = Math.min(d.Rf - dist, d.Rf * 0.95);
  if (t <= 0) return out;
  const h = Math.sqrt(d.Rf * d.Rf - t * t);
  out.y = d.Rf - h;
  out.nx = (-nx * t) / d.Rf; out.ny = h / d.Rf; out.nz = (-nz * t) / d.Rf;
  return out;
}
