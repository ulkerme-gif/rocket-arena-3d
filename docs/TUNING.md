# Tuning

- Core physics parameters: `src/config/physics.js` (gravity, acceleration, jump/flip, boost, ball).
- Fixed tick: `src/config/physics.js` `world.tickRate`; App uses it for GameLoop timing.
- AI difficulty: `src/config/bot.js`, exposed in the Settings UI.
- Camera: `src/config/camera.js`; FOV, distance, shadows and default ball camera are user settings.
- Match length and score: `src/config/rules.js`.
- Stadium dimensions/boost pads: `src/config/arena.js`.
- Rendering quality, light and glow: `src/config/graphics.js`.

## Where the car numbers come from

Jump, double jump, dodge, air control, boost, drive and steering use the measured Rocket League values
published in RocketSim (https://github.com/ZealanL/RocketSim, `src/RLConst.h`) and RLUtilities, in Unreal units / 100.
Things that are easy to get wrong:

- The 5.5 rad/s spin cap is applied **after** the tick moved the car. Flips add ~1.9 rad/s per tick on top of it, so they
  really turn at ~7.4 rad/s. Clamping earlier leaves every flip about 100 degrees short.
- Vertical speed is damped only from 0.15 s into the dodge (always until 0.21 s, later only while falling).
- During a flip there is no stick control and no damping, except when the stick cancels a front / back flip.
- Air boost is 10.58 m/s²; hovering needs the nose ~38 degrees up (`boost.airAccel`). Raise it for easier flying.

Deliberate differences: cars keep their own size (~1.5x), so the box used against floor and walls is 20 % shorter than the
drawn car (`car.arenaLengthScale`); otherwise the tail hits the ground in every flip. Bumps and demolitions are not simulated.

Validate physics changes with `npm test` and gameplay changes with a real browser.
