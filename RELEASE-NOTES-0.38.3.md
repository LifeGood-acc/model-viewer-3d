# 3D Model Viewer 0.38.3

A small fix release: the export size verdict, and the file-size limit text in the README.

## What is new

- **Export size verdict corrected:** Orca opens a copy in a tab only up to 50 MiB, whatever the format (binary or text); between 50 and 64 MiB a copy can be saved but not opened in a tab (drop it into the viewer or choose *Open another file…*), and over 64 MiB the Save dialog refuses it. This corrects the statement in 0.38.2 and 0.36.2 that binary copies open in a tab up to 64 MiB. Measured in the Orca window (1.4.305): a binary STL of 54.9 MB is refused with "File too large: 54.9MB exceeds 50MB limit", one of 45 MB opens. The 64 MiB limit applies to the Save dialog only. README updated.

## Permissions

`sandboxed-ui`, no capabilities, no network, no `eval`.
