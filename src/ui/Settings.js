const STORAGE_KEY = 'rocket-arena-settings-v2';
// v1 stored the old, too close camera together with everything else: keep the rest, drop the camera.
const OLD_KEY = 'rocket-arena-settings-v1';
const KEEP_FROM_V1 = ['ballCamDefault', 'botDifficulty', 'shadows'];

/** User-adjustable settings, persisted in localStorage and applied to CONFIG live. */
export class Settings {
  constructor(config) {
    this.config = config;
    const c = config.camera;
    this.defaults = {
      fov: c.fov, distance: c.distance, height: c.height, angle: c.angle, stiffness: c.stiffness,
      ballCamDefault: c.defaultBallCam, botDifficulty: config.bot.difficulty, shadows: config.graphics.shadows,
      quality: config.graphics.quality,
    };
    this.values = { ...this.defaults, ...this._load() };
    this.listeners = new Set();
    this.apply();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
      const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '{}') ?? {};
      return Object.fromEntries(KEEP_FROM_V1.filter((k) => k in old).map((k) => [k, old[k]]));
    } catch {
      return {};
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      /* storage unavailable (private mode): settings stay for this session */
    }
  }

  set(key, value) {
    if (!(key in this.defaults)) return;
    this.values[key] = value;
    this.apply();
    this._save();
  }

  reset() {
    this.values = { ...this.defaults };
    this.apply();
    this._save();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  apply() {
    const v = this.values;
    const cam = this.config.camera;
    cam.fov = +v.fov;
    cam.distance = +v.distance;
    cam.height = +v.height;
    cam.angle = +v.angle;
    cam.stiffness = +v.stiffness;
    cam.defaultBallCam = !!v.ballCamDefault;
    this.config.bot.difficulty = v.botDifficulty;
    this.config.graphics.shadows = !!v.shadows;
    this.config.graphics.quality = ['auto', 'fast', 'high'].includes(v.quality) ? v.quality : 'auto'; // read once when the page loads
    for (const fn of this.listeners) fn(v);
  }
}
