"""Native binary header parsers for Aperio SVS (TIFF / BigTIFF) and DICOM-PS3 WSI files.

Pure Python stdlib implementation (no OpenSlide or pydicom required) so header inspection
and pyramid level extraction work immediately on CPU-only environments.
"""

from __future__ import annotations

import re
import struct
from pathlib import Path
from typing import Any, BinaryIO, Dict, List, Optional, Tuple

TIFF_COMPRESSION_NAMES: Dict[int, str] = {
    1: "Uncompressed",
    5: "LZW",
    6: "Old-style JPEG",
    7: "JPEG (DCT)",
    8: "Deflate/ZIP",
    33003: "Aperio JPEG2000 (YCbCr)",
    33005: "Aperio JPEG2000 (RGB)",
    34712: "JPEG2000",
    50001: "WebP",
}

DICOM_TRANSFER_SYNTAXES: Dict[str, str] = {
    "1.2.840.10008.1.2": "Implicit VR Little Endian",
    "1.2.840.10008.1.2.1": "Explicit VR Little Endian",
    "1.2.840.10008.1.2.2": "Explicit VR Big Endian",
    "1.2.840.10008.1.2.4.50": "JPEG Baseline (Process 1)",
    "1.2.840.10008.1.2.4.51": "JPEG Extended (Process 2 & 4)",
    "1.2.840.10008.1.2.4.70": "JPEG Lossless SV1",
    "1.2.840.10008.1.2.4.90": "JPEG 2000 Lossless",
    "1.2.840.10008.1.2.4.91": "JPEG 2000 Lossy",
    "1.2.840.10008.1.2.4.201": "HTJ2K Lossless",
    "1.2.840.10008.1.2.4.202": "HTJ2K Lossless RPCL",
    "1.2.840.10008.1.2.4.203": "HTJ2K Lossy",
    "1.2.840.10008.1.2.5": "RLE Lossless",
}

VL_WSI_SOP_CLASS_UID = "1.2.840.10008.5.1.4.1.1.77.1.6"
EXPLICIT_LONG_VRS = {b"OB", b"OD", b"OF", b"OL", b"OV", b"OW", b"SQ", b"UC", b"UN", b"UR", b"UT"}


def _read_at(fp: BinaryIO, offset: int, size: int) -> bytes:
    fp.seek(offset)
    return fp.read(size)


def _decode_aperio_description(desc: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "aperioVersion": None,
        "appMag": None,
        "mpp": None,
        "stripeWidth": None,
        "stripeHeight": None,
        "filenameTag": None,
        "scannerDate": None,
        "scannerTime": None,
        "roleHint": None,
    }
    if not desc:
        return out

    lines = desc.splitlines()
    first = lines[0].strip() if lines else ""
    if "aperio" in first.lower():
        out["aperioVersion"] = first.split("|")[0].strip()[:120]

    lower = desc.lower()
    if re.search(r"(^|\n|\s)label(\s|$|\d)", lower):
        out["roleHint"] = "label"
    elif re.search(r"(^|\n|\s)macro(\s|$|\d)", lower):
        out["roleHint"] = "macro"
    elif "thumbnail" in lower:
        out["roleHint"] = "thumbnail"

    for token in desc.split("|"):
        if "=" not in token:
            continue
        k, v = token.split("=", 1)
        key = k.strip().lower()
        val = v.strip()
        try:
            if key == "mpp":
                out["mpp"] = float(val)
            elif key == "appmag":
                out["appMag"] = float(val)
            elif key == "stripewidth":
                out["stripeWidth"] = int(float(val))
            elif key == "stripeheight":
                out["stripeHeight"] = int(float(val))
            elif key == "filename":
                out["filenameTag"] = val[:120]
            elif key == "date":
                out["scannerDate"] = val[:40]
            elif key == "time":
                out["scannerTime"] = val[:40]
        except ValueError:
            continue
    return out


def _read_tiff_tag_value(
    fp: BinaryIO,
    endian: str,
    bigtiff: bool,
    tag_type: int,
    count: int,
    value_bytes: bytes,
    file_size: int,
) -> Any:
    type_sizes = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8}
    elem_size = type_sizes.get(tag_type)
    if elem_size is None or count <= 0:
        return None
    total_size = elem_size * count
    inline_cap = 8 if bigtiff else 4
    if total_size <= inline_cap:
        raw = value_bytes[:total_size]
    else:
        offset_fmt = f"{endian}Q" if bigtiff else f"{endian}I"
        offset = struct.unpack(offset_fmt, value_bytes[:inline_cap])[0]
        if offset < 0 or offset >= file_size:
            return None
        read_len = min(total_size, 16384)
        raw = _read_at(fp, offset, read_len)

    if tag_type == 2:  # ASCII
        return raw.split(b"\x00", 1)[0].decode("latin-1", errors="replace").strip()
    if tag_type == 3 and len(raw) >= 2:  # SHORT
        return struct.unpack(f"{endian}H", raw[:2])[0]
    if tag_type == 4 and len(raw) >= 4:  # LONG
        return struct.unpack(f"{endian}I", raw[:4])[0]
    if tag_type == 16 and len(raw) >= 8:  # LONG8
        return struct.unpack(f"{endian}Q", raw[:8])[0]
    if tag_type == 5 and len(raw) >= 8:  # RATIONAL
        num, den = struct.unpack(f"{endian}II", raw[:8])
        return num / den if den else None
    if tag_type == 11 and len(raw) >= 4:  # FLOAT
        return struct.unpack(f"{endian}f", raw[:4])[0]
    if tag_type == 12 and len(raw) >= 8:  # DOUBLE
        return struct.unpack(f"{endian}d", raw[:8])[0]
    return None


def parse_svs_or_tiff_header(path: Path) -> Dict[str, Any]:
    file_size = path.stat().st_size
    warnings: List[str] = []
    if file_size < 16:
        raise ValueError("File too small to be a valid TIFF/SVS image.")

    with path.open("rb") as fp:
        hdr = fp.read(16)
        bom = hdr[:2]
        if bom == b"II":
            endian = "<"
            endian_tag = "le"
        elif bom == b"MM":
            endian = ">"
            endian_tag = "be"
        else:
            raise ValueError("Invalid TIFF byte-order marker (expected 'II' or 'MM').")

        magic = struct.unpack(f"{endian}H", hdr[2:4])[0]
        if magic == 42:
            bigtiff = False
            variant = f"classic_{endian_tag}"
            ifd_offset = struct.unpack(f"{endian}I", hdr[4:8])[0]
        elif magic == 43:
            bigtiff = True
            variant = f"bigtiff_{endian_tag}"
            offset_size, reserved = struct.unpack(f"{endian}HH", hdr[4:8])
            if offset_size != 8 or reserved != 0:
                raise ValueError("Unsupported BigTIFF header offset size.")
            ifd_offset = struct.unpack(f"{endian}Q", hdr[8:16])[0]
        else:
            raise ValueError(f"Invalid TIFF magic number ({magic}); expected 42 or 43.")

        ifds: List[Dict[str, Any]] = []
        visited = set()
        raw_desc_primary: Optional[str] = None
        aperio_meta: Dict[str, Any] = {
            "aperioVersion": None,
            "appMag": None,
            "mpp": None,
            "stripeWidth": None,
            "stripeHeight": None,
            "filenameTag": None,
            "scannerDate": None,
            "scannerTime": None,
        }

        while ifd_offset != 0 and len(ifds) < 64:
            if ifd_offset in visited or ifd_offset >= file_size:
                warnings.append(f"Stopped IFD traversal at invalid/cyclic offset {ifd_offset}.")
                break
            visited.add(ifd_offset)

            if bigtiff:
                cnt_bytes = _read_at(fp, ifd_offset, 8)
                if len(cnt_bytes) < 8:
                    break
                entry_count = struct.unpack(f"{endian}Q", cnt_bytes)[0]
                entry_size = 20
                entries_start = ifd_offset + 8
                next_off_pos = entries_start + entry_count * entry_size
            else:
                cnt_bytes = _read_at(fp, ifd_offset, 2)
                if len(cnt_bytes) < 2:
                    break
                entry_count = struct.unpack(f"{endian}H", cnt_bytes)[0]
                entry_size = 12
                entries_start = ifd_offset + 2
                next_off_pos = entries_start + entry_count * entry_size

            entry_count = min(entry_count, 512)
            tags: Dict[int, Any] = {}
            wanted = {254, 256, 257, 258, 259, 262, 270, 277, 322, 323}

            for i in range(entry_count):
                eb = _read_at(fp, entries_start + i * entry_size, entry_size)
                if len(eb) < entry_size:
                    break
                if bigtiff:
                    tag_id, tag_type, count = struct.unpack(f"{endian}HHQ", eb[:12])
                    val_bytes = eb[12:20]
                else:
                    tag_id, tag_type, count = struct.unpack(f"{endian}HHI", eb[:8])
                    val_bytes = eb[8:12]
                if tag_id in wanted:
                    tags[tag_id] = _read_tiff_tag_value(fp, endian, bigtiff, tag_type, count, val_bytes, file_size)

            desc = str(tags.get(270) or "")
            parsed_desc = _decode_aperio_description(desc)
            if len(ifds) == 0 and desc:
                raw_desc_primary = desc[:2048]
                for k in aperio_meta:
                    if parsed_desc.get(k) is not None:
                        aperio_meta[k] = parsed_desc[k]

            width = int(tags.get(256) or 0)
            height = int(tags.get(257) or 0)
            if width > 0 and height > 0:
                comp_code = int(tags.get(259) or 0) if tags.get(259) is not None else None
                ifds.append(
                    {
                        "width": width,
                        "height": height,
                        "tileWidth": int(tags[322]) if tags.get(322) else None,
                        "tileHeight": int(tags[323]) if tags.get(323) else None,
                        "bitsPerSample": int(tags[258]) if tags.get(258) else None,
                        "samplesPerPixel": int(tags[277]) if tags.get(277) else None,
                        "compression": TIFF_COMPRESSION_NAMES.get(comp_code, f"TIFF #{comp_code}") if comp_code else None,
                        "subfileType": int(tags[254]) if tags.get(254) is not None else 0,
                        "roleHint": parsed_desc.get("roleHint"),
                        "description": desc[:240] if desc else None,
                    }
                )

            next_bytes = _read_at(fp, next_off_pos, 8 if bigtiff else 4)
            if bigtiff and len(next_bytes) == 8:
                ifd_offset = struct.unpack(f"{endian}Q", next_bytes)[0]
            elif not bigtiff and len(next_bytes) == 4:
                ifd_offset = struct.unpack(f"{endian}I", next_bytes)[0]
            else:
                break

        if not ifds:
            raise ValueError("No valid image directories (IFDs) found in TIFF/SVS header.")

        base = ifds[0]
        base_w = base["width"]
        base_h = base["height"]
        base_mpp = aperio_meta["mpp"]
        levels: List[Dict[str, Any]] = []
        pyramid_idx = 0

        for idx, item in enumerate(ifds):
            ds = round(base_w / max(1, item["width"]), 3)
            if idx == 0:
                role = "base"
                lvl_num = 0
                pyramid_idx = 1
            elif item["roleHint"] in {"label", "macro", "thumbnail"}:
                role = item["roleHint"]
                lvl_num = idx
            elif item["subfileType"] & 1:
                role = "pyramid"
                lvl_num = pyramid_idx
                pyramid_idx += 1
            elif item["tileWidth"] is None and item["width"] <= 2048:
                role = "thumbnail" if ds >= 8 else "macro"
                lvl_num = idx
            else:
                role = "pyramid"
                lvl_num = pyramid_idx
                pyramid_idx += 1

            levels.append(
                {
                    "level": lvl_num,
                    "widthPx": item["width"],
                    "heightPx": item["height"],
                    "downsample": ds,
                    "tileWidthPx": item["tileWidth"],
                    "tileHeightPx": item["tileHeight"],
                    "mppX": round(base_mpp * ds, 5) if base_mpp and role in {"base", "pyramid"} else None,
                    "mppY": round(base_mpp * ds, 5) if base_mpp and role in {"base", "pyramid"} else None,
                    "compression": item["compression"],
                    "bitsPerSample": item["bitsPerSample"],
                    "samplesPerPixel": item["samplesPerPixel"],
                    "role": role,
                    "description": item["description"],
                }
            )

        is_svs = path.suffix.lower() == ".svs" or bool(aperio_meta["aperioVersion"])
        fmt = "SVS" if is_svs else ("BIGTIFF" if bigtiff else "TIFF")
        return {
            "headerFormat": fmt,
            "headerParsed": True,
            "widthPx": base_w,
            "heightPx": base_h,
            "micronsPerPixelX": base_mpp,
            "micronsPerPixelY": base_mpp,
            "magnification": aperio_meta["appMag"],
            "pyramidLevels": sum(1 for lv in levels if lv["role"] in {"base", "pyramid"}),
            "colorSpace": "RGB/YCbCr" if (base["samplesPerPixel"] or 0) >= 3 else "Grayscale",
            "vendor": "Leica Aperio (SVS)" if is_svs else "TIFF/BigTIFF",
            "pyramid": levels,
            "svsHeader": {
                "tiffVariant": variant,
                "ifdCount": len(ifds),
                **aperio_meta,
                "rawDescription": raw_desc_primary,
            },
            "dicomHeader": None,
            "warnings": warnings,
        }


def _read_dicom_elements(
    data: bytes,
    start: int,
    end: int,
    endian: str,
    explicit_vr: bool,
    depth: int = 0,
) -> Dict[str, Any]:
    tags: Dict[str, Any] = {}
    pos = start
    if depth > 4:
        return tags

    while pos + 8 <= end:
        group, elem = struct.unpack(f"{endian}HH", data[pos : pos + 4])
        pos += 4
        if group == 0xFFFE:
            # Item / delimiter tags inside sequences
            if pos + 4 > end:
                break
            length = struct.unpack(f"{endian}I", data[pos : pos + 4])[0]
            pos += 4
            if elem == 0xE0DD:
                break
            if length != 0xFFFFFFFF and pos + length <= end:
                pos += length
            continue

        tag_key = f"({group:04X},{elem:04X})"
        if explicit_vr:
            vr = data[pos : pos + 2]
            pos += 2
            if vr in EXPLICIT_LONG_VRS:
                if pos + 6 > end:
                    break
                pos += 2  # reserved
                length = struct.unpack(f"{endian}I", data[pos : pos + 4])[0]
                pos += 4
            else:
                if pos + 2 > end:
                    break
                length = struct.unpack(f"{endian}H", data[pos : pos + 2])[0]
                pos += 2
        else:
            vr = b""
            length = struct.unpack(f"{endian}I", data[pos : pos + 4])[0]
            pos += 4

        # Stop before bulk pixel data (7FE0,0010)
        if group == 0x7FE0 and elem == 0x0010:
            break

        if length == 0xFFFFFFFF:
            # Undefined-length sequence: scan inner tags for PixelMeasures / PixelSpacing
            sub_end = min(end, pos + 65536)
            sub_tags = _read_dicom_elements(data, pos, sub_end, endian, explicit_vr, depth + 1)
            for sk, sv in sub_tags.items():
                if sk in {"(0028,0030)", "(0018,0050)"} and sk not in tags:
                    tags[sk] = sv
            # Find sequence delimitation item (FFFE,E0DD)
            delim = struct.pack(f"{endian}HHI", 0xFFFE, 0xE0DD, 0)
            idx = data.find(delim, pos, end)
            if idx == -1:
                break
            pos = idx + 8
            continue

        if pos + length > end:
            break
        val_raw = data[pos : pos + length]
        pos += length

        if vr == b"SQ":
            sub_tags = _read_dicom_elements(val_raw, 0, len(val_raw), endian, explicit_vr, depth + 1)
            for sk, sv in sub_tags.items():
                if sk in {"(0028,0030)", "(0018,0050)"} and sk not in tags:
                    tags[sk] = sv
            continue

        if vr == b"US" and length >= 2:
            tags[tag_key] = struct.unpack(f"{endian}H", val_raw[:2])[0]
        elif vr == b"UL" and length >= 4:
            tags[tag_key] = struct.unpack(f"{endian}I", val_raw[:4])[0]
        elif vr == b"FL" and length >= 4:
            tags[tag_key] = round(struct.unpack(f"{endian}f", val_raw[:4])[0], 6)
        elif vr == b"FD" and length >= 8:
            tags[tag_key] = round(struct.unpack(f"{endian}d", val_raw[:8])[0], 6)
        elif vr in {b"OB", b"OW", b"OF", b"OD", b"UN"}:
            continue
        else:
            decoded = val_raw.replace(b"\x00", b"").decode("utf-8", errors="replace").strip()
            if decoded and len(decoded) <= 256:
                tags[tag_key] = decoded

    return tags


def parse_dicom_ps3_header(path: Path) -> Dict[str, Any]:
    max_header_bytes = 2 * 1024 * 1024  # Read first 2 MB (never loads full PixelData)
    with path.open("rb") as fp:
        data = fp.read(max_header_bytes)

    if len(data) < 132 or data[128:132] != b"DICM":
        raise ValueError("Missing DICOM-PS3 Part 10 'DICM' preamble at byte offset 128.")

    pos = 132
    meta: Dict[str, Any] = {}
    meta_end = len(data)
    while pos + 8 <= meta_end:
        group, elem = struct.unpack("<HH", data[pos : pos + 4])
        if group != 0x0002:
            break
        pos += 4
        vr = data[pos : pos + 2]
        pos += 2
        if vr in EXPLICIT_LONG_VRS:
            pos += 2
            length = struct.unpack("<I", data[pos : pos + 4])[0]
            pos += 4
        else:
            length = struct.unpack("<H", data[pos : pos + 2])[0]
            pos += 2
        if pos + length > meta_end:
            break
        raw = data[pos : pos + length]
        pos += length
        tag_key = f"({group:04X},{elem:04X})"
        if vr == b"UL" and length >= 4:
            meta[tag_key] = struct.unpack("<I", raw[:4])[0]
        elif vr != b"OB":
            meta[tag_key] = raw.replace(b"\x00", b"").decode("ascii", errors="replace").strip()

    ts_uid = str(meta.get("(0002,0010)") or "1.2.840.10008.1.2.1")
    explicit_vr = ts_uid != "1.2.840.10008.1.2"
    endian = ">" if ts_uid == "1.2.840.10008.1.2.2" else "<"
    dataset = _read_dicom_elements(data, pos, len(data), endian, explicit_vr)
    combined: Dict[str, Any] = {**meta, **dataset}

    def as_int(k: str) -> Optional[int]:
        v = combined.get(k)
        if v is None:
            return None
        try:
            return int(str(v).split("\\")[0].strip())
        except ValueError:
            return None

    def as_float(k: str) -> Optional[float]:
        v = combined.get(k)
        if v is None:
            return None
        try:
            return float(str(v).split("\\")[0].strip())
        except ValueError:
            return None

    sop_uid = str(combined.get("(0008,0016)") or "") or None
    img_type = [t.strip() for t in str(combined.get("(0008,0008)") or "").split("\\") if t.strip()]
    tile_cols = as_int("(0028,0011)")
    tile_rows = as_int("(0028,0010)")
    total_cols = as_int("(0048,0006)") or tile_cols
    total_rows = as_int("(0048,0007)") or tile_rows
    n_frames = as_int("(0028,0008)") or 1
    samples = as_int("(0028,0002)")
    bits_alloc = as_int("(0028,0100)")
    photometric = str(combined.get("(0028,0004)") or "") or None
    ts_name = DICOM_TRANSFER_SYNTAXES.get(ts_uid, f"UID {ts_uid}")

    ps_raw = str(combined.get("(0028,0030)") or "")
    ps_mm: Optional[Tuple[float, float]] = None
    mpp_x: Optional[float] = None
    mpp_y: Optional[float] = None
    if "\\" in ps_raw:
        parts = ps_raw.split("\\")
        try:
            py_mm = float(parts[0].strip())
            px_mm = float(parts[1].strip())
            ps_mm = (py_mm, px_mm)
            mpp_y = round(py_mm * 1000.0, 5)
            mpp_x = round(px_mm * 1000.0, 5)
        except ValueError:
            pass

    vol_w = as_float("(0048,0001)")
    vol_h = as_float("(0048,0002)")
    if mpp_x is None and vol_w and total_cols:
        mpp_x = round((vol_w * 1000.0) / total_cols, 5)
    if mpp_y is None and vol_h and total_rows:
        mpp_y = round((vol_h * 1000.0) / total_rows, 5)

    role = "base"
    if "THUMBNAIL" in img_type:
        role = "thumbnail"
    elif "LABEL" in img_type:
        role = "label"
    elif "OVERVIEW" in img_type:
        role = "overview"

    levels: List[Dict[str, Any]] = []
    if total_cols and total_rows:
        levels.append(
            {
                "level": 0,
                "widthPx": total_cols,
                "heightPx": total_rows,
                "downsample": 1.0,
                "tileWidthPx": tile_cols,
                "tileHeightPx": tile_rows,
                "mppX": mpp_x,
                "mppY": mpp_y,
                "compression": ts_name,
                "bitsPerSample": bits_alloc,
                "samplesPerPixel": samples,
                "role": role,
                "description": f"{n_frames} frame(s) · {', '.join(img_type) or 'VOLUME'}",
            }
        )

    str_tags = {k: str(v) for k, v in combined.items() if k not in {"(0010,0010)", "(0010,0020)"}}
    if "(0010,0010)" in combined:
        str_tags["(0010,0010)"] = "[REDACTED]"
    if "(0010,0020)" in combined:
        str_tags["(0010,0020)"] = "[REDACTED]"

    warnings: List[str] = []
    if sop_uid and sop_uid != VL_WSI_SOP_CLASS_UID:
        warnings.append(f"SOPClassUID {sop_uid} is not VL Whole Slide Microscopy Image ({VL_WSI_SOP_CLASS_UID}).")
    if len(levels) == 1 and role == "base":
        warnings.append("Single DICOM series level parsed; supply sibling series files to assemble full multi-resolution pyramid.")

    mag_est: Optional[float] = None
    if mpp_x and mpp_x > 0:
        mag_est = round(10.0 / mpp_x, 1)  # Standard 0.25 um/px ≈ 40x, 0.50 um/px ≈ 20x

    return {
        "headerFormat": "DICOM-PS3",
        "headerParsed": True,
        "widthPx": total_cols,
        "heightPx": total_rows,
        "micronsPerPixelX": mpp_x,
        "micronsPerPixelY": mpp_y,
        "magnification": mag_est,
        "pyramidLevels": len(levels) if levels else None,
        "colorSpace": photometric or "RGB",
        "vendor": str(combined.get("(0008,0070)") or "DICOM-PS3 Scanner"),
        "pyramid": levels,
        "svsHeader": None,
        "dicomHeader": {
            "sopClassUid": sop_uid,
            "transferSyntaxUid": ts_uid,
            "transferSyntaxName": ts_name,
            "modality": str(combined.get("(0008,0060)") or "") or None,
            "imageType": img_type,
            "manufacturer": str(combined.get("(0008,0070)") or "") or None,
            "modelName": str(combined.get("(0008,1090)") or "") or None,
            "photometricInterpretation": photometric,
            "samplesPerPixel": samples,
            "numberOfFrames": n_frames,
            "tileColumns": tile_cols,
            "tileRows": tile_rows,
            "totalPixelMatrixColumns": total_cols,
            "totalPixelMatrixRows": total_rows,
            "pixelSpacingMm": list(ps_mm) if ps_mm else None,
            "imagedVolumeWidthMm": vol_w,
            "imagedVolumeHeightMm": vol_h,
            "studyInstanceUid": str(combined.get("(0020,000D)") or "") or None,
            "seriesInstanceUid": str(combined.get("(0020,000E)") or "") or None,
            "isWholeSlideMicroscopy": sop_uid == VL_WSI_SOP_CLASS_UID,
            "tags": str_tags,
        },
        "warnings": warnings,
    }


def inspect_wsi_header(path: Path) -> Dict[str, Any]:
    """Auto-detect and parse Aperio SVS/TIFF/BigTIFF or DICOM-PS3 WSI header."""
    with path.open("rb") as fp:
        head = fp.read(136)

    if len(head) >= 132 and head[128:132] == b"DICM":
        return parse_dicom_ps3_header(path)
    if len(head) >= 4 and head[:2] in {b"II", b"MM"}:
        return parse_svs_or_tiff_header(path)
    raise ValueError(f"Unrecognized WSI binary header for '{path.name}' (expected DICOM-PS3 DICM or TIFF/SVS).")
