# Aztec world background — design

Date: 2026-12-15 · Status: awaiting approval

## Intent

Dad plays this checkers game with his son, mostly on phones. Right now the board sits on a dark flagstone floor at night: most of the screen around the board is plain floor, and the three distant temples are dark shapes lost in the fog. The goal is a game that feels like it's being played inside the Aztec world: on top of the Great Temple in Tenochtitlan, at sunset, with the city, its farming and its lake all around.

## What the player sees

- **The temple top.** The board's stone platform and its four fire bowls stay as they are. They become the summit of the Great Temple. Steep stairs run down from the two player edges (front and back); the two side edges are the temple's stepped walls.
- **The city below.** At the foot of the temple: a plaza, a few smaller temples, flat-roofed houses and canals.
- **Chinampas (aquaculture and farming).** Around the city, out on the lake: long, narrow garden plots with canals between them. They're green with corn, beans and squash, have red and yellow flower beds, and have willow trees along their edges. Farmers' canoes glide slowly along the canals.
- **Lake.** Water that catches the sunset, between the city and the far shore.
- **Far shore (painted).** Cornfields on the shore, terraced farms climbing the hills, two snow-capped volcanoes, and an orange-to-purple sunset sky. A few birds circle over the lake, and thin smoke rises from cooking fires.
- **Phone layout.** In portrait, the empty bands above and below the board now show the city, the chinampas and the stairs.

## Goals

- The world wraps all the way around, because the camera can be dragged a full circle.
- The board and pieces stay the clear focus: the world is hazier and less saturated than the board.
- It stays smooth on the Samsung (Mali GPU), so the game doesn't drop itself to fast graphics because of the world.

## Non-goals

- No changes to the rules, online play, sound, pieces or the menu.
- No walkable world and no new camera modes.
- No downloaded images or models: everything is drawn by the code.

## Anti-goals (a failure even if it works)

- The game gets slower on the Samsung, or switches itself to fast graphics more often than today.
- The scenery competes with the pieces and makes the board harder to read.
- The depth problem fixed in Version 5 comes back (washed-out, blurry high graphics on the Samsung).

## Constraints (from the current game)

- Three.js r128, one `index.html`; CDN scripts only from jsdelivr (already used).
- The camera's view range is deliberately tight (0.5 to 140) to keep depth precise on phone GPUs: the Version 5 fix. **It stays.** Camera distance is up to 48 from the board, so everything in the world must lie within about 88 of the board's centre.
- The camera orbits a full 360° and tilts from steep top-down (0.2 rad) to fairly low (1.3 rad), so the world needs to hold up from every side and from low angles.
- The fire bowls' lights and the existing shadow setup cover only the board area; the world must not need its own shadows.
- The sky (`scene.background`) is a flat screen-space image, so it doesn't turn with the camera. The painted horizon must therefore be a ring around the scene, not part of that image.

## Approaches considered

1. **Everything in real 3D.** Most convincing when you turn the camera, but it needs the most shapes and is risky on the Samsung.
2. **One painted picture wrapped around the scene.** Cheapest, but it looks flat when you turn, and it can't show the stairs and city just below the board.
3. **Mixed (chosen).** The temple, stairs, nearby city, chinampas, water and canoes are simple 3D, so they move and light correctly. The far shore, terraced hills, cornfields, volcanoes and sky are painted by the code onto a ring around the scene, which is nearly free to draw. Chosen by Dad: detail where the eye goes, cheap everywhere else, and no images needed from him.

## How it's built (decided)

- **Temple:** 3–4 stepped tiers below the existing platform, down to a plaza about 14 units below the board. Stair flights run down the front and back.
- **City and chinampas:** drawn with instancing: one draw call per kind of thing (houses, plots, willows, canoes), not one per object. Crops and flower beds are a code-painted texture of rows on the plot tops.
- **Water:** one large plane with a gently moving surface that reflects the sunset light.
- **Painted horizon:** a ring at about 85 units, painted onto a canvas (sky gradient, volcanoes, terraced hills, shore fields), not affected by fog.
- **Sunset light:** the key light, sky, fog and reflections shift from night to a warm sunset. The board's fire bowls stay lit, and the pieces must stay as readable as today.
- **The old flagstone floor and the three box pyramids are removed;** the city and lake replace them.
- Version 7 on the menu; service worker cache bumped.

## Left to the builder

- Exact counts (houses, plots, willows) within the performance budget: aim for no more than ~25 extra draw calls and ~100k extra triangles.
- Exact colours, haze and fog distances, tuned by screenshots at desktop and phone size.
- Whether fast graphics also thins out the scenery (only if needed to stay smooth).

## How we'll know it worked

- Screenshots at desktop and phone size from the default view, a full turn, low and top-down angles: no gaps, seams or empty edges.
- Pieces and the glowing move hints are as easy to see as in Version 6.
- Dad checks it on the Samsung in high graphics: smooth, sharp, and it doesn't switch itself to fast.
