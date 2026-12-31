import assert from 'node:assert/strict';
import {
  buildTileStreamWebSocketUrl,
  createInitialTileStreamSnapshot,
  parseTileStreamMessage,
  reduceTileStreamSnapshot,
} from '../services/tileStreamClient.ts';
import { inspectWsiHeaderBuffer } from '../services/wsiHeaderParser.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

function writeAscii(arr: Uint8Array, offset: number, text: string): number {
  for (let i = 0; i < text.length; i++) arr[offset + i] = text.charCodeAt(i);
  return offset + text.length;
}

function buildSyntheticSvs(): Uint8Array {
  const buf = new Uint8Array(1024);
  const view = new DataView(buf.buffer);
  // Header: Little-endian classic TIFF (II, 42, IFD0 @ 8)
  buf[0] = 0x49;
  buf[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);

  const desc = 'Aperio Image Library v12.0.15 |AppMag = 40|MPP = 0.2520|StripeWidth = 2048\0';
  const descOffset = 400;
  writeAscii(buf, descOffset, desc);

  const thumbDesc = 'thumbnail\0';
  const thumbDescOffset = 520;
  writeAscii(buf, thumbDescOffset, thumbDesc);

  const writeIfd = (
    offset: number,
    entries: Array<[number, number, number, number]>,
    nextIfdOffset: number
  ) => {
    view.setUint16(offset, entries.length, true);
    entries.forEach(([tag, type, count, val], idx) => {
      const p = offset + 2 + idx * 12;
      view.setUint16(p, tag, true);
      view.setUint16(p + 2, type, true);
      view.setUint32(p + 4, count, true);
      view.setUint32(p + 8, val, true);
    });
    view.setUint32(offset + 2 + entries.length * 12, nextIfdOffset, true);
  };

  // IFD0: base 40000x32000 tiled 240x240 JPEG (7)
  writeIfd(
    8,
    [
      [256, 4, 1, 40000],
      [257, 4, 1, 32000],
      [258, 3, 1, 8],
      [259, 3, 1, 7],
      [270, 2, desc.length, descOffset],
      [277, 3, 1, 3],
      [322, 4, 1, 240],
      [323, 4, 1, 240],
    ],
    140
  );

  // IFD1: pyramid 10000x8000 (4x downsample) tiled 240x240
  writeIfd(
    140,
    [
      [254, 4, 1, 1],
      [256, 4, 1, 10000],
      [257, 4, 1, 8000],
      [259, 3, 1, 33005],
      [277, 3, 1, 3],
      [322, 4, 1, 240],
      [323, 4, 1, 240],
    ],
    260
  );

  // IFD2: thumbnail 1000x800
  writeIfd(
    260,
    [
      [256, 4, 1, 1000],
      [257, 4, 1, 800],
      [259, 3, 1, 7],
      [270, 2, thumbDesc.length, thumbDescOffset],
      [277, 3, 1, 3],
    ],
    0
  );

  return buf;
}

function buildSyntheticBigTiff(): Uint8Array {
  const buf = new Uint8Array(256);
  const view = new DataView(buf.buffer);
  buf[0] = 0x49;
  buf[1] = 0x49;
  view.setUint16(2, 43, true); // BigTIFF magic
  view.setUint16(4, 8, true); // offset size
  view.setUint16(6, 0, true); // reserved
  view.setUint32(8, 16, true); // IFD0 offset (lo)
  view.setUint32(12, 0, true); // (hi)

  // IFD0: 2 entries
  view.setUint32(16, 2, true);
  view.setUint32(20, 0, true);

  // ImageWidth = 80000
  view.setUint16(24, 256, true);
  view.setUint16(26, 4, true);
  view.setUint32(28, 1, true);
  view.setUint32(36, 80000, true);

  // ImageLength = 60000
  view.setUint16(44, 257, true);
  view.setUint16(46, 4, true);
  view.setUint32(48, 1, true);
  view.setUint32(56, 60000, true);

  return buf;
}

function buildSyntheticDicomWsi(): Uint8Array {
  const buf = new Uint8Array(1024);
  const view = new DataView(buf.buffer);
  let pos = 128;
  pos = writeAscii(buf, pos, 'DICM');

  const writeStrTag = (group: number, elem: number, vr: string, val: string) => {
    const padded = val.length % 2 === 1 ? `${val} ` : val;
    view.setUint16(pos, group, true);
    view.setUint16(pos + 2, elem, true);
    pos += 4;
    pos = writeAscii(buf, pos, vr);
    view.setUint16(pos, padded.length, true);
    pos += 2;
    pos = writeAscii(buf, pos, padded);
  };

  const writeUsTag = (group: number, elem: number, val: number) => {
    view.setUint16(pos, group, true);
    view.setUint16(pos + 2, elem, true);
    pos += 4;
    pos = writeAscii(buf, pos, 'US');
    view.setUint16(pos, 2, true);
    pos += 2;
    view.setUint16(pos, val, true);
    pos += 2;
  };

  const writeUlTag = (group: number, elem: number, val: number) => {
    view.setUint16(pos, group, true);
    view.setUint16(pos + 2, elem, true);
    pos += 4;
    pos = writeAscii(buf, pos, 'UL');
    view.setUint16(pos, 4, true);
    pos += 2;
    view.setUint32(pos, val, true);
    pos += 4;
  };

  // File Meta Info (0002)
  writeStrTag(0x0002, 0x0010, 'UI', '1.2.840.10008.1.2.1');
  // Dataset tags
  writeStrTag(0x0008, 0x0008, 'CS', 'ORIGINAL\\PRIMARY\\VOLUME\\NONE');
  writeStrTag(0x0008, 0x0016, 'UI', '1.2.840.10008.5.1.4.1.1.77.1.6');
  writeStrTag(0x0008, 0x0060, 'CS', 'SM');
  writeStrTag(0x0008, 0x0070, 'LO', 'Leica Biosystems');
  writeStrTag(0x0010, 0x0010, 'PN', 'DOE^JANE');
  writeUsTag(0x0028, 0x0002, 3);
  writeStrTag(0x0028, 0x0004, 'CS', 'RGB');
  writeStrTag(0x0028, 0x0008, 'IS', '7500');
  writeUsTag(0x0028, 0x0010, 512);
  writeUsTag(0x0028, 0x0011, 512);
  writeStrTag(0x0028, 0x0030, 'DS', '0.00025\\0.00025');
  writeUlTag(0x0048, 0x0006, 51200);
  writeUlTag(0x0048, 0x0007, 38400);

  return buf.slice(0, pos);
}

runTest('SVS header parser extracts AppMag, MPP, tile dimensions, and pyramid levels', () => {
  const parsed = inspectWsiHeaderBuffer(buildSyntheticSvs(), 'biopsy.svs');
  assert.equal(parsed.headerFormat, 'SVS');
  assert.equal(parsed.headerParsed, true);
  assert.equal(parsed.widthPx, 40000);
  assert.equal(parsed.heightPx, 32000);
  assert.equal(parsed.magnification, 40);
  assert.equal(parsed.micronsPerPixelX, 0.252);
  assert.equal(parsed.pyramidLevels, 2);
  assert.equal(parsed.pyramid.length, 3);
  assert.equal(parsed.pyramid[0].role, 'base');
  assert.equal(parsed.pyramid[0].tileWidthPx, 240);
  assert.equal(parsed.pyramid[1].downsample, 4);
  assert.equal(parsed.pyramid[1].compression, 'Aperio JPEG2000 (RGB)');
  assert.equal(parsed.pyramid[2].role, 'thumbnail');
  assert.equal(parsed.svsHeader?.stripeWidth, 2048);
});

runTest('BigTIFF header parser handles 64-bit offsets cleanly', () => {
  const parsed = inspectWsiHeaderBuffer(buildSyntheticBigTiff(), 'large.btf');
  assert.equal(parsed.headerFormat, 'BIGTIFF');
  assert.equal(parsed.widthPx, 80000);
  assert.equal(parsed.heightPx, 60000);
  assert.equal(parsed.svsHeader?.tiffVariant, 'bigtiff_le');
});

runTest('DICOM-PS3 parser extracts VL-WSI matrix, MPP, frames, and redacts PHI', () => {
  const parsed = inspectWsiHeaderBuffer(buildSyntheticDicomWsi(), 'slide.dcm');
  assert.equal(parsed.headerFormat, 'DICOM-PS3');
  assert.equal(parsed.widthPx, 51200);
  assert.equal(parsed.heightPx, 38400);
  assert.equal(parsed.micronsPerPixelX, 0.25);
  assert.equal(parsed.magnification, 40);
  assert.equal(parsed.dicomHeader?.isWholeSlideMicroscopy, true);
  assert.equal(parsed.dicomHeader?.numberOfFrames, 7500);
  assert.equal(parsed.dicomHeader?.tileColumns, 512);
  assert.equal(parsed.dicomHeader?.tags['(0010,0010)'], '[REDACTED]');
  assert.equal(parsed.pyramid[0].role, 'base');
});

runTest('Tile stream WebSocket URL builder and snapshot reducer work accurately', () => {
  assert.equal(
    buildTileStreamWebSocketUrl('http://localhost:8000/', 'job-abc'),
    'ws://localhost:8000/ws/tiles/job-abc'
  );
  assert.equal(
    buildTileStreamWebSocketUrl('https://pathology.example.org', 'job-99'),
    'wss://pathology.example.org/ws/tiles/job-99'
  );

  let snap = createInitialTileStreamSnapshot();
  const msg = parseTileStreamMessage(
    JSON.stringify({
      event: 'tile_chunk',
      jobId: 'job-abc',
      progressPct: 50,
      completedTiles: 2,
      totalTiles: 4,
      throughputTilesPerSec: 12.5,
      peakMemoryMb: 210,
      etaSeconds: 0.2,
      source: 'fastapi_ws',
      chunk: {
        chunkIndex: 2,
        totalChunks: 4,
        tileId: 'T00_01',
        row: 0,
        col: 1,
        x: 320,
        y: 0,
        width: 384,
        height: 384,
        status: 'segmented',
        latencyMs: 18.4,
        nucleiDetected: null,
        tissueRatio: null,
        memoryMb: 210,
        throughputTilesPerSec: 12.5,
        progressPct: 50,
        etaSeconds: 0.2,
        timestamp: '2026-12-31T00:00:00Z',
      },
    })
  );
  assert.ok(msg);
  snap = reduceTileStreamSnapshot(snap, msg!);
  assert.equal(snap.progressPct, 50);
  assert.equal(snap.completedTiles, 2);
  assert.equal(snap.throughputTilesPerSec, 12.5);
  assert.equal(snap.avgLatencyMs, 18.4);
  assert.equal(snap.peakMemoryMb, 210);
  assert.equal(snap.recentChunks.length, 1);
  assert.equal(snap.source, 'fastapi_ws');
});

console.log('\nAll HistoBoundary-X feature tests passed.');
