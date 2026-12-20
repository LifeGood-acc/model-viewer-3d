# 3D Model Viewer 0.40.0

Compare two scans or models and see where their surfaces or points differ.

## What is new

- Open **Compare**, load file B, and expand **Deviation map**. Confirm the units and up axes, choose an alignment, then select **Confirm and measure**. Both views use the same millimeter color scale and report RMS and maximum distances in each direction.
- **PLY files with no unit** can be assigned a unit for measuring and comparing without rescaling the file coordinates. PLY faces are validated and opened as mesh geometry. If a replacement file fails to load, the viewer reports the error and keeps the model already on screen.
- The model views keep their framing when you resize the window or open the deviation controls. The legend stays alongside the map, and the numeric comparison explains when differing or unknown units limit the comparison to counts.
- The repository now has a linked German README. Text format detection also recognizes carriage-return line endings, and GitHub Actions checks the tests, vendored build, and privacy rules.

## Limits

Distances are unsigned. Mesh distances sample referenced vertices and triangle centers against the other surface. Point-cloud distances use the nearest point. Each file must contain the same supported geometry type. **Floor and center** translates B and can hide a pure position offset. Use **Same origin** to compare placement after setting the up axes.

## Permissions

`sandboxed-ui` with no capabilities. Comparison runs locally.
