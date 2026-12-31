import assert from 'node:assert/strict';
import {
  buildDemoSlideArtifacts,
  DEMO_EXPERIMENTS,
  DEMO_SLIDES,
  generateTileGrid,
} from '../services/demoFixtures.ts';
import { formatBytes, validateSlideFile } from '../services/uploadService.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    throw err;
  }
}

runTest('formatBytes formats bytes, KB, MB, and GB cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(1024 * 1024 * 2.5), '2.5 MB');
  assert.equal(formatBytes(1024 * 1024 * 150), '150 MB');
});

runTest('validateSlideFile accepts supported extensions and rejects invalid files', () => {
  const allowed = ['SVS', 'TIFF', 'BIGTIFF', 'NDPI', 'PNG', 'JPEG'] as const;

  const validSvg = validateSlideFile(
    new File([new Uint8Array(12)], 'sample_colon.svs'),
    [...allowed]
  );
  assert.equal(validSvg.valid, true);
  if (validSvg.valid) {
    assert.equal(validSvg.data.format, 'SVS');
    assert.equal(validSvg.data.isBrowserPreviewable, false);
  }

  const validPng = validateSlideFile(
    new File([new Uint8Array(64)], 'roi.PNG'),
    [...allowed]
  );
  assert.equal(validPng.valid, true);
  if (validPng.valid) {
    assert.equal(validPng.data.format, 'PNG');
    assert.equal(validPng.data.isBrowserPreviewable, true);
  }

  const emptyFile = validateSlideFile(new File([], 'empty.tif'), [...allowed]);
  assert.equal(emptyFile.valid, false);

  const unsupported = validateSlideFile(
    new File([new Uint8Array(10)], 'notes.txt'),
    [...allowed]
  );
  assert.equal(unsupported.valid, false);

  const disabledFormat = validateSlideFile(
    new File([new Uint8Array(10)], 'slide.ndpi'),
    ['PNG', 'JPEG']
  );
  assert.equal(disabledFormat.valid, false);
});

runTest('generateTileGrid covers slide bounds without exceeding dimensions', () => {
  const tiles = generateTileGrid('s-1', 1000, 800, 448, 64);
  assert.ok(tiles.length > 0);
  const maxRight = Math.max(...tiles.map((t) => t.x + t.width));
  const maxBottom = Math.max(...tiles.map((t) => t.y + t.height));
  assert.equal(maxRight, 1000);
  assert.equal(maxBottom, 800);

  for (const t of tiles) {
    assert.ok(t.x >= 0 && t.y >= 0);
    assert.ok(t.width > 0 && t.height > 0);
    assert.ok(t.x + t.width <= 1000);
    assert.ok(t.y + t.height <= 800);
    assert.equal(t.slideId, 's-1');
    assert.equal(t.overlapPx, 64);
  }

  // Larger overlap increases tile count monotonically
  const lowOverlap = generateTileGrid('s-1', 1200, 900, 384, 0);
  const highOverlap = generateTileGrid('s-1', 1200, 900, 384, 128);
  assert.ok(highOverlap.length > lowOverlap.length);
});

runTest('DEMO fixture invariants isolate provenance and leave calibration metrics null', () => {
  const slide = DEMO_SLIDES[0];
  assert.equal(slide.isDemo, true);
  const artifacts = buildDemoSlideArtifacts(slide, 448, 64);
  assert.ok(artifacts.instances.length > 0);
  assert.ok(artifacts.candidates.length > 0);
  assert.equal(artifacts.reconciliation.isDemo, true);
  assert.equal(artifacts.uncertainty.isDemo, true);
  assert.equal(artifacts.uncertainty.calibrated, false);
  assert.equal(artifacts.uncertainty.expectedCalibrationError, null);
  assert.equal(artifacts.uncertainty.brierScore, null);
  assert.ok(artifacts.instances.every((inst) => inst.isDemo));
  assert.ok(artifacts.candidates.every((c) => c.isDemo));

  // No fabricated benchmark metrics on DEMO_EXPERIMENTS
  assert.ok(DEMO_EXPERIMENTS.every((e) => e.isDemo && e.metrics === null));
});

console.log('\nAll HistoBoundary-X frontend unit tests passed.');
