import type { DicomWsiHeaderInfo, PyramidLevelInfo, SvsHeaderInfo } from '../types/research';

export interface ParsedWsiHeader {
  headerFormat: 'SVS' | 'DICOM-PS3' | 'TIFF' | 'BIGTIFF' | 'UNKNOWN';
  headerParsed: boolean;
  widthPx: number | null;
  heightPx: number | null;
  micronsPerPixelX: number | null;
  micronsPerPixelY: number | null;
  magnification: number | null;
  pyramidLevels: number | null;
  colorSpace: string | null;
  vendor: string | null;
  pyramid: PyramidLevelInfo[];
  svsHeader: SvsHeaderInfo | null;
  dicomHeader: DicomWsiHeaderInfo | null;
  warnings: string[];
}

const TIFF_COMPRESSION_NAMES: Record<number, string> = {
  1: 'Uncompressed',
  5: 'LZW',
  6: 'Old-style JPEG',
  7: 'JPEG (DCT)',
  8: 'Deflate/ZIP',
  33003: 'Aperio JPEG2000 (YCbCr)',
  33005: 'Aperio JPEG2000 (RGB)',
  34712: 'JPEG2000',
  50001: 'WebP',
};

const DICOM_TRANSFER_SYNTAXES: Record<string, string> = {
  '1.2.840.10008.1.2': 'Implicit VR Little Endian',
  '1.2.840.10008.1.2.1': 'Explicit VR Little Endian',
  '1.2.840.10008.1.2.2': 'Explicit VR Big Endian',
  '1.2.840.10008.1.2.4.50': 'JPEG Baseline (Process 1)',
  '1.2.840.10008.1.2.4.51': 'JPEG Extended (Process 2 & 4)',
  '1.2.840.10008.1.2.4.70': 'JPEG Lossless SV1',
  '1.2.840.10008.1.2.4.90': 'JPEG 2000 Lossless',
  '1.2.840.10008.1.2.4.91': 'JPEG 2000 Lossy',
  '1.2.840.10008.1.2.4.201': 'HTJ2K Lossless',
  '1.2.840.10008.1.2.4.202': 'HTJ2K Lossless RPCL',
  '1.2.840.10008.1.2.4.203': 'HTJ2K Lossy',
  '1.2.840.10008.1.2.5': 'RLE Lossless',
};

const VL_WSI_SOP_CLASS_UID = '1.2.840.10008.5.1.4.1.1.77.1.6';
const EXPLICIT_LONG_VRS = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT']);

function readAscii(view: DataView, offset: number, length: number): string {
  const end = Math.min(view.byteLength, offset + length);
  let out = '';
  for (let i = offset; i < end; i++) {
    const code = view.getUint8(i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out.trim();
}

function decodeAperioDesc(desc: string): {
  aperioVersion: string | null;
  appMag: number | null;
  mpp: number | null;
  stripeWidth: number | null;
  stripeHeight: number | null;
  filenameTag: string | null;
  scannerDate: string | null;
  scannerTime: string | null;
  roleHint: 'label' | 'macro' | 'thumbnail' | null;
} {
  const res = {
    aperioVersion: null as string | null,
    appMag: null as number | null,
    mpp: null as number | null,
    stripeWidth: null as number | null,
    stripeHeight: null as number | null,
    filenameTag: null as string | null,
    scannerDate: null as string | null,
    scannerTime: null as string | null,
    roleHint: null as 'label' | 'macro' | 'thumbnail' | null,
  };
  if (!desc) return res;
  const first = desc.split(/\r?\n/)[0]?.trim() ?? '';
  if (/aperio/i.test(first)) {
    res.aperioVersion = first.split('|')[0].trim().slice(0, 120);
  }
  const lower = desc.toLowerCase();
  if (/(^|\n|\s)label(\s|$|\d)/.test(lower)) res.roleHint = 'label';
  else if (/(^|\n|\s)macro(\s|$|\d)/.test(lower)) res.roleHint = 'macro';
  else if (lower.includes('thumbnail')) res.roleHint = 'thumbnail';

  for (const token of desc.split('|')) {
    const eq = token.indexOf('=');
    if (eq === -1) continue;
    const key = token.slice(0, eq).trim().toLowerCase();
    const val = token.slice(eq + 1).trim();
    const num = Number(val);
    if (key === 'mpp' && Number.isFinite(num)) res.mpp = num;
    else if (key === 'appmag' && Number.isFinite(num)) res.appMag = num;
    else if (key === 'stripewidth' && Number.isFinite(num)) res.stripeWidth = Math.round(num);
    else if (key === 'stripeheight' && Number.isFinite(num)) res.stripeHeight = Math.round(num);
    else if (key === 'filename') res.filenameTag = val.slice(0, 120);
    else if (key === 'date') res.scannerDate = val.slice(0, 40);
    else if (key === 'time') res.scannerTime = val.slice(0, 40);
  }
  return res;
}

function readBigUint64(view: DataView, offset: number, littleEndian: boolean): number {
  const lo = view.getUint32(littleEndian ? offset : offset + 4, littleEndian);
  const hi = view.getUint32(littleEndian ? offset + 4 : offset, littleEndian);
  return hi * 0x100000000 + lo;
}

function readTiffValue(
  view: DataView,
  le: boolean,
  bigtiff: boolean,
  tagType: number,
  count: number,
  valueOffsetPos: number
): string | number | null {
  const sizes: Record<number, number> = {
    1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8,
  };
  const elemSize = sizes[tagType];
  if (!elemSize || count <= 0) return null;
  const totalBytes = elemSize * count;
  const inlineCap = bigtiff ? 8 : 4;
  let dataPos = valueOffsetPos;
  if (totalBytes > inlineCap) {
    dataPos = bigtiff ? readBigUint64(view, valueOffsetPos, le) : view.getUint32(valueOffsetPos, le);
  }
  if (dataPos < 0 || dataPos + Math.min(totalBytes, 1) > view.byteLength) return null;

  if (tagType === 2) return readAscii(view, dataPos, Math.min(totalBytes, 8192));
  if (tagType === 3 && dataPos + 2 <= view.byteLength) return view.getUint16(dataPos, le);
  if (tagType === 4 && dataPos + 4 <= view.byteLength) return view.getUint32(dataPos, le);
  if (tagType === 16 && dataPos + 8 <= view.byteLength) return readBigUint64(view, dataPos, le);
  if (tagType === 5 && dataPos + 8 <= view.byteLength) {
    const num = view.getUint32(dataPos, le);
    const den = view.getUint32(dataPos + 4, le);
    return den !== 0 ? num / den : null;
  }
  if (tagType === 11 && dataPos + 4 <= view.byteLength) return view.getFloat32(dataPos, le);
  if (tagType === 12 && dataPos + 8 <= view.byteLength) return view.getFloat64(dataPos, le);
  return null;
}

export function parseSvsOrTiffBuffer(bytes: ArrayBuffer | Uint8Array, filename = ''): ParsedWsiHeader {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (view.byteLength < 16) {
    throw new Error('Buffer too small for TIFF/SVS header.');
  }
  const b0 = view.getUint8(0);
  const b1 = view.getUint8(1);
  if (!(b0 === 0x49 && b1 === 0x49) && !(b0 === 0x4d && b1 === 0x4d)) {
    throw new Error('Invalid TIFF byte-order marker (expected II or MM).');
  }
  const le = b0 === 0x49;
  const magic = view.getUint16(2, le);
  let bigtiff = false;
  let ifdOffset = 0;
  let variant: SvsHeaderInfo['tiffVariant'] = le ? 'classic_le' : 'classic_be';

  if (magic === 42) {
    ifdOffset = view.getUint32(4, le);
  } else if (magic === 43) {
    bigtiff = true;
    variant = le ? 'bigtiff_le' : 'bigtiff_be';
    const offsetSize = view.getUint16(4, le);
    if (offsetSize !== 8) throw new Error('Unsupported BigTIFF offset size.');
    ifdOffset = readBigUint64(view, 8, le);
  } else {
    throw new Error(`Invalid TIFF magic number (${magic}).`);
  }

  const warnings: string[] = [];
  const wanted = new Set([254, 256, 257, 258, 259, 262, 270, 277, 322, 323]);
  const visited = new Set<number>();
  const rawIfds: Array<{
    width: number;
    height: number;
    tileWidth: number | null;
    tileHeight: number | null;
    bitsPerSample: number | null;
    samplesPerPixel: number | null;
    compression: string | null;
    subfileType: number;
    roleHint: 'label' | 'macro' | 'thumbnail' | null;
    description: string | null;
  }> = [];

  const aperioMeta: Omit<SvsHeaderInfo, 'tiffVariant' | 'ifdCount'> = {
    appMag: null,
    mpp: null,
    stripeWidth: null,
    stripeHeight: null,
    filenameTag: null,
    scannerDate: null,
    scannerTime: null,
    aperioVersion: null,
    rawDescription: null,
  };

  while (ifdOffset !== 0 && rawIfds.length < 64) {
    if (visited.has(ifdOffset) || ifdOffset >= view.byteLength) {
      warnings.push(`Stopped IFD traversal at offset ${ifdOffset}.`);
      break;
    }
    visited.add(ifdOffset);

    let entryCount = 0;
    let entriesStart = 0;
    let entrySize = 12;
    if (bigtiff) {
      if (ifdOffset + 8 > view.byteLength) break;
      entryCount = Math.min(512, readBigUint64(view, ifdOffset, le));
      entriesStart = ifdOffset + 8;
      entrySize = 20;
    } else {
      if (ifdOffset + 2 > view.byteLength) break;
      entryCount = Math.min(512, view.getUint16(ifdOffset, le));
      entriesStart = ifdOffset + 2;
      entrySize = 12;
    }

    const tags = new Map<number, string | number | null>();
    for (let i = 0; i < entryCount; i++) {
      const ePos = entriesStart + i * entrySize;
      if (ePos + entrySize > view.byteLength) break;
      const tagId = view.getUint16(ePos, le);
      const tagType = view.getUint16(ePos + 2, le);
      const count = bigtiff ? readBigUint64(view, ePos + 4, le) : view.getUint32(ePos + 4, le);
      const valPos = bigtiff ? ePos + 12 : ePos + 8;
      if (wanted.has(tagId)) {
        tags.set(tagId, readTiffValue(view, le, bigtiff, tagType, count, valPos));
      }
    }

    const desc = String(tags.get(270) ?? '');
    const decoded = decodeAperioDesc(desc);
    if (rawIfds.length === 0 && desc) {
      aperioMeta.rawDescription = desc.slice(0, 2048);
      aperioMeta.aperioVersion = decoded.aperioVersion;
      aperioMeta.appMag = decoded.appMag;
      aperioMeta.mpp = decoded.mpp;
      aperioMeta.stripeWidth = decoded.stripeWidth;
      aperioMeta.stripeHeight = decoded.stripeHeight;
      aperioMeta.filenameTag = decoded.filenameTag;
      aperioMeta.scannerDate = decoded.scannerDate;
      aperioMeta.scannerTime = decoded.scannerTime;
    }

    const width = Number(tags.get(256) ?? 0);
    const height = Number(tags.get(257) ?? 0);
    if (width > 0 && height > 0) {
      const compCode = tags.get(259) !== undefined && tags.get(259) !== null ? Number(tags.get(259)) : null;
      rawIfds.push({
        width,
        height,
        tileWidth: tags.get(322) ? Number(tags.get(322)) : null,
        tileHeight: tags.get(323) ? Number(tags.get(323)) : null,
        bitsPerSample: tags.get(258) ? Number(tags.get(258)) : null,
        samplesPerPixel: tags.get(277) ? Number(tags.get(277)) : null,
        compression: compCode !== null ? (TIFF_COMPRESSION_NAMES[compCode] ?? `TIFF #${compCode}`) : null,
        subfileType: Number(tags.get(254) ?? 0),
        roleHint: decoded.roleHint,
        description: desc ? desc.slice(0, 240) : null,
      });
    }

    const nextPos = entriesStart + entryCount * entrySize;
    if (bigtiff && nextPos + 8 <= view.byteLength) {
      ifdOffset = readBigUint64(view, nextPos, le);
    } else if (!bigtiff && nextPos + 4 <= view.byteLength) {
      ifdOffset = view.getUint32(nextPos, le);
    } else {
      break;
    }
  }

  if (rawIfds.length === 0) {
    throw new Error('No valid image directories (IFDs) found in TIFF/SVS file.');
  }

  const base = rawIfds[0];
  let pyramidIdx = 1;
  const pyramid: PyramidLevelInfo[] = rawIfds.map((item, idx) => {
    const ds = Number((base.width / Math.max(1, item.width)).toFixed(3));
    let role: PyramidLevelInfo['role'] = 'pyramid';
    let level = pyramidIdx;
    if (idx === 0) {
      role = 'base';
      level = 0;
    } else if (item.roleHint) {
      role = item.roleHint;
      level = idx;
    } else if ((item.subfileType & 1) !== 0) {
      role = 'pyramid';
      level = pyramidIdx++;
    } else if (item.tileWidth === null && item.width <= 2048) {
      role = ds >= 8 ? 'thumbnail' : 'macro';
      level = idx;
    } else {
      role = 'pyramid';
      level = pyramidIdx++;
    }
    return {
      level,
      widthPx: item.width,
      heightPx: item.height,
      downsample: ds,
      tileWidthPx: item.tileWidth,
      tileHeightPx: item.tileHeight,
      mppX: aperioMeta.mpp && (role === 'base' || role === 'pyramid') ? Number((aperioMeta.mpp * ds).toFixed(5)) : null,
      mppY: aperioMeta.mpp && (role === 'base' || role === 'pyramid') ? Number((aperioMeta.mpp * ds).toFixed(5)) : null,
      compression: item.compression,
      bitsPerSample: item.bitsPerSample,
      samplesPerPixel: item.samplesPerPixel,
      role,
      description: item.description,
    };
  });

  const isSvs = filename.toLowerCase().endsWith('.svs') || Boolean(aperioMeta.aperioVersion);
  const headerFormat: ParsedWsiHeader['headerFormat'] = isSvs ? 'SVS' : bigtiff ? 'BIGTIFF' : 'TIFF';

  return {
    headerFormat,
    headerParsed: true,
    widthPx: base.width,
    heightPx: base.height,
    micronsPerPixelX: aperioMeta.mpp,
    micronsPerPixelY: aperioMeta.mpp,
    magnification: aperioMeta.appMag,
    pyramidLevels: pyramid.filter((p) => p.role === 'base' || p.role === 'pyramid').length,
    colorSpace: (base.samplesPerPixel ?? 0) >= 3 ? 'RGB/YCbCr' : 'Grayscale',
    vendor: isSvs ? 'Leica Aperio (SVS)' : 'TIFF/BigTIFF',
    pyramid,
    svsHeader: {
      tiffVariant: variant,
      ifdCount: rawIfds.length,
      ...aperioMeta,
    },
    dicomHeader: null,
    warnings,
  };
}

function readDicomTags(
  view: DataView,
  start: number,
  end: number,
  le: boolean,
  explicitVr: boolean,
  depth = 0
): Record<string, string | number> {
  const tags: Record<string, string | number> = {};
  if (depth > 4) return tags;
  let pos = start;

  while (pos + 8 <= end) {
    const group = view.getUint16(pos, le);
    const elem = view.getUint16(pos + 2, le);
    pos += 4;
    if (group === 0xfffe) {
      if (pos + 4 > end) break;
      const len = view.getUint32(pos, le);
      pos += 4;
      if (elem === 0xe0dd) break;
      if (len !== 0xffffffff && pos + len <= end) pos += len;
      continue;
    }

    const key = `(${group.toString(16).toUpperCase().padStart(4, '0')},${elem.toString(16).toUpperCase().padStart(4, '0')})`;
    let vr = '';
    let length = 0;

    if (explicitVr) {
      vr = String.fromCharCode(view.getUint8(pos), view.getUint8(pos + 1));
      pos += 2;
      if (EXPLICIT_LONG_VRS.has(vr)) {
        if (pos + 6 > end) break;
        pos += 2;
        length = view.getUint32(pos, le);
        pos += 4;
      } else {
        if (pos + 2 > end) break;
        length = view.getUint16(pos, le);
        pos += 2;
      }
    } else {
      length = view.getUint32(pos, le);
      pos += 4;
    }

    if (group === 0x7fe0 && elem === 0x0010) break;

    if (length === 0xffffffff) {
      const subEnd = Math.min(end, pos + 65536);
      const sub = readDicomTags(view, pos, subEnd, le, explicitVr, depth + 1);
      if (sub['(0028,0030)'] !== undefined && tags['(0028,0030)'] === undefined) {
        tags['(0028,0030)'] = sub['(0028,0030)'];
      }
      // Scan forward for sequence delimitation (FFFE,E0DD)
      let found = -1;
      for (let scan = pos; scan + 8 <= end; scan += 2) {
        if (view.getUint16(scan, le) === 0xfffe && view.getUint16(scan + 2, le) === 0xe0dd) {
          found = scan;
          break;
        }
      }
      if (found === -1) break;
      pos = found + 8;
      continue;
    }

    if (pos + length > end) break;
    const valPos = pos;
    pos += length;

    if (vr === 'SQ') {
      const sub = readDicomTags(view, valPos, valPos + length, le, explicitVr, depth + 1);
      if (sub['(0028,0030)'] !== undefined && tags['(0028,0030)'] === undefined) {
        tags['(0028,0030)'] = sub['(0028,0030)'];
      }
      continue;
    }

    if (vr === 'US' && length >= 2) tags[key] = view.getUint16(valPos, le);
    else if (vr === 'UL' && length >= 4) tags[key] = view.getUint32(valPos, le);
    else if (vr === 'FL' && length >= 4) tags[key] = Number(view.getFloat32(valPos, le).toFixed(6));
    else if (vr === 'FD' && length >= 8) tags[key] = Number(view.getFloat64(valPos, le).toFixed(6));
    else if (vr === 'OB' || vr === 'OW' || vr === 'OF' || vr === 'OD' || vr === 'UN') continue;
    else {
      const str = readAscii(view, valPos, Math.min(length, 256));
      if (str) tags[key] = str;
    }
  }
  return tags;
}

export function parseDicomPs3Buffer(bytes: ArrayBuffer | Uint8Array): ParsedWsiHeader {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (view.byteLength < 132 || readAscii(view, 128, 4) !== 'DICM') {
    throw new Error("Missing DICOM-PS3 Part 10 'DICM' preamble at byte offset 128.");
  }

  let pos = 132;
  const meta: Record<string, string | number> = {};
  while (pos + 8 <= view.byteLength) {
    const group = view.getUint16(pos, true);
    const elem = view.getUint16(pos + 2, true);
    if (group !== 0x0002) break;
    pos += 4;
    const vr = String.fromCharCode(view.getUint8(pos), view.getUint8(pos + 1));
    pos += 2;
    let length = 0;
    if (EXPLICIT_LONG_VRS.has(vr)) {
      pos += 2;
      length = view.getUint32(pos, true);
      pos += 4;
    } else {
      length = view.getUint16(pos, true);
      pos += 2;
    }
    if (pos + length > view.byteLength) break;
    const key = `(${group.toString(16).toUpperCase().padStart(4, '0')},${elem.toString(16).toUpperCase().padStart(4, '0')})`;
    if (vr === 'UL' && length >= 4) meta[key] = view.getUint32(pos, true);
    else if (vr !== 'OB') meta[key] = readAscii(view, pos, length);
    pos += length;
  }

  const tsUid = String(meta['(0002,0010)'] ?? '1.2.840.10008.1.2.1');
  const explicitVr = tsUid !== '1.2.840.10008.1.2';
  const le = tsUid !== '1.2.840.10008.1.2.2';
  const dataset = readDicomTags(view, pos, view.byteLength, le, explicitVr);
  const combined: Record<string, string | number> = { ...meta, ...dataset };

  const asInt = (k: string): number | null => {
    const v = combined[k];
    if (v === undefined) return null;
    const n = Number(String(v).split('\\')[0].trim());
    return Number.isFinite(n) ? Math.round(n) : null;
  };
  const asFloat = (k: string): number | null => {
    const v = combined[k];
    if (v === undefined) return null;
    const n = Number(String(v).split('\\')[0].trim());
    return Number.isFinite(n) ? n : null;
  };

  const sopUid = combined['(0008,0016)'] ? String(combined['(0008,0016)']) : null;
  const imageType = String(combined['(0008,0008)'] ?? '')
    .split('\\')
    .map((s) => s.trim())
    .filter(Boolean);
  const tileCols = asInt('(0028,0011)');
  const tileRows = asInt('(0028,0010)');
  const totalCols = asInt('(0048,0006)') ?? tileCols;
  const totalRows = asInt('(0048,0007)') ?? tileRows;
  const nFrames = asInt('(0028,0008)') ?? 1;
  const samples = asInt('(0028,0002)');
  const bitsAlloc = asInt('(0028,0100)');
  const photometric = combined['(0028,0004)'] ? String(combined['(0028,0004)']) : null;
  const tsName = DICOM_TRANSFER_SYNTAXES[tsUid] ?? `UID ${tsUid}`;

  let pixelSpacingMm: [number, number] | null = null;
  let mppX: number | null = null;
  let mppY: number | null = null;
  const psRaw = String(combined['(0028,0030)'] ?? '');
  if (psRaw.includes('\\')) {
    const [rStr, cStr] = psRaw.split('\\');
    const pyMm = Number(rStr.trim());
    const pxMm = Number(cStr.trim());
    if (Number.isFinite(pyMm) && Number.isFinite(pxMm) && pyMm > 0 && pxMm > 0) {
      pixelSpacingMm = [pyMm, pxMm];
      mppY = Number((pyMm * 1000).toFixed(5));
      mppX = Number((pxMm * 1000).toFixed(5));
    }
  }
  const volW = asFloat('(0048,0001)');
  const volH = asFloat('(0048,0002)');
  if (mppX === null && volW && totalCols) mppX = Number(((volW * 1000) / totalCols).toFixed(5));
  if (mppY === null && volH && totalRows) mppY = Number(((volH * 1000) / totalRows).toFixed(5));

  let role: PyramidLevelInfo['role'] = 'base';
  if (imageType.includes('THUMBNAIL')) role = 'thumbnail';
  else if (imageType.includes('LABEL')) role = 'label';
  else if (imageType.includes('OVERVIEW')) role = 'overview';

  const pyramid: PyramidLevelInfo[] =
    totalCols && totalRows
      ? [
          {
            level: 0,
            widthPx: totalCols,
            heightPx: totalRows,
            downsample: 1,
            tileWidthPx: tileCols,
            tileHeightPx: tileRows,
            mppX,
            mppY,
            compression: tsName,
            bitsPerSample: bitsAlloc,
            samplesPerPixel: samples,
            role,
            description: `${nFrames} frame(s) · ${imageType.join(', ') || 'VOLUME'}`,
          },
        ]
      : [];

  const strTags: Record<string, string> = {};
  for (const [k, v] of Object.entries(combined)) {
    strTags[k] = k === '(0010,0010)' || k === '(0010,0020)' ? '[REDACTED]' : String(v);
  }

  const warnings: string[] = [];
  if (sopUid && sopUid !== VL_WSI_SOP_CLASS_UID) {
    warnings.push(`SOPClassUID ${sopUid} is not VL Whole Slide Microscopy Image (${VL_WSI_SOP_CLASS_UID}).`);
  }
  if (pyramid.length === 1 && role === 'base') {
    warnings.push('Single DICOM level parsed; attach sibling pyramid series files for full multi-resolution hierarchy.');
  }

  return {
    headerFormat: 'DICOM-PS3',
    headerParsed: true,
    widthPx: totalCols,
    heightPx: totalRows,
    micronsPerPixelX: mppX,
    micronsPerPixelY: mppY,
    magnification: mppX && mppX > 0 ? Number((10 / mppX).toFixed(1)) : null,
    pyramidLevels: pyramid.length > 0 ? pyramid.length : null,
    colorSpace: photometric ?? 'RGB',
    vendor: combined['(0008,0070)'] ? String(combined['(0008,0070)']) : 'DICOM-PS3 Scanner',
    pyramid,
    svsHeader: null,
    dicomHeader: {
      sopClassUid: sopUid,
      transferSyntaxUid: tsUid,
      transferSyntaxName: tsName,
      modality: combined['(0008,0060)'] ? String(combined['(0008,0060)']) : null,
      imageType,
      manufacturer: combined['(0008,0070)'] ? String(combined['(0008,0070)']) : null,
      modelName: combined['(0008,1090)'] ? String(combined['(0008,1090)']) : null,
      photometricInterpretation: photometric,
      samplesPerPixel: samples,
      numberOfFrames: nFrames,
      tileColumns: tileCols,
      tileRows: tileRows,
      totalPixelMatrixColumns: totalCols,
      totalPixelMatrixRows: totalRows,
      pixelSpacingMm,
      imagedVolumeWidthMm: volW,
      imagedVolumeHeightMm: volH,
      studyInstanceUid: combined['(0020,000D)'] ? String(combined['(0020,000D)']) : null,
      seriesInstanceUid: combined['(0020,000E)'] ? String(combined['(0020,000E)']) : null,
      isWholeSlideMicroscopy: sopUid === VL_WSI_SOP_CLASS_UID,
      tags: strTags,
    },
    warnings,
  };
}

export function inspectWsiHeaderBuffer(bytes: ArrayBuffer | Uint8Array, filename = ''): ParsedWsiHeader {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.byteLength >= 132) {
    const dicm = String.fromCharCode(u8[128], u8[129], u8[130], u8[131]);
    if (dicm === 'DICM') return parseDicomPs3Buffer(u8);
  }
  if (u8.byteLength >= 4 && ((u8[0] === 0x49 && u8[1] === 0x49) || (u8[0] === 0x4d && u8[1] === 0x4d))) {
    return parseSvsOrTiffBuffer(u8, filename);
  }
  throw new Error(`Unrecognized WSI binary header for "${filename}" (expected DICOM-PS3 DICM or TIFF/SVS).`);
}
