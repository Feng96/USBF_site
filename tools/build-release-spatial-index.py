"""Build checksum-bound spatial metadata for an independently published USBF original release."""
import argparse
import base64
import hashlib
import importlib.util
import json
from pathlib import Path
import re

spec = importlib.util.spec_from_file_location("original_groups", Path(__file__).with_name("build-original-rowgroup-index.py"))
groups = importlib.util.module_from_spec(spec)
spec.loader.exec_module(groups)


def encoded(value):
    return (json.dumps(value, allow_nan=False, separators=(",", ":")) + "\n").encode()


def write_asset(output, label, value):
    data = encoded(value)
    digest = hashlib.sha256(data).hexdigest()
    name = f"{label}-{digest[:16]}.json"
    (output / name).write_bytes(data)
    return {"url": "data/releases/spatial/" + name, "sha256": digest, "bytes": len(data)}


def occupancy(db, source, tile):
    """A conservative footprint-occupancy grid for every physical row group."""
    import numpy as np
    if groups.file_hash(source) != tile["sha256"]:
        raise ValueError("The source geometry no longer matches its publication.")
    columns = {r[0]: r[1] for r in db.execute("DESCRIBE SELECT * FROM read_parquet(?)", [str(source)]).fetchall()}
    g = '"geometry"' if str(columns["geometry"]).startswith("GEOMETRY") else 'ST_GeomFromWKB("geometry")'
    sql = ("SELECT ST_XMin(g) xmin, ST_YMin(g) ymin, ST_XMax(g) xmax, ST_YMax(g) ymax FROM "
           "(SELECT " + g + " g,file_row_number n FROM read_parquet(?,file_row_number=true)) ORDER BY n")
    batch = db.execute(sql, [str(source)]).fetchnumpy()
    values = np.column_stack([np.ma.filled(batch[k], np.nan) for k in ("xmin", "ymin", "xmax", "ymax")])
    if len(values) != tile["rows"]:
        raise ValueError("Source row count changed.")
    result = []
    for start, end in groups.physical_groups(db, source, tile["rows"]):
        b = values[start:end]
        box = [float(b[:, 0].min()), float(b[:, 1].min()), float(b[:, 2].max()), float(b[:, 3].max())]
        if not np.isfinite(b).all() or not groups.valid_box(box) or box[2] <= box[0] or box[3] <= box[1]:
            result.append([end, None, None])
            continue
        scale = np.array([128/(box[2]-box[0]), 128/(box[3]-box[1])])
        origin = np.array(box[:2])
        low = np.clip(np.floor((b[:, :2]-origin)*scale-1e-8), 0, 127).astype(np.int32)
        high = np.clip(np.floor((b[:, 2:]-origin)*scale+1e-8), 0, 127).astype(np.int32) + 1
        diff = np.zeros((129, 129), dtype=np.int64)
        # Difference accumulation covers every cell touched by a full feature
        # bounding box, including features crossing multiple grid cells.
        np.add.at(diff, (low[:, 1], low[:, 0]), 1)
        np.add.at(diff, (high[:, 1], low[:, 0]), -1)
        np.add.at(diff, (low[:, 1], high[:, 0]), -1)
        np.add.at(diff, (high[:, 1], high[:, 0]), 1)
        covered = diff.cumsum(axis=0).cumsum(axis=1)[:128, :128] > 0
        bits = np.packbits(covered, bitorder="little").tobytes()
        result.append([end, box, base64.b64encode(bits).decode("ascii")])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--reuse", required=True, type=Path, help="Previously certified row-group index")
    parser.add_argument("--reuse-sha256", required=True)
    parser.add_argument("--work", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--extension", required=True, type=Path)
    parser.add_argument("--coverage", action="store_true", help="Include physical-group occupancy for large updated shards")
    args = parser.parse_args()
    raw = (args.root / "manifest.json").read_bytes()
    manifest_hash = hashlib.sha256(raw).hexdigest()
    manifest = json.loads(raw)
    previous = args.reuse.read_bytes()
    if hashlib.sha256(previous).hexdigest() != args.reuse_sha256:
        raise ValueError("The prior verified index checksum changed.")
    if manifest["release"] != "USBF_v1" or manifest["crs"] != "EPSG:4326":
        raise ValueError("This index requires a USBF geographic source manifest.")
    old = {f["path"]: f for f in json.loads(previous)["files"]}
    tiles = [f for f in manifest["files"] if re.fullmatch(r"USBF_x[+-]\d+_y[+-]\d+\.parquet", f["path"])]
    if len(tiles) != manifest["tiles"] or len({f["path"] for f in tiles}) != len(tiles):
        raise ValueError("The publication does not contain the declared number of distinct shards.")
    args.output.mkdir(parents=True, exist_ok=True)
    parts = args.work / ("verified-" + manifest_hash[:16])
    parts.mkdir(parents=True, exist_ok=True)
    runtime = groups.Runtime(args.work, extension_path=args.extension, threads=2, memory_limit="2GB", allow_install=False)
    receipts, multi, records = [], {}, []
    reused = 0
    with runtime.connection() as db:
        for i, tile in enumerate(tiles):
            name, rows, sha = tile["path"], tile["rows"], tile["sha256"]
            source = args.root / name
            if source.stat().st_size != tile["bytes"]:
                raise ValueError("Source size changed: " + name)
            prior = old.get(name)
            checkpoint = parts / (sha + ".json")
            if prior and prior["sha256"] == sha and prior["rows"] == rows:
                items = groups.validate_groups(prior["rowGroups"], rows, prior["geometry_bbox"])
                reused += 1
            elif checkpoint.is_file():
                items = groups.validate_groups(json.loads(checkpoint.read_bytes()), rows, None)
            else:
                # Verify the full file hash and every physical-row geometry. Smaller
                # intervals keep disjoint neighborhoods in one Parquet group separable.
                items = groups.index_groups(db, source, tile, {}, small_threshold=-1, max_group_rows=4096)
                pending = checkpoint.with_suffix(".tmp")
                pending.write_bytes(encoded(items))
                pending.replace(checkpoint)
            boxes = [g["geometry_bbox"] if g["geometry_bounds_complete"] else None for g in items]
            complete = boxes and all(box is not None for box in boxes)
            box = [min(b[0] for b in boxes), min(b[1] for b in boxes),
                   max(b[2] for b in boxes), max(b[3] for b in boxes)] if complete else None
            record = [name, sha, rows, box, None]
            records.append(record)
            if len(items) > 1:
                spans = [[g["rowEnd"], b] for g, b in zip(items, boxes)]
                if args.coverage and tile["bytes"] > 8*1024*1024 and (not prior or prior["sha256"] != sha):
                    mask_file = parts / (sha + ".mask.json")
                    if not mask_file.exists():
                        masks = occupancy(db, source, tile)
                        pending = mask_file.with_suffix(".tmp")
                        pending.write_bytes(encoded(masks))
                        pending.replace(mask_file)
                    multi[name] = {"ranges": spans, "occupancy": json.loads(mask_file.read_bytes())}
                else:
                    multi[name] = spans
            if i % 250 == 0:
                print(f"Verified {i+1}/{len(tiles)}", flush=True)
    # Only the bounds table is needed to plan a study area. A reader downloads
    # group metadata for intersecting shards from geographically nearby batches.
    batch, size = {}, 0
    by_name = {r[0]: r for r in records}
    def flush():
        if not batch:
            return
        ref = write_asset(args.output, "groups", {"schema": 1, "sourceManifestSha256": manifest_hash, "files": batch})
        for name in batch:
            by_name[name][4] = len(receipts)
        receipts.append(ref)
    for name, spans in sorted(multi.items()):
        count = len(encoded(spans))
        if batch and size + count > 100000:
            flush()
            batch, size = {}, 0
        batch[name] = spans
        size += count
    flush()
    descriptor = write_asset(args.output, "bounds", {"schema": 1, "sourceManifestSha256": manifest_hash,
                              "crs": "EPSG:4326", "files": records, "groups": receipts})
    result = {"updated": manifest["updated_utc"], "buildings": manifest["buildings"], "tiles": manifest["tiles"],
              "sourceManifestSha256": manifest_hash, "bounds": descriptor}
    (args.work / "published-index-entry.json").write_bytes(encoded(result))
    print(json.dumps({"entry": result, "reused": reused, "rebuilt": len(tiles) - reused,
                      "groupParts": len(receipts), "groupBytes": sum(r["bytes"] for r in receipts)}), flush=True)


if __name__ == "__main__":
    main()
