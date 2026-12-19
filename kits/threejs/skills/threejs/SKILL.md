---
name: threejs
description: Use when a task involves 3D, WebGL/WebGPU, shaders, a live visual presence, a game scene, product or data visuals in 3D, or an HTML presentation that should feel alive rather than static. Covers when to reach for three.js, how to set it up current-style (WebGPU renderer, TSL), performance budgets, and how to prove it works with screenshots and frame times.
---

# three.js in Atelier

## Reach for it when
- The brief asks for presence, depth, light, motion that reacts, or "wow" in a page, deck or game.
- Flat CSS or Canvas2D would look like a template. For a simple chart or layout, don't: plain HTML/CSS/SVG is cheaper.
- An HTML presentation needs a scene per slide (a product turning, data as a landscape, a live demo).

## First, find out what the project already uses
1. Look for a pinned or vendored three.js (`package.json`, an import map, a `vendor/` folder) and **use that version**. Never mix versions or load from a random CDN.
2. Read the project's `CLAUDE.md`, `atelier/TASTE.md` and any `DESIGN.md`/`NOTES.md`: they set budgets and the look.
3. APIs move fast between releases. Before using anything you're not sure of, check the docs or examples for **that version** (`context7` if your kit has it, otherwise threejs.org/docs and the `examples/` folder of the pinned copy). Don't guess API names.

## Setting up (current style)
- Prefer the WebGPU renderer (`import * as THREE from 'three/webgpu'`, node materials and TSL from `'three/tsl'`). It falls back to a WebGL 2 backend on its own, so one code path serves both. If the project pins an older release or the WebGL renderer, follow the project.
- Write custom shading in TSL (node materials) rather than raw GLSL strings when on WebGPU; it compiles for both backends.
- Drive frames with `renderer.setAnimationLoop(...)`, not a hand-rolled `requestAnimationFrame` loop.
- Colour: output in sRGB, pick a tone mapping on purpose (AgX or ACES Filmic for lit scenes) and say why. Physically based lights and an environment map make materials read as real.
- Pixel ratio: `Math.min(devicePixelRatio, 2)`; handle resize; respect `prefers-reduced-motion`.
- No-bundler pages: native ES modules plus an import map, served over http (modules don't load from `file://`).

## Performance rules
- Budget first, from the brief (for example 60 fps desktop, steady 30+ on a phone). Measure frame time over a few hundred frames, not one.
- Draw calls are the usual cost: reuse geometry and materials, use `InstancedMesh` or `BatchedMesh` for many copies, merge static meshes. Check `renderer.info`.
- Compress assets: glTF/GLB with meshopt or Draco, textures as KTX2. Keep the page under the project's size budget.
- Nothing allocates per frame (no `new Vector3()` in the loop). Dispose geometries, materials, textures and render targets you drop.
- Choose quality tiers by probing what the device can do, never by its name.

## Proving it works (Done means seen, not compiled)
- Run headless with the GPU on (Atelier tells you the launch line), load the real page, wait for the scene, then take screenshots of each state that matters at desktop and phone sizes.
- Check the console has no errors or warnings, and record which backend was active (WebGPU or WebGL 2).
- Measure frame time on the owner's target and put the number in your report.
- Compare the screenshots against `TASTE.md` before you say done. A still frame alone isn't proof of motion: attach a short recording or a page the owner can open.

## HTML presentations with 3D
- One self-contained page: slides are sections, arrow keys and swipe move between them, the URL hash holds the slide so a link opens it.
- One shared renderer and canvas; each slide swaps its scene and camera. Pause scenes that aren't on screen.
- Text stays real HTML over the canvas (readable, selectable, accessible), never baked into textures.
- It must work offline from one file or one folder, so it can be sent to someone.
