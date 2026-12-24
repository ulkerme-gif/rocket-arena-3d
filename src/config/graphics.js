/** Rendering options (purely visual, never read by physics). */
export const GRAPHICS = {
  shadows: true,
  shadowMapSize: 2048,
  shadowRange: 36,             // m around the view that gets (sharp) shadows
  maxPixelRatio: 2,
  maxPixelRatioTouch: 1.5,     // tablets: 1.5 with antialiasing looks better and runs faster than 2 without
  minPixelRatio: 1,
  adaptive: true,              // lower the resolution step by step when the device cannot keep up
  slowFrameMs: 21,             // average frame time that counts as "cannot keep up"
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
