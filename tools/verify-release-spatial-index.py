"""Verify a USBF web spatial index and optionally sample its source geometries independently."""
import argparse
import base64
import hashlib
import json
import math
from pathlib import Path
import random
import re
import urllib.request


REPO = Path(__file__).resolve().parents[1]
DEFAULT_POINTS = [(-77.0365, 38.8977), (-74.005, 40.714), (-71.06, 42.35),
                  (-118.243, 34.052), (-122.676, 45.52), (-87.63, 41.88),
                  (-86.784, 36.165), (-122.332, 47.6), (-70.02, 46.58)]


def require(test, message):
    if not test:
        raise ValueError(message)


def contains(outer, inner):
    return outer is None or (outer[0] <= inner[0] <= inner[2] <= outer[2]
                             and outer[1] <= inner[1] <= inner[3] <= outer[3])


def sample_file(path, record, details, rng):
    import pyarrow.parquet as pq
    import shapely

    name, digest, rows, box, _ = record
    actual = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            actual.update(block)
    require(actual.hexdigest() == digest, f'{name} checksum changed')
    ranges = details['ranges'] if isinstance(details, dict) else details
    masks = details.get('occupancy') if isinstance(details, dict) else None
    parquet = pq.ParquetFile(path)
    require(parquet.metadata.num_rows == rows, f'{name} row count changed')
    require(masks is None or len(masks) == parquet.num_row_groups, f'{name} physical groups changed')
    start = span = sampled = masked = 0
    for index in range(parquet.num_row_groups):
        count = parquet.metadata.row_group(index).num_rows
        if not count:
            continue
        positions = sorted({0, count - 1, *rng.sample(range(count), min(27, count))})
        array = parquet.read_row_group(index, columns=['geometry'], use_threads=False).column(0)
        bits = None
        if masks:
            end, frame, packed = masks[index]
            require(end == start + count, f'{name} physical row range differs')
            if frame is not None:
                bits = base64.b64decode(packed, validate=True)
                require(len(bits) == 2048, f'{name} has an invalid 128 × 128 grid')
        for position, geometry in zip(positions, array.take(positions).to_pylist()):
            extent = shapely.bounds(shapely.from_wkb(geometry))
            while start + position >= ranges[span][0]:
                span += 1
            if not all(math.isfinite(v) for v in extent):
                require(box is None and ranges[span][1] is None and bits is None,
                        f'{name} uses an incomplete geometry to certify a finite envelope')
                continue
            require(contains(box, extent) and contains(ranges[span][1], extent),
                    f'{name} geometry leaves its certified file or row-range envelope')
            if bits:
                require(contains(frame, extent), f'{name} geometry leaves its physical group')
                def pixel(value, axis, padding):
                    return min(127, max(0, math.floor((value - frame[axis]) * 128 /
                                                      (frame[axis + 2] - frame[axis]) + padding)))
                for y in range(pixel(extent[1], 1, -1e-8), pixel(extent[3], 1, 1e-8) + 1):
                    for x in range(pixel(extent[0], 0, -1e-8), pixel(extent[2], 0, 1e-8) + 1):
                        bit = y * 128 + x
                        require(bits[bit // 8] & (1 << (bit % 8)), f'{name} omits an occupied grid cell')
                masked += 1
            sampled += 1
        start += count
    return {'physicalGroups': parquet.num_row_groups, 'geometries': sampled, 'occupancyGeometries': masked}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest-sha256', required=True)
    parser.add_argument('--site', help='Published HTTPS site to compare with this checkout')
    parser.add_argument('--source-root', type=Path, help='Directory containing the matching manifest and Parquet files')
    parser.add_argument('--sample-at', nargs=2, type=float, action='append', metavar=('LONGITUDE', 'LATITUDE'))
    args = parser.parse_args()

    def get(path):
        if not args.site:
            return (REPO / path).read_bytes()
        url = args.site.rstrip('/') + '/' + path
        with urllib.request.urlopen(url, timeout=30) as response:
            return response.read()

    require(not args.site or args.site.startswith('https://'), 'Published site must use HTTPS')
    registry_path = 'data/releases.json'
    local = json.loads((REPO / registry_path).read_bytes())['analysisIndexes']
    local_ref = next(r for r in local if r['sourceManifestSha256'] == args.manifest_sha256)
    registry = json.loads(get(registry_path))['analysisIndexes']
    ref = next(r for r in registry if r['sourceManifestSha256'] == args.manifest_sha256)
    require(ref == local_ref, 'The published entry differs from the checkout')
    def read_asset(receipt):
        path = receipt['url']
        require(re.fullmatch(r'data/releases/spatial/(bounds|groups)-[a-f0-9]{16}\.json', path), 'Invalid asset name')
        raw = get(path)
        require(len(raw) == receipt['bytes'] and hashlib.sha256(raw).hexdigest() == receipt['sha256'],
                f'{path} differs from its declared bytes or SHA-256')
        result = json.loads(raw)
        require(result['sourceManifestSha256'] == args.manifest_sha256, f'{path} belongs to another publication')
        return result
    index = read_asset(ref['bounds'])
    chunks = [read_asset(part)['files'] for part in index['groups']]
    require(len(index['files']) == ref['tiles'] and sum(row[2] for row in index['files']) == ref['buildings'],
            'Source counts differ from the registry')
    report = {'manifestSha256': args.manifest_sha256, 'verifiedAssets': len(chunks) + 1,
              'bytes': ref['bounds']['bytes'] + sum(p['bytes'] for p in index['groups']), 'sourceFiles': len(index['files'])}
    if args.source_root:
        manifest = (args.source_root / 'manifest.json').read_bytes()
        require(hashlib.sha256(manifest).hexdigest() == args.manifest_sha256, 'Source manifest differs from the registry')
        source = {f['path']: f for f in json.loads(manifest)['files']}
        points = args.sample_at or DEFAULT_POINTS
        rng = random.Random(773712)
        checks = {}
        for record in index['files']:
            name, digest, rows, box, part = record
            require(re.fullmatch(r'USBF_x[+-]\d+_y[+-]\d+\.parquet', name), 'Invalid source filename')
            require(source[name]['sha256'] == digest and source[name]['rows'] == rows, f'{name} identity changed')
            if box is not None and any(contains(box, [x, y, x, y]) for x, y in points):
                details = chunks[part][name] if part is not None else [[rows, box]]
                checks[name] = sample_file(args.source_root / name, record, details, rng)
        require(bool(checks), 'No file intersected a sample location. Use --sample-at LONGITUDE LATITUDE.')
        report['geometrySamples'] = checks
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
