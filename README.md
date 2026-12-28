# Forza City: Ultimate Driving Experience

Open-world city driving in the browser (Three.js + Rapier). First playable version.

```bash
npm install
npm run dev
```

Then open the address it prints (normally `http://localhost:5173`). A desktop with a dedicated GPU is recommended; lower **Graphics** in the menu if it is slow.

| Key | Action |
| --- | --- |
| W / S | accelerate / brake, then reverse |
| A / D | steer |
| Space | handbrake |
| C | camera (chase, close, cockpit, hood) |
| L | headlights |
| R | put the car back on the road |
| Esc | pause |

Gamepad code is included but has not been tested on a real controller.

**Works:** drivable car with suspension, tyres, 7-speed gearbox, damage and fuel; city with districts, river, bridges, tunnel and car park; traffic lights; four cameras; time of day; sun, cloud, rain and fog; wet-road grip and reflections; minimap and HUD.

**Not built yet:** traffic, parked cars, pedestrians, sound, refuelling, garage with several cars.

## Another car model

Put a `.glb` in `public/models/` and add a spec like `CONCEPT` in `src/vehicles/glbCar.js`. The file needs separate nodes named `WheelFrontL`, `WheelFrontR`, `WheelRearL`, `WheelRearR` (each with `Rim`, `BrakePad`, `BrakeDisc` and a tyre whose material starts with `Tire`), nodes containing `SteeringWheel`, and materials named `Paint 1`, `Glass`, `Headlight`, `Brakelight`, `Signallight` and `License`. Scale in metres, front towards +Z. Check that the licence allows use in games.

## Tests

`npm test` checks the road network. With the dev server running and Playwright installed globally, `node dev/play.mjs <out> tests/drive.mjs q=low` drives the car headlessly and `node dev/play.mjs <out> tests/keys.mjs "q=low&live"` tests the controls.

See [CREDITS.md](CREDITS.md) for asset licences.
