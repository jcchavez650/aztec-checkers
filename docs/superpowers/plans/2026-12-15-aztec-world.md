# Aztec World Background Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the night flagstone floor with Tenochtitlan at sunset — Great Temple summit, city, chinampas, lake in 3D, and a painted far shore — without slowing the game on the Samsung.

**Architecture:** All scene code stays in `index.html` (the project is one file). The world is built in one new section, `/* ---------- aztec world ---------- */`, replacing the floor and box pyramids, exposed as one object `WORLD` with an `update(dt,time)` hook called from the existing render loop. Repeated objects use `THREE.InstancedMesh` (one draw call per kind). The far shore is a canvas texture on an open cylinder.

**Tech Stack:** Three.js r128 (global `THREE`, aliased `T`), canvas textures, Playwright (preinstalled) for checks.

**Spec:** `docs/superpowers/specs/2026-12-15-aztec-world-design.md`

## Global Constraints

- `camera.far` stays **140** and `camera.near` **0.5** (Version 5 depth fix). Every world object lies within **88** units of the origin (horizontal distance).
- Budget over Version 6, default view, high graphics: **≤ 25 extra draw calls**, **≤ 100k extra triangles**.
- No new downloaded assets; only jsdelivr three@0.128.0 scripts already in use (add `BufferGeometryUtils.js` from the same path if merging is needed).
- No shadows cast by world objects (`castShadow=false`); the key light's shadow camera stays as is.
- Board, pieces, fire bowls, sounds, rules, online play unchanged.
- Menu shows `Version 7`; `sw.js` `VERSION='azc-v7'`.
- Commits end with the Co-Authored-By / Claude-Session trailer. **Do not push `main` until Dad approves the screenshots** (push work to branch `aztec-world`).

## Review Focus

1. Low camera tilt (`cam.ph=1.3`) from all four sides: horizon ring and water must fill the view — no black gaps, no ring bottom edge, no water edge visible.
2. Full 360° turn (menu auto-rotates): no seam in the painted horizon at the canvas wrap point.
3. Top-down at max zoom-out (`ph=0.2`, `dist=48`): the temple base, plaza and city cover the frame; no void under the city.
4. High graphics with depth of field (desktop): the bokeh pass renders with `scene.background=null` and `scene.fog=null`; the world must still look right (no fog-less glaring city).
5. Pieces readability: board-area mean brightness stays within ±15% of Version 6.

Each is pinned by a check in `tests/world-check.js` (Task 1 sets up the harness; the owning task adds the check).

---

### Task 1: Test hook and check harness

**Files:**
- Modify: `index.html` (inside the IIFE, after `const G={...}`)
- Create: `tests/world-check.js`

**Interfaces:**
- Produces: when the page URL contains `?test`, `window.__azc = {G, syncAll, scene, camera, cam, renderer, get WORLD(){return WORLD}}` (WORLD defined later; before Task 3 it's `undefined`).
- Produces: `tests/world-check.js` — Node script, `THREE_DIR=<path to three@0.128.0> node tests/world-check.js [--shots DIR]`. Serves the repo on port 8765, routes `cdn.jsdelivr.net/npm/three@0.128.0/*` to `THREE_DIR`, stubs `supabase.js`, blocks `sw.js`. Provides `checks.push({name, fn:async page=>{...throw on fail}})` and runs every check at 1280×800 and 412×860. Prints `PASS name` / `FAIL name: reason`, exits 1 on any failure. Helper `setView(page,{th,ph,dist})` sets `cam.th/tTh/ph/tPh/dist/tDist`, `cam.user=true`, waits 2 frames. Helper `stats(page)` returns `{calls, triangles}` from `renderer.info.render` after one render.

- [ ] **Step 1:** Write `tests/world-check.js` with two checks: `no console errors` (collects `pageerror` and console `error`, ignoring `GL Driver Message`) and `camera range unchanged` (asserts `camera.near===0.5 && camera.far===140`).
- [ ] **Step 2:** Run `THREE_DIR=... node tests/world-check.js` — expect FAIL (`__azc` undefined).
- [ ] **Step 3:** Add the `?test` hook in `index.html`.
- [ ] **Step 4:** Run — expect both PASS. Record Version 6 baseline: add a `--baseline` flag that writes `{calls, triangles, boardLuma}` at the default view per viewport to `tests/baseline-v6.json` (`boardLuma` = mean luminance of a screenshot clip of the central 40%×40%). Run it once on the unmodified scene and commit the JSON.
- [ ] **Step 5:** Commit `tests/world-check.js tests/baseline-v6.json index.html` — "Test hook and world check harness".

### Task 2: Sunset sky, light and fog; remove old floor

**Files:** Modify `index.html` — `skyCanvas()`, environment/lights block (`scene.fog`, PMREM panels, `key`, `rim`, hemisphere), world-geometry block (remove `floor` mesh, `pyramid()` and its three calls, `makeFloorTex` and `M.floor`).

**Interfaces:**
- Produces: `SUN = new T.Vector3(...)` normalized sun direction (low in the west, elevation ~8°), used by Task 3 (water highlight) and Task 4 (painted horizon sun position: same azimuth).

- [ ] **Step 1:** Add checks `floor removed` (no mesh with `PlaneGeometry` 140×140 in `scene`) and `board brightness kept` (boardLuma within ±15% of baseline per viewport).
- [ ] **Step 2:** Run — `floor removed` FAILS.
- [ ] **Step 3:** Implement: sky gradient top `#2a1a3d` → `#7a3b4a` → `#e0773a` at horizon → `#f3b05a`; fog colour a dusty orange-brown (`0x8a5a44` start point, tuned), `T.Fog(color, 30, 130)`; key light warm `0xffc48a`, intensity tuned so `board brightness kept` passes; rim light purple-blue; PMREM panels re-coloured warm-orange on the sun side and dusk-blue opposite. Remove floor and pyramids.
- [ ] **Step 4:** Run — both PASS. Screenshot default view at both sizes and look: pieces readable, fire glow still visible.
- [ ] **Step 5:** Commit — "Sunset light; remove night floor".

### Task 3: Temple, plaza, city, chinampas and water

**Files:** Modify `index.html` — new section `/* ---------- aztec world ---------- */` after the braziers block.

**Interfaces:**
- Consumes: `SUN` (Task 2), `M.stone` existing material.
- Produces: `const WORLD = {group, temple, city, chinampas, water, update(dt,time)}`; `update` is called each frame from the render loop next to the fire update. `WORLD.radius` = max horizontal extent of any world object.

Layout (y values; board top at 0, platform base −0.6):
- Temple: 4 stepped tiers from y −0.6 down to plaza y **−14**; base footprint ~40×36; stair flights (instanced steps, one mesh) centered on the ±z faces, width ~6, from −0.6 to −14. Stone material reused from `M.stone` with a painted-plaster variant (light ochre, red bands). Twin-shrine silhouettes are not added (summit is the board).
- Plaza: square, y −14, half-size 24, pale stone.
- City ring (radius 24–40): instanced flat-roof houses (box, 3 random sizes via per-instance scale; ~220 instances), 4–6 small stepped temples (reuse one stepped geometry, instanced), 4 straight canals (dark water strips) radiating N/S/E/W to the lake.
- Chinampas (radius 40–80, skipping canal lines): instanced long thin plots ~2.5×12, raised 0.15 above water, laid out in rows with 1-unit canals; per-instance colour from a palette (corn green, darker bean green, squash yellow-green, flower red/yellow at ~15%); top texture: canvas of crop rows (repeat). Willows: instanced low-poly cones on thin trunks along plot ends (~300 instances, ≤ 40 tris each).
- Water: one `PlaneGeometry` disc/square to radius 88 at y −14.3, `MeshStandardMaterial` with low roughness, animated normal-map offset in `update`.

- [ ] **Step 1:** Add checks: `world within reach` (`WORLD.radius<=88`); `budget` (calls − baseline ≤ 25 and triangles − baseline ≤ 100000 at the default view); `top-down covered` (view `{ph:0.2, dist:48}` from 4 `th` values: no pixel in the screenshot equals the clear/sky colour below the frame's middle — sample a 20×20 grid, all samples must differ from the sky top colour by > 30 in luminance); `no world shadows` (every mesh in `WORLD.group` has `castShadow===false`).
- [ ] **Step 2:** Run — FAIL (`WORLD` undefined).
- [ ] **Step 3:** Implement the layout above.
- [ ] **Step 4:** Run — all PASS. Screenshots: default, `ph 1.3` ×4 sides, top-down; look for floating plots, z-fighting between water and plots/canals (keep ≥ 0.1 gaps).
- [ ] **Step 5:** Commit — "Temple, city, chinampas and lake".

### Task 4: Painted far shore and life

**Files:** Modify `index.html` — aztec world section.

**Interfaces:**
- Consumes: `WORLD`, `SUN`.
- Produces: `WORLD.horizon` (mesh), `WORLD.canoes` (InstancedMesh), `WORLD.birds`, `WORLD.smoke`.

- Horizon: open `CylinderGeometry(86, 86, 40, 64, 1, true)`, `side: BackSide`, `MeshBasicMaterial({fog:false, map})`, bottom edge at y −14.6 (just under the water so no gap). Canvas 4096×512, seamless at x=0/4096 (draw shapes with wrap: any shape crossing the edge drawn twice, offset by width). Content bottom to top: shore cornfields (yellow-green stripes), terraced hills (stacked darker bands with contour lines), two snow-capped volcanoes at the azimuth opposite the sun and ~40° apart, haze gradient, sun glow at `SUN` azimuth. Top of the canvas fades to transparent so the sky shows above.
- Canoes: ~10 instanced canoes moving along chinampa canals (back and forth along their canal's length, speed 0.6–1.0 units/s) in `update`.
- Birds: 8 tiny dark V shapes (one InstancedMesh) circling at y ~8, radius 30–50.
- Smoke: 5 thin rising soft sprites (one `Points`) over the city.

- [ ] **Step 1:** Add checks: `low view filled` (view `{ph:1.3}` from 8 `th` values: sample a 20×20 grid over the bottom 60% of the frame; none equals the page background `#0b0806` ±10) and `horizon seamless` (render with the horizon seam facing the camera: compare luminance of 2 columns either side of the seam's screen x; mean difference < 12).
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement horizon, canoes, birds, smoke.
- [ ] **Step 4:** Run all checks — PASS, including `budget`. Screenshots at both sizes.
- [ ] **Step 5:** Commit — "Painted far shore, canoes, birds, smoke".

### Task 5: Fast mode, depth-of-field path, version bump, hand-off

**Files:** Modify `index.html` (bokeh render override, `applyQuality`, version label), `sw.js`.

- [ ] **Step 1:** Add checks: `dof keeps world` (desktop, high graphics: screenshot with bokeh on; city region mean luminance within ±25% of the same view with bokeh off) and `version 7` (`.ver` text is `Version 7`).
- [ ] **Step 2:** Run — `version 7` FAILS (and `dof keeps world` if the fog-less bokeh render glares).
- [ ] **Step 3:** If `dof keeps world` fails, keep `scene.fog` during the bokeh pass for world materials (only `background` is nulled). In fast graphics, hide `WORLD.birds` and `WORLD.smoke` only if fast-mode frame time is worse than Version 6's (measure with `renderer.info`; otherwise leave everything on). Set `Version 7`, `azc-v7`.
- [ ] **Step 4:** Run full check suite — all PASS. Send Dad desktop + phone screenshots (default view, low view, top-down).
- [ ] **Step 5:** Commit; push branch `aztec-world`. Push `main` only after Dad approves; then ask him to check on the Samsung in high graphics (sharp, smooth, not auto-switching to fast).
