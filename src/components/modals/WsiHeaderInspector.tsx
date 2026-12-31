import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileCode2, Layers, X } from 'lucide-react';
import type { Slide } from '../../types/research';
import { formatBytes } from '../../services/uploadService';
import { Button } from '../common/UI';

export function WsiHeaderInspector({
  slide,
  onClose,
}: {
  slide: Slide;
  onClose: () => void;
}) {
  const [showAllTags, setShowAllTags] = useState(false);
  const meta = slide.metadata;
  const pyramid = meta.pyramid ?? [];
  const svs = meta.svsHeader;
  const dcm = meta.dicomHeader;
  const tagEntries = dcm?.tags ? Object.entries(dcm.tags) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wsi-header-modal-title"
    >
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-md border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3.5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center gap-2.5">
            <FileCode2 className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <div>
              <h2 id="wsi-header-modal-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                WSI Header &amp; Pyramid Level Inspector
              </h2>
              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {slide.filename} · {meta.headerFormat ?? slide.format} · {formatBytes(meta.fileSizeBytes)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close header inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 text-xs">
          {/* Core dimensions & calibration */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <InfoBox
              label="Base Matrix (Level 0)"
              value={meta.widthPx && meta.heightPx ? `${meta.widthPx.toLocaleString()} × ${meta.heightPx.toLocaleString()} px` : '—'}
            />
            <InfoBox
              label="MPP (X / Y)"
              value={meta.micronsPerPixelX ? `${meta.micronsPerPixelX} / ${meta.micronsPerPixelY ?? meta.micronsPerPixelX} µm/px` : '—'}
            />
            <InfoBox
              label="Magnification"
              value={meta.magnification ? `${meta.magnification}×` : '—'}
            />
            <InfoBox
              label="Pyramid Levels"
              value={meta.pyramidLevels !== null ? String(meta.pyramidLevels) : '—'}
            />
          </div>

          {meta.warnings && meta.warnings.length > 0 ? (
            <div className="space-y-1 rounded border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {meta.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          ) : null}

          {/* Extracted Pyramid Hierarchy Table */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <Layers className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              Extracted Pyramid Levels ({pyramid.length})
            </div>
            {pyramid.length === 0 ? (
              <p className="rounded border border-slate-200 bg-slate-50 px-4 py-3 text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400">
                Single-plane image or header not yet extracted. Upload an Aperio `.svs`, `.tif`/`.btf`, or DICOM-PS3 `.dcm` file for automatic IFD/pyramid extraction.
              </p>
            ) : (
              <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Level</th>
                      <th className="px-3 py-2">Role</th>
                      <th className="px-3 py-2 text-right">Matrix (px)</th>
                      <th className="px-3 py-2 text-right">Downsample</th>
                      <th className="px-3 py-2 text-right">Tile Size</th>
                      <th className="px-3 py-2 text-right">MPP</th>
                      <th className="px-3 py-2">Compression</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums dark:divide-slate-800">
                    {pyramid.map((lv, idx) => (
                      <tr key={`${lv.role}-${lv.level}-${idx}`}>
                        <td className="px-3 py-2 text-slate-900 dark:text-slate-100">L{lv.level}</td>
                        <td className="px-3 py-2 font-sans capitalize text-slate-600 dark:text-slate-300">
                          {lv.role}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-900 dark:text-slate-100">
                          {lv.widthPx.toLocaleString()} × {lv.heightPx.toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                          {lv.downsample}×
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                          {lv.tileWidthPx && lv.tileHeightPx ? `${lv.tileWidthPx}×${lv.tileHeightPx}` : 'strip'}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                          {lv.mppX ? `${lv.mppX}` : '—'}
                        </td>
                        <td className="px-3 py-2 font-sans text-slate-600 dark:text-slate-300">
                          {lv.compression ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Aperio SVS specific header metadata */}
          {svs ? (
            <div className="space-y-2 rounded border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <p className="font-semibold text-slate-900 dark:text-slate-100">Aperio SVS / TIFF Header Details</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px] sm:grid-cols-3">
                <TagKV k="TIFF Variant" v={svs.tiffVariant} />
                <TagKV k="IFD Count" v={String(svs.ifdCount)} />
                <TagKV k="Aperio Version" v={svs.aperioVersion ?? '—'} />
                <TagKV k="Stripe Size" v={svs.stripeWidth ? `${svs.stripeWidth}×${svs.stripeHeight ?? '—'}` : '—'} />
                <TagKV k="Scan Date" v={svs.scannerDate ?? '—'} />
                <TagKV k="Scan Time" v={svs.scannerTime ?? '—'} />
              </div>
              {svs.rawDescription ? (
                <pre className="mt-2 max-h-28 overflow-auto rounded border border-slate-200 bg-white p-2.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                  {svs.rawDescription}
                </pre>
              ) : null}
            </div>
          ) : null}

          {/* DICOM-PS3 specific header metadata */}
          {dcm ? (
            <div className="space-y-2 rounded border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  DICOM-PS3 VL Whole Slide Microscopy Header
                </p>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-medium ${
                    dcm.isWholeSlideMicroscopy
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {dcm.isWholeSlideMicroscopy ? 'VL-WSI SOP Verified' : 'Non-WSI SOP'}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 font-mono text-[11px] sm:grid-cols-2">
                <TagKV k="Transfer Syntax" v={dcm.transferSyntaxName ?? dcm.transferSyntaxUid ?? '—'} />
                <TagKV k="Modality" v={dcm.modality ?? '—'} />
                <TagKV k="Image Type" v={dcm.imageType.join(' / ') || '—'} />
                <TagKV k="Photometric" v={dcm.photometricInterpretation ?? '—'} />
                <TagKV k="Manufacturer" v={dcm.manufacturer ?? '—'} />
                <TagKV k="Frames" v={dcm.numberOfFrames !== null ? String(dcm.numberOfFrames) : '—'} />
                <TagKV k="Imaged Vol (mm)" v={dcm.imagedVolumeWidthMm && dcm.imagedVolumeHeightMm ? `${dcm.imagedVolumeWidthMm} × ${dcm.imagedVolumeHeightMm}` : '—'} />
                <TagKV k="Pixel Spacing (mm)" v={dcm.pixelSpacingMm ? `${dcm.pixelSpacingMm[0]} × ${dcm.pixelSpacingMm[1]}` : '—'} />
              </div>

              {tagEntries.length > 0 ? (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAllTags((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline dark:text-teal-400"
                  >
                    {showAllTags ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showAllTags ? 'Hide' : 'Show'} all parsed DICOM tags ({tagEntries.length})
                  </button>
                  {showAllTags ? (
                    <div className="mt-2 max-h-48 overflow-auto rounded border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                      <table className="w-full text-left font-mono text-[10px]">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {tagEntries.map(([tag, val]) => (
                            <tr key={tag}>
                              <td className="w-28 px-2.5 py-1 text-slate-500 dark:text-slate-400">{tag}</td>
                              <td className="px-2.5 py-1 text-slate-800 dark:text-slate-200">{val}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-slate-200 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
      <span className="block text-[10px] text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-slate-100">
        {value}
      </span>
    </div>
  );
}

function TagKV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-slate-200/70 py-0.5 dark:border-slate-700/70">
      <span className="text-slate-500 dark:text-slate-400">{k}</span>
      <span className="truncate text-right text-slate-900 dark:text-slate-100">{v}</span>
    </div>
  );
}
