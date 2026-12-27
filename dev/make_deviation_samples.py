"""Synthetic models for the unit, mesh and A/B checks."""
import argparse
from pathlib import Path

from make_samples import box, write_3mf


def write_ply_records(path, vertices, properties, records):
    lines = ['ply', 'format ascii 1.0', f'element vertex {len(vertices)}',
             'property float x', 'property float y', 'property float z']
    if records:
        lines += [f'element face {len(records)}', *properties]
    lines += ['end_header', *(' '.join(map(str, v)) for v in vertices), *records]
    path.write_text('\n'.join(lines) + '\n', encoding='ascii')


def write_ply(path, vertices, faces=()):
    write_ply_records(path, vertices, ['property list uchar int vertex_indices'],
                      ['3 ' + ' '.join(map(str, f)) for f in faces])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', required=True, type=Path)
    out = parser.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    plate = box(120, 50, 6, (60, 25, 3))
    write_3mf(out / 'plate-mm.3mf', [('Plate', plate, '#9AA3AD')])
    raised = box(8, 8, 2, (20, 4, 6))
    base = box(8, 8, 2, (4, 4, 1))
    vertices, faces = box(8, 8, 2, (40, 4, 1))
    defect = (vertices, [*faces, faces[0]])
    write_3mf(out / 'print-findings.3mf', [
        ('Base', base, '#9AA3AD'), ('Raised', raised, '#9AA3AD'), ('Extra face', defect, '#9AA3AD'),
    ])
    write_ply(out / 'plate-mesh.ply', *plate)
    # Two coplanar patches, separated enough that the nearest surface stays on the same patch.
    patches = [(x, y, 0) for start, end in [(0, 50), (70, 120)] for x, y in [(start, 0), (end, 0), (end, 50), (start, 50)]]
    faces = [(0, 1, 2), (0, 2, 3), (4, 5, 6), (4, 6, 7)]
    write_ply(out / 'local-flat.ply', patches, faces)
    write_ply(out / 'local-plus-2.ply', [(x, y, 2 if x >= 70 else z) for x, y, z in patches], faces)
    write_ply(out / 'invalid-face.ply', patches, [(0, 1, len(patches))])
    face_list = 'property list uchar int vertex_indices'
    legacy_list = 'property list uchar int vertex_index'
    # The first list is valid. In PLYLoader an assignment to the same field replaces it with the second list.
    write_ply_records(out / 'invalid-duplicate-face.ply', patches, [face_list, face_list], [f'3 0 1 2 3 0 1 {len(patches)}'])
    write_ply_records(out / 'invalid-conflicting-face.ply', patches, [face_list, legacy_list], ['3 0 1 2 3 0 2 3'])
    color = ['property uchar red', 'property uchar green', 'property uchar blue']
    write_ply_records(out / 'valid-colored-face.ply', patches[:4], [legacy_list, *color], ['3 0 1 2 255 128 64'])
    points = [(x, y, 0) for x in range(0, 121, 10) for y in range(0, 51, 10)]
    write_ply(out / 'plate-points.ply', points)
    write_ply(out / 'plate-points-plus-5.ply', [(x, y, z + 5) for x, y, z in points])
    (out / 'invalid.ply').write_text('invalid PLY\n', encoding='ascii')


if __name__ == '__main__':
    main()
