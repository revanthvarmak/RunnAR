# RunnAR

An AR running app for Snap Spectacles. You record a run, the route stays anchored to the real world, and the next time you come back you race a Bitmoji ghost of your past self on the same path.

I built this because I moved cities, lost my running group, and missed having a running partner. Most running apps just track you. This one races you.

## What it does

- Record any outdoor route by running it once with Spectacles on. The path saves as a 3D spatial anchor.
- Come back to that spot later (next day, next week, doesn't matter) and the route is still there.
- A translucent Bitmoji of you runs the route at the speed you recorded. You try to beat it.
- Wrist HUD shows live gap, current speed, and AHEAD/BEHIND.
- Finish-line tape stretched across the recorded end point. Confetti rains down on a win.
- Every attempt is saved. Tomorrow you pick which version of yourself to race — the original, your personal best, or your last attempt.

## How it works under the hood

- **Spectacles 2024** + **Lens Studio 5.15** + TypeScript.
- **Spatial anchors** via `LocationCloudStorageModule` for cross-session persistence. The route survives lens restarts and even device reboots — the moment you walk into the area, RunnAR recognizes it and offers to race.
- **Bitmoji 3D** for the ghost runner with Mixamo run / turn-back-laugh / victory / defeat clips layered with Bitmoji's face animator.
- **SpectaclesInteractionKit** for pinch / hand tracking, **SpectaclesUIKit** for the wrist HUD and menu orbs.
- **ASR** (on-device) for naming routes by voice after you save them.

## Building it

You need Lens Studio 5.15.4 or newer and a Spectacles 2024 dev unit paired through the companion app.

1. Clone this repo.
2. Open Lens Studio, create a new Spectacles project (or copy this `src/` into an existing one's `Assets/` directory).
3. Drop the two FBX files (`Victory Idle.fbx`, `Defeat Idle.fbx`) into the project Assets.
4. Wire the GhostRunner script's `@input` slots to the corresponding scene objects (menu orbs, race selection rows, Bitmoji image, etc.). The script source has comments explaining what each input is for.
5. Push to your paired Spectacles, walk outside, hit record.

## License

MIT. See `LICENSE`.

## Submitted to

Snap Spectacles Community Challenge — May 2026.
