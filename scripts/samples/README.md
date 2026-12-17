# Sample asset generators

Deterministic generators for the test assets in `samples/`. Run them from the project root; each one overwrites its outputs.

| Script | Makes | Command |
| --- | --- | --- |
| `models.py` | `samples/models/props/crate.glb`, `samples/models/props/barrel.glb`, `samples/models/nature/mushroom.glb`: low-poly binary glTF with Principled BSDF colors, centered on the origin, resting on y=0 | `& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b --factory-startup --python scripts/samples/models.py` |
| `sounds.mjs` | `samples/sounds/laser_zap.wav`, `coin_pickup.wav`, `explosion.wav`: 16-bit PCM, mono, 44.1 kHz, 0.5–1.4 s, -3 dBFS peak, faded in and out | `node scripts/samples/sounds.mjs` |
| `textures.mjs` | `samples/textures/bricks.png`, `wood_planks.png`, `grass_noise.png`: seamless 512x512 RGB PNG | `node scripts/samples/textures.mjs` |

- The Node scripts need no dependencies. Blender 5.3 is only needed for `models.py`.
- Optional model preview renders: add `-- --preview-dir <dir>` to the Blender command. Each model is rendered with Cycles on the CPU to `<dir>/<name>.png`. Point it at a temp folder, not `samples/`.
- Rerunning a script gives byte-identical output (checked with Blender 5.3.1 and Node 24).
