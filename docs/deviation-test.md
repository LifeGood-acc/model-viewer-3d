# Test the deviation map

Run these commands from the plugin checkout after independent approval. The browser test uses an existing headless Playwright Chromium and generates synthetic models in a temporary directory. It stops Chromium and the harness when it finishes.

```sh
node --test test/deviation.test.mjs test/ply-faces.test.mjs test/compare.test.mjs test/compare-stage2.test.mjs test/threemf.test.mjs test/formats.test.mjs
node dev/e2e-compare2.mjs --deviation
```

The browser test checks unit assignment in German and English using Tab, native typeahead, and Enter. It checks the selected value and the native change event, along with errors loading A and B, colors on a locally changed surface, and 3MF dimensions.

## Start the harness for manual checks

```sh
viewer_samples=$(mktemp -d)
python3 -B dev/make_deviation_samples.py --out "$viewer_samples"
python3 dev/harness_server.py 8765 --sample-dir "$viewer_samples"
```

Connect headless Playwright Chromium to `http://127.0.0.1:8765/h/index.html?file=plate-points.ply&lang=de`. The URL also accepts `plate-mesh.ply` and `plate-mm.3mf`. Select B from the sample directory through the `#file-input-b` field. Stop the harness and remove the temporary sample directory after testing.

| Case | Expected result |
| --- | --- |
| `plate-points.ply` | Info shows raw dimensions of 120 × 50 × 0. Assign millimeters. X shows 120 mm, Files marks the unit as assigned, and the assignment message omits the triangle count. Use Tab and the arrow keys to change point size. The mesh check reports that there is no mesh. |
| A and B both use `plate-points.ply` | Confirm millimeters and +Y for both models and select Same origin. RMS and maximum are 0 mm in both directions. |
| Replace B with `plate-points-plus-5.ply` | Confirm millimeters for B. Same origin with the same up axis gives 5 mm in both directions. |
| Replace B with `plate-mesh.ply` | The deviation map explains that it cannot compare point clouds with meshes. |
| Try replacing A and B with `invalid.ply`, `invalid-face.ply`, `invalid-duplicate-face.ply`, and `invalid-conflicting-face.ply` | Each file produces a visible error. The two previous models and the unit assigned to A stay in place. Escape dismisses the error for A. |
| Open `valid-colored-face.ply` as B and `plate-mesh.ply` as A | B shows a colored triangle using the alternate PLY face field `vertex_index`. A shows the indexed mesh with 12 triangles. |
| Compare `local-flat.ply` and `local-plus-2.ply` | Run the mesh check on A using Tab and Enter. Both meshes have four triangles and the comparison shows a difference of 0. B initially shows raw dimensions and an unconfirmed unit. Confirm millimeters for both and keep Same origin and +Y. The headers and measurement show the confirmed unit. One surface is blue at 0 mm and the other is orange at 2 mm. At 1360 × 890 the legend from 0 to 2 mm is visible beside the map without scrolling. RMS is about 1.4142 mm in both directions. |
| Assign mm to `local-flat.ply` and cm to `local-plus-2.ply` | The numeric comparison shows the triangle counts and explains that dimensions and volume require matching confirmed units. |
| Open `plate-mesh.ply` as A | The mesh check finds 12 triangles. |
| Open `plate-mm.3mf` as A | Info shows 120 × 50 × 6 mm. |

The map uses a shared millimeter scale. Mesh samples are vertices and triangle centers. Distances of 0.001 mm or less appear as zero. Point clouds use the nearest point. Floor and center translates B for measurement and can remove a pure position offset.
