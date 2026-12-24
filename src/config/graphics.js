/** Rendering options (purely visual, never read by physics). */
export const GRAPHICS = {
  // 'auto': tablets and phones get the fast path, computers the full one. 'fast' / 'high' force it.
  // Fast = drawn straight to the screen (no glow passes), simpler grass and wall shading, fewer spectators.
  quality: 'auto',
  shadows: true,
  shadowMapSize: 2048,
  shadowMapSizeFast: 1024,
  shadowRange: 36,             // m around the view that gets (sharp) shadows
  maxPixelRatio: 2,
  maxPixelRatioFast: 1.5,      // antialiased, so it looks better than 2 without and costs half
  minPixelRatio: 1,
  minPixelRatioFast: 0.75,
  adaptive: true,              // lower the resolution step by step when the device cannot keep up
  slowFrameMs: 19.5,           // average frame time that counts as "cannot keep up" (60 fps = 16.7)
  antialias: true,
  msaaSamples: 4,
  bloom: true,
  bloomStrength: 0.32,
  bloomRadius: 0.5,
  bloomThreshold: 1.15,        // only real light sources glow, never paint or field lines
  exposure: 1.0,
  hemiIntensity: 1.25,
  sunIntensity: 2.8,
  fillIntensity: 0.45,
  environmentIntensity: 0.55,
  fogColor: 0xb7d3e8,
  skyTopColor: 0x2a74cf,
  skyHorizonColor: 0xcfe6f6,
};
