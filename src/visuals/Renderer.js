import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createSkyDome } from './textures.js';

const SUN_DIRECTION = new THREE.Vector3(0.42, 1, 0.3).normalize();
const _focus = new THREE.Vector3();
const _view = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();

const isTouch = () => (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  || (typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches);

/** True when this device should use the fast drawing path (see config/graphics.js). */
export function wantsFastGraphics(g) {
  return g.quality === 'fast' || (g.quality !== 'high' && isTouch());
}

/** WebGL renderer, scene, camera, sky and lighting. Visual only. */
export class Renderer {
  constructor(canvas, config) {
    this.config = config;
    const g = config.graphics;
    this.fast = wantsFastGraphics(g);
    this.useBloom = g.bloom && !this.fast;
    // With glow the scene is drawn into a multisampled buffer first (see _buildComposer). The fast path
    // draws straight into the canvas: tablets then antialias inside the GPU tile memory, almost for free.
    const r = new THREE.WebGLRenderer({ canvas, antialias: g.antialias && !this.useBloom, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer = r;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.fast ? g.maxPixelRatioFast : g.maxPixelRatio);
    this.shadowMapSize = this.fast ? g.shadowMapSizeFast : g.shadowMapSize;
    r.setPixelRatio(this.pixelRatio);
    r.setSize(window.innerWidth, window.innerHeight, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; // keeps the car paint and team colours as they are
    r.toneMappingExposure = g.exposure;
    r.shadowMap.enabled = g.shadows;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(g.fogColor, 140, 520);
    this.camera = new THREE.PerspectiveCamera(config.camera.fov, window.innerWidth / window.innerHeight, config.camera.near, config.camera.far);
    this.camera.position.set(0, 14, 45);
    this.sky = createSkyDome(g.skyTopColor, g.skyHorizonColor, SUN_DIRECTION);
    this.scene.add(this.sky);
    this._buildEnvironment(g);

    const hemi = new THREE.HemisphereLight(0xe3efff, 0x7f8f72, g.hemiIntensity);
    const sun = new THREE.DirectionalLight(0xfff1d6, g.sunIntensity);
    sun.castShadow = g.shadows;
    sun.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -g.shadowRange;
    sc.right = sc.top = g.shadowRange;
    sc.near = 5; sc.far = 150;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    const fill = new THREE.DirectionalLight(0xa9ccff, g.fillIntensity);
    fill.position.set(-30, 25, -40);
    this.scene.add(hemi, sun, sun.target, fill);
    this.sun = sun;

    this._buildComposer();
    this._slow = { time: 0, frames: 0, last: 0 };
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
  }

  /** Soft sky reflections on the cars and the ball, rendered once from the sky itself. */
  _buildEnvironment(g) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    const dome = this.sky.clone();
    dome.scale.setScalar(0.1);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(44, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x47703c }));
    ground.position.y = -2;
    env.add(dome, ground);
    this.scene.environment = pmrem.fromScene(env, 0.02, 0.1, 60).texture;
    this.scene.environmentIntensity = g.environmentIntensity;
    ground.geometry.dispose();
    ground.material.dispose();
    pmrem.dispose();
  }

  _buildComposer() {
    const g = this.config.graphics;
    this.composer = null;
    this.bloomPass = null;
    if (!this.useBloom) return;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: g.antialias ? g.msaaSamples : 0 });
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(this.pixelRatio);
    composer.setSize(window.innerWidth, window.innerHeight);
    // The scene always lands in renderTarget2; the other buffer needs no antialiasing memory.
    composer.renderTarget1.samples = 0;
    composer.renderTarget1.depthBuffer = false;
    composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), g.bloomStrength, g.bloomRadius, g.bloomThreshold);
    composer.addPass(this.bloomPass);
    composer.addPass(new OutputPass()); // tone mapping + sRGB, after the glow
    this.composer = composer;
  }

  get pixelHeight() {
    return this.renderer.domElement.height;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
  }

  setPixelRatio(ratio) {
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.composer?.setPixelRatio(ratio);
    this.resize();
  }

  setShadows(on) {
    if (this.renderer.shadowMap.enabled === on && this.sun.castShadow === on) return;
    this.renderer.shadowMap.enabled = on;
    this.sun.castShadow = on;
    this.scene.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true;
    });
  }

  /** Keeps the shadow map on the part of the field in view, moved in whole texels so edges do not crawl. */
  _placeSun() {
    const g = this.config.graphics;
    this.camera.getWorldDirection(_view);
    _focus.copy(this.camera.position).addScaledVector(_view.setY(0).normalize(), g.shadowRange * 0.55).setY(0);
    const texel = (2 * g.shadowRange) / this.shadowMapSize;
    _x.crossVectors(THREE.Object3D.DEFAULT_UP, SUN_DIRECTION).normalize();
    _y.crossVectors(SUN_DIRECTION, _x);
    const dx = _focus.dot(_x), dy = _focus.dot(_y);
    _focus.addScaledVector(_x, Math.round(dx / texel) * texel - dx).addScaledVector(_y, Math.round(dy / texel) * texel - dy);
    this.sun.target.position.copy(_focus);
    this.sun.position.copy(_focus).addScaledVector(SUN_DIRECTION, 80);
  }

  /** Slow device: fewer pixels first, then no glow / shadows. Never goes back up, so it cannot flicker between levels. */
  _adapt() {
    const g = this.config.graphics;
    const now = performance.now();
    const ms = now - this._slow.last;
    this._slow.last = now;
    if (!g.adaptive || ms > 120 || ms <= 0) return; // first frame, tab switch, loading
    this._slow.time += ms;
    if (++this._slow.frames < 60) return;
    const average = this._slow.time / this._slow.frames;
    this._slow.time = 0;
    this._slow.frames = 0;
    if (average < g.slowFrameMs) return;
    const lowest = this.fast ? g.minPixelRatioFast : g.minPixelRatio;
    if (this.pixelRatio > lowest) this.setPixelRatio(Math.max(lowest, this.pixelRatio - (average > 28 ? 0.5 : 0.25)));
    else if (this.bloomPass?.enabled) this.bloomPass.enabled = false;
    else if (this.sun.castShadow && average > 24) this.setShadows(false);
  }

  /** Compiles every shader of the current scene now, so the first boost or goal does not freeze the picture. */
  prepare() {
    const r = this.renderer;
    r.setRenderTarget(this.composer ? this.composer.renderTarget2 : null);
    try { r.compile(this.scene, this.camera); } catch (error) { console.warn('[Graphics] shaders are compiled on first use', error); }
    r.setRenderTarget(null);
    this._slow.last = 0; // the pause is not a slow frame
  }

  render() {
    this._adapt();
    this.sky.position.copy(this.camera.position);
    if (this.sun.castShadow) this._placeSun();
    if (this.composer) {
      this.composer.render();
      if (this.composer.readBuffer !== this.composer.renderTarget2) this.composer.swapBuffers();
    } else this.renderer.render(this.scene, this.camera);
  }
}
