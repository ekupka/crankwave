# Working on Crankwave

A browser module that simulates engine sounds, meant to be integrated into a 3D web
game. Read [README.md](README.md) for the API, layout and commands. The target
game's vehicles and their preset mapping are in
[docs/SERRA3D-VEHICLES.md](docs/SERRA3D-VEHICLES.md).

- No runtime dependencies and no audio samples.
- Games use `src/index.js` only. Update `src/index.d.ts` with it.
- Game and vehicle logic stays out of `src/`. The demo's car is in `demo/drive.js`.
- Keep `wasm/` in step with `cpp/`: run `npm run build` with Zig 0.13. That version
  reproduces the files byte for byte.
- Always run `npm test`. After a refactor of `cpp/`, compare the rebuilt files with
  the old ones. Depending on the change, they might need to be identical.
- AI tools can't hear. When the sound changes, give a person a WAV from `wav/`.
