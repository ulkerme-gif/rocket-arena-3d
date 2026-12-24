/**
 * Camera tuning. Distances in meters, angles in degrees unless noted.
 * fov is the VERTICAL field of view used by Three.js. Distance / height / angle match a common
 * Rocket League setup (270 / 110 / -4) scaled to these ~1.5x larger cars.
 */
export const CAMERA = {
  fov: 72,
  speedFovBoost: 3,            // extra degrees at max speed
  distance: 4,
  height: 1.5,
  angle: -4,                   // pitch offset (negative looks down)
  stiffness: 0.45,             // 0 = falls far back at speed, 1 = rigid
  swivelSmoothing: 9,          // 1/s, car cam: turning with the car on the ground
  airSwivelSmoothing: 3.5,     // 1/s, car cam: turning with the direction of flight in the air
  upSmoothing: 5,              // 1/s, how fast the camera rolls onto walls and back to level
  heightRate: 11,              // 1/s, how fast the camera follows jumps
  maxHeightLag: 0.8,           // m
  ballCamSmoothing: 11,        // 1/s, ball cam tracking
  ballCamPitch: 0.75,          // share of the ball's elevation the camera line follows
  ballCamMaxElevation: 1.05,   // rad, looking up
  ballCamMaxDown: 0.6,         // rad, looking down
  transitionRate: 9,           // 1/s, blend when ball cam is switched off
  near: 0.1,
  far: 600,
  defaultBallCam: true,
};
