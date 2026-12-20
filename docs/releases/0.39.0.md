# 3D Model Viewer 0.39.0

Blender projects open in the viewer.

## What is new

- **`.blend` files** (Blender 2.80 and newer, plain, gzip or zstd compressed) show their meshes as a part tree with the transforms and parent-child relations of the file, smooth or flat shading as saved, and the base color, metalness and roughness of each material. Views, measuring, section plane, comparison and the existing export (GLB, OBJ, STL, PLY, 3MF) work as for other formats. Z up is turned to Y up.
- **The file is read only.** The viewer cannot write into a `.blend`; hide, color, move and scale changes go into an exported copy. This is said in the format list and in the file notes.
- **A huge backdrop does not shrink the model:** a mesh more than 20 times larger than the median object (for example a 200 m background plane) is hidden at the start and left out of the framing, with a note; it can be switched on in the part tree.
- **Said, not hidden:** modifiers are not applied, textures and node-driven colors are replaced by the plain base color, cameras, lights, other object types, animation and collection instances are not shown. Each of these is counted in a note when the file has them.
- **Errors in English and German:** not a Blender file, a version before 2.80, the Blender 5.0 file format, cut off or damaged data, too large (about 600 MB unpacked), no mesh.
- **Checked** with a real Blender 4.3 file (zstd, 9 shown objects, 8 meshes, 6 materials) and tests with synthetic files: broken, truncated and oversized inputs, both mesh layouts, parent-child chains and all three compressions. Older versions (2.80 to 3.5), 32-bit pointers, big endian and the 4.4 field names are covered by synthetic files only.

## Limits

- The Blender 5.0 file format is not supported (could not be checked offline); save from Blender 4.x or export a GLB.
- zstd checksums are not verified; zstd dictionaries are not supported.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
