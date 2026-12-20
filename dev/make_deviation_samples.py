"""Synthetic models for the unit, mesh and A/B checks."""
import argparse
from pathlib import Path

from make_samples import box, write_3mf


def write_ply(path, vertices, faces=()):
    lines = ['ply', 'format ascii 1.0', f'element vertex {len(vertices)}',
             'property float x', 'property float y', 'property float z']
    if faces:
        lines += [f'element face {len(faces)}', 'property list uchar int vertex_indices']
    lines += ['end_header', *(' '.join(map(str, v)) for v in vertices)]
    lines += ['3 ' + ' '.join(map(str, f)) for f in faces]
    path.write_text('\n'.join(lines) + '\n', encoding='ascii')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', required=True, type=Path)
    out = parser.parse_args().out
    out.mkdir(parents=True, exist_ok=True)
    plate = box(120, 50, 6, (60, 25, 3))
    write_3mf(out / 'plate-mm.3mf', [('Plate', plate, '#9AA3AD')])
    write_ply(out / 'plate-mesh.ply', *plate)
    points = [(x, y, 0) for x in range(0, 121, 10) for y in range(0, 51, 10)]
    write_ply(out / 'plate-points.ply', points)
    write_ply(out / 'plate-points-plus-5.ply', [(x, y, z + 5) for x, y, z in points])
    (out / 'invalid.ply').write_text('invalid PLY\n', encoding='ascii')


if __name__ == '__main__':
    main()
