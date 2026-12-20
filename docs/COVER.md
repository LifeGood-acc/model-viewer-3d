# Cover image

The 1600 × 1000 cover at `docs/images/cover.png` shows a pipe clamp with blue triangle edges and the viewer's watertight result.

## Render a copy

Use Node.js 22 or newer, Python 3, and Playwright's Chromium headless shell. The browser must support WebGL. Use `CHROME` to select a specific Playwright headless shell binary if needed.

```sh
npx playwright install chromium-headless-shell
node dev/make-cover.mjs /path/to/output
```

The example writes `cover.png` to the output directory. With no directory argument, it writes to `docs/images`. The screenshot tool uses the same generator.

The generator packs the pipe clamp's readable vertex and triangle data from `dev/cover-clamp.json` into a temporary GLB. The viewer loads the mesh and checks that it has 614 triangles and one closed piece. A second mesh with one triangle removed must fail the watertight check. `dev/cover-scene.mjs` renders the verified mesh and anchors the callout to a visible triangle.

The reference PNG uses Playwright Chromium Headless Shell revision 1259 on macOS. Font rasterization and WebGL drivers can affect the bytes produced on other systems.
