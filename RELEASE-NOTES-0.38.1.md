# 3D Model Viewer 0.38.1

A small release: a new cover image for the plugin catalog, and clear names so that it can be installed together with 3D Modeler, 3D Modeler Precise and STEP Viewer 3D.

## What is new

- **New cover image:** the catalog cover shows the plugin's name, icon and a one-line description above a screenshot of the generated table scene with one part selected, in the dark studio look.
- The README keeps its own screenshots; the cover is only for the catalog.
- Developer tools only: `dev/make-cover.mjs` and `dev/cover-scene.mjs` make the cover again from the plugin's own files (`docs/COVER.md`); `dev/make-shots.mjs` runs them at its end and no longer writes the old unframed cover. Screenshots use the headless shell of Playwright instead of Google Chrome.
- **Clear names next to the other plugins:** the editors are called **3D Viewer** and **3D Viewer (text)** (before both "3D"), so the view toggle of a `.ply`, `.stl`, `.fbx` or `.pcd` file, which both editors open, shows two different names; the sidebar panel is called **3D Viewer** (before "3D"). File types and ids are unchanged.
- A new test (`test/names.test.mjs`) checks that no new-file, editor or panel title repeats one of 3D Modeler, 3D Modeler Precise or STEP Viewer 3D, and that two editors for the same file type have different names.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
