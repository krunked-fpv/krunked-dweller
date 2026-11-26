# Krunked Dweller

**Krunked Dweller** is a dark fairy-tale gothic 2D Metroidvania powered by a deterministic 60 Hz simulation, a high-DPI WebGL2 gouache-and-ink storybook renderer with dynamic matchstick lighting, and an original Web Audio chamber synthesizer.

Play immediately out-of-the-box with **100% original Built-In storybook art and synth audio**, or optionally load a locally extracted Owned Custom Pack for seamless live asset switching.

## Key Features
- **Exact 60 Hz Kinetic Platforming**: Walk-to-sprint momentum ramp, variable jump cut, coyote & input buffers, invincible slide dodge, wall & net climbing with zero-stamina wall-jumps, Hover, Wind Ride, Bubble Flight, **Matchstick Slingshot & Wall Sling springboarding**, **Ground Slam -> Soar**, and **Water Vessel + Torpedo** canal navigation.
- **Signature Matchstick Combat**:
  - **Living Flame Health**: Cinder's matchstick flame scales dynamically in color, size, and WebGL2 lightmap radius as health changes.
  - **Flaming Vessel & Midair Batting**: Lob volatile bottles and slash them midair with your matchstick to launch high-velocity explosive fastballs that shatter cracked masonry and ignite bosses.
  - **Oil Vial Active-Reload Healing**: Hold Heal and release inside the glowing golden strike ring to restore 40% HP and ignite a **+35% Relight Attack Buff** (with an optional Assist `Hold to Heal` mode).
- **Full 15-Biome Interconnected Kingdom**: 77 handcrafted rooms, 14 Save Tent sanctuaries with Interactive Kingdom Map Fast Travel, **13 unique multi-phase bosses** culminating in the 3-phase **Briar Empress**, 15 enemy archetypes, **32 Tier 1–3 upgradable Trinkets** across 80 slot capacity, 7 Golden Feathers, 20 Lost Spirits, 4 Family rescues, Scrounge's Shop, and Postbox Mail.
- **Bonus Modes & Accessibility**: Boss Rush (individual or full 13-boss gauntlet), 6 Time Trials, 3-Wave No-Hit Deathmatch Arena, Speedrun split timer, live `EASY / NORMAL / HARD` difficulty scaling, full Assist Menu, decoupled `30 / 60 / 120` FPS rendering, and full Keyboard + Mouse + Gamepad rebinding.

## Quick Start

```bash
npm install
npm run play
```

Open `http://127.0.0.1:5173/` in your browser. Press **`F9`** at any time for the live Developer & Telemetry Debug Drawer.

## Controls (Default, Fully Rebindable)

| Action | Keys |
| --- | --- |
| Move / Aim | `A` / `D` or `ArrowLeft` / `ArrowRight` (`W`/`S` or `Up`/`Down`) |
| Jump / Hover / Soar | `Space` or `Z` |
| Matchstick Slash / Midair Vessel Bat | `J` or `X` (+ direction; `Down + Attack` midair for Ground Slam) |
| Invincible Slide Dodge | `Shift`, `K`, or `C` |
| Matchstick Slingshot / Wall Sling | `L` or `V` (hold & release to aim/fire; tap while climbing for Wall Sling) |
| Flaming Vessel / Torpedo | `U` or `F` |
| Oil Vial Active-Reload Heal | `I` or `Q` (hold & release in golden ring) |
| Interact / Save Tent / Board Skiff | `E` or `Enter` |
| Interactive Kingdom Map | `Tab` or `M` |
| Pause / Options | `Escape` |
| Developer Debug Drawer | `F9` |

## Optional Local Custom Pack Mode
Built-In procedural art and Web Audio synthesis require no external files and deploy cleanly as a static site (`npm run build`).

If you legally own the source retail game locally, you can extract a gitignored local pack into `.krunked-dweller-assets/` (strictly read-only against the Steam directory):

```bash
npm run oracle
npm run extract
npm run play
```

In local dev, the Title Screen automatically detects `.krunked-dweller-assets/` and enables live toggling between **`USE BUILT-IN ART`** and **`USE CUSTOM PACK`**. In static production builds (e.g., GitHub Pages), click **`LOAD CUSTOM PACK`** on the Title Screen to pick your local extracted folder (cached privately in browser IndexedDB).

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run play` | Launch Vite dev server on `http://127.0.0.1:5173/` |
| `npm run typecheck` | Run TypeScript strict check (`tsc --noEmit`) |
| `npm run verify:assets` | Gate A: Built-In/Custom asset parity, oracle constants, rebrand & IP hygiene |
| `npm run test` | Gate B: Vitest physics, combat, 32-trinket, boss & SaveManager test suite |
| `npm run verify:sim` | Gate B: 77-room BFS reachability, 13-boss campaign soak, bonus modes & replay determinism |
| `npm run verify` | Run full Gate A + Gate B verification pipeline |
| `npm run build` | Build standalone static bundle into `dist/` |
| `npm run oracle` | Dump local retail mechanic oracle into gitignored `.krunked-dweller-assets/oracle.json` |
| `npm run extract` | Read-only extraction into gitignored `.krunked-dweller-assets/` |

## Architecture
- `src/contracts/` — Single source of truth for extracted physics constants, state schemas, and debug bridge.
- `src/data/` — Pure declarative registries for all 15 biomes, 77 rooms, 12 abilities, 32 trinkets, 15 enemies, and 13 bosses.
- `src/sim/` — 100% DOM-free deterministic 60 Hz simulation engine.
- `src/assets/` — Pre-baked high-DPI gouache-and-ink procedural atlas + dual-mode Custom Pack loader.
- `src/render/` — Zero-GC WebGL2 batched 2D renderer, shaders (`sh_flash`, `sh_outline`, `sh_fov`, additive lightmap), articulated 2D rigs, and pooled particles.
- `src/audio/` — Dual WAV/Synth Web Audio engine with dynamic biome motifs and boss phase speed-up.
- `src/input/`, `src/ui/`, `src/app/` — Input manager, gothic storybook UI views, SaveManager, and GameApp shell.
