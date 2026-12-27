# Test the deviation map

Run these commands from the plugin checkout. The browser test uses an existing headless Playwright Chromium and generates synthetic models in a temporary directory. It stops Chromium and the harness when it finishes.

```sh
node --test test/deviation.test.mjs test/ply-faces.test.mjs test/compare.test.mjs test/compare-stage2.test.mjs test/threemf.test.mjs test/formats.test.mjs
env -u CHROME node dev/e2e-compare2.mjs --deviation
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

Enter a tolerance in millimeters, at or above the 0.001 mm measurement floor. The legend uses one color scale for A → B and B → A. Each direction counts samples strictly above the tolerance. The tick appears when the tolerance is within the displayed range. Changing the tolerance clears the displayed result until the next run.

## Print inspection

Open **3D print inspection** in **Info**. Use **Wall thickness** with a confirmed unit and a minimum in millimeters. Pink dots mark triangle centers with a measured thickness below that minimum. Each center is paired with the first surface hit along its inward normal within its own mesh. A missing, grazing or inconsistent hit is unresolved. The result is a sampling estimate. Local thinning between samples and defects in intersecting shells can be missed.

Use **Print geometry** to check downward-facing surfaces against a chosen build axis and angle from vertical. The default uses the model's up axis. For these signed coordinate axes, a face is on the build plane only when all three vertices have the minimum build coordinate. Yellow dots locate overhang faces. Orange and purple segments show open and non-manifold edges. Green dots show vertices with separate face fans. Blue dots locate zero-area faces. The report also counts inconsistent edge winding and inward-facing shells. Inward-facing shells may represent cavities and are provisionally unresolved. The topology check uses the exact available scene coordinates before recentering for volume arithmetic.

Choose a finding type and number, then jump to it. The cut plane applies to the marks. Both modes include hidden parts. They run locally in a cancellable worker, accept at most 25,000 vertices and 25,000 triangles, and display at most 1,000 markers per finding type. A timeout or query limit discards the run. The report is a geometric inspection and leaves intersection, support and printer checks to the print workflow.

| Reference geometry | Expected result |
| --- | --- |
| Closed slab, 12 × 8 × 0.6 mm | Four samples below 1 mm and none below 0.5 mm. |
| Same shape with coordinates expressed in centimeters | The same four samples at a 1 mm minimum. |
| Slab with its bottom removed, or a solid with inward-facing normals | All faces are unresolved for wall thickness. |
| Two closed boxes with one raised along Z | At 45° with +Z, find the two triangles on the raised bottom. With −Z, find the two triangles on the opposite box. With +X or a 90° cutoff, find zero overhangs. |
| Open slab and an additional mesh with a duplicate and a collapsed triangle | Four open edges, three non-manifold edges and one collapsed face. Open and non-manifold edges can be selected and jumped to. The overhang result is incomplete. |
| Closed slab with one face moved off its original seam | Eight open edges remain visible even if centering followed by Float32 conversion would close the seam. |
| Two closed shells touching only at a vertex | Zero open or non-manifold edges, one vertex with separate face fans and incomplete coverage. Separating the shells removes that marking. |
| Very tall box and a shallow raised box | The two triangles on the raised bottom remain overhangs. |
| `plate-mm.3mf` in the headless harness | At 7 mm mark four samples, jump to a 6 mm reading, then find zero below 5 mm. Cancelling clears the markers. |
| `local-flat.ply` in German in a narrow panel | The geometry report shows eight open edges and a partial result. Jumping selects an open edge. |

The reference geometries are part of `node dev/test.mjs` and `env -u CHROME node dev/e2e-compare2.mjs --deviation`. The latter exercises all three functions in German and English in a narrow layout. It uses headless Playwright Chromium for A/B tolerance changes, finding navigation, build-axis and angle changes, timeouts and late replies after cancellation.
