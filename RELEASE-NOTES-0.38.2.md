# 3D Model Viewer 0.38.2

A small release: one console error fixed, the export size verdict corrected, and a friendlier empty start file.

## What is new

- **No console error for files with several parts:** the rows *Parts* and *Objects* of the info card now have an origin (file), so opening a GLB, 3MF or G-code file no longer logs "no origin declared" and the row is no longer marked as coming from the interface.
- **Export size verdict:** a copy in a binary format (GLB, STL, 3MF, PLY and so on) is said to open in a tab up to 64 MiB, a text copy (OBJ) up to 50 MiB. Before, every copy over 50 MiB was reported as not openable. The limits are taken from Orca's source, not measured in the window. README updated.
- **New empty start file:** a new, still empty `.3dview` file shows the invitation to open or drop a file instead of a red "The file contains no geometry" box. An empty model file (for example an empty `.obj`) still says what is wrong with it.
- Developer tools only: `dev/browser.mjs` finds the headless shell of Playwright for all dev scripts and refuses Google Chrome and any `.app` bundle; a repo test compares every file in `editor/shared` with the shared source when it is next to the repo (skipped without it).

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
