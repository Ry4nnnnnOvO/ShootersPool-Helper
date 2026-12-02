# ShootersPool Chinese-8-Ball + Snooker Aim Line

Makes both **Chinese 8-ball** and **snooker** modes in `ShootersPool Online Standalone` use the snooker trajectory aim line.

## Sources

This project integrates two community releases from UnknownCheats:

- **shooters_cheat (KaizerPool - Minimal Trajectory Suite)**
  https://www.unknowncheats.me/forum/other-games/740217-kaizerpool-minimal-trajectory-suite-shooters-pool.html
- **snooker_trajectory_overlay_v20 (ShootersPool Snooker Tool)**
  https://www.unknowncheats.me/forum/other-games/771257-shooterspool-snooker-tool.html

## Build

Requires: Node.js

Produces `spcomb.dll`.

## Usage

1. Launch the game
2. Inject `spcomb.dll` with any injector (Xenos, etc.)

**Only snooker and Chinese 8-ball modes are supported.**

Both original DLLs hook the same game function `+0x160970`; loading them together causes one to overwrite the other. The patches above resolve that conflict.

> ⚠️ For local game reverse-engineering / rendering research only. Follow the game's ToS and local laws.
