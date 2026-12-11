import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  Loader2,
  X,
} from 'lucide-react';
import {
  AspectRatioOption,
  AudioTrackItem,
  CaptionStyleConfig,
  MediaAssetItem,
  TimelineAudioClip,
  TimelineVideoClip,
  TranscriptSegment,
} from '../types/editor';
import { formatTimecode } from '../utils/timecode';
import {
  ensureEvenDimension,
  exportCaptionedVideo,
  ExportFpsOption,
  ExportResolution,
  ExportVideoResult,
  getExportDimensions,
  isFpsExceedingSource,
  parseResolutionString,
  probeTimelineSourceVideoSpecs,
  SourceVideoSpecs,
  triggerBlobDownload,
} from '../utils/videoExporter';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectName: string;
  aspectRatio: AspectRatioOption;
  durationSeconds: number;
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
  activeMedia?: MediaAssetItem;
  timelineVideoClips: TimelineVideoClip[];
  mediaClips: MediaAssetItem[];
  timelineAudioClips: TimelineAudioClip[];
  audioTracks: AudioTrackItem[];
  activeAudio?: AudioTrackItem;
}

const ASPECT_OPTIONS: Array<{ id: AspectRatioOption; label: string }> = [
  { id: '9:16', label: '9:16' },
  { id: '16:9', label: '16:9' },
  { id: '4:5', label: '4:5' },
  { id: '1:1', label: '1:1' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  projectName,
  aspectRatio,
  durationSeconds,
  segments,
  styleConfig,
  activeMedia,
  timelineVideoClips,
  mediaClips,
  timelineAudioClips,
  audioTracks,
  activeAudio,
}) => {
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [exportAspect, setExportAspect] = useState<AspectRatioOption>(aspectRatio);
  const [customWidthDraft, setCustomWidthDraft] = useState<string>('1080');
  const [customHeightDraft, setCustomHeightDraft] = useState<string>('1920');
  const [fpsOption, setFpsOption] = useState<ExportFpsOption>('source');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [sourceSpecs, setSourceSpecs] = useState<SourceVideoSpecs | null>(null);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('Preparing export...');
  const [done, setDone] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exportedResult, setExportedResult] = useState<ExportVideoResult | null>(
    null
  );

  const abortControllerRef = useRef<AbortController | null>(null);

  const primaryMedia = useMemo(() => {
    if (timelineVideoClips.length > 0) {
      const firstClip = [...timelineVideoClips].sort((a, b) => a.start - b.start)[0];
      return mediaClips.find((m) => m.id === firstClip.mediaId) ?? activeMedia;
    }
    return activeMedia;
  }, [timelineVideoClips, mediaClips, activeMedia]);

  const hasVideoLoaded = Boolean(
    timelineVideoClips.length > 0 || activeMedia?.videoUrl
  );

  const webCodecsAvailable =
    typeof Worker !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined';

  // Sync export orientation when project aspect ratio changes while modal opens
  useEffect(() => {
    if (isOpen) {
      setExportAspect(aspectRatio);
    }
  }, [isOpen, aspectRatio]);

  // Probe native source dimensions & FPS across timeline clips whenever modal opens
  useEffect(() => {
    if (!isOpen) {
      setSourceSpecs(null);
      return;
    }

    const sourcesToProbe =
      timelineVideoClips.length > 0
        ? [...timelineVideoClips]
            .sort((a, b) => a.start - b.start)
            .map((clip) => {
              const media = mediaClips.find((m) => m.id === clip.mediaId);
              return {
                file: media?.file,
                videoUrl: clip.videoUrl,
                resolution: media?.resolution ?? primaryMedia?.resolution,
              };
            })
        : primaryMedia
        ? [
            {
              file: primaryMedia.file,
              videoUrl: primaryMedia.videoUrl,
              resolution: primaryMedia.resolution,
            },
          ]
        : [];

    if (sourcesToProbe.length === 0) {
      setSourceSpecs(null);
      return;
    }

    let cancelled = false;
    const immediateDims = parseResolutionString(primaryMedia?.resolution);
    if (immediateDims) {
      setSourceSpecs({
        ...immediateDims,
        fps: null,
        maxAllowedFps: null,
      });
    }

    probeTimelineSourceVideoSpecs(sourcesToProbe).then((specs) => {
      if (!cancelled && specs) {
        setSourceSpecs(specs);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, timelineVideoClips, mediaClips, primaryMedia]);

  useEffect(() => {
    if (!isOpen) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setExporting(false);
      setProgress(0);
      setStatusText('Preparing export...');
      setDone(false);
      setErrorMessage(null);
      setExportedResult(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const parsedCustomWidth = ensureEvenDimension(
    Number(customWidthDraft) || 1080
  );
  const parsedCustomHeight = ensureEvenDimension(
    Number(customHeightDraft) || 1920
  );

  const { width, height } = getExportDimensions(
    resolution,
    exportAspect,
    sourceSpecs,
    { width: parsedCustomWidth, height: parsedCustomHeight }
  );

  const maxSourceFps = sourceSpecs?.maxAllowedFps ?? sourceSpecs?.fps ?? null;

  // Auto-clamp FPS selection back to 'source' if it exceeds newly probed source FPS
  useEffect(() => {
    if (
      fpsOption !== 'source' &&
      maxSourceFps &&
      isFpsExceedingSource(fpsOption, maxSourceFps)
    ) {
      setFpsOption('source');
    }
  }, [fpsOption, maxSourceFps]);

  const resolvedFpsPreview =
    fpsOption === 'source'
      ? maxSourceFps ?? 30
      : maxSourceFps && isFpsExceedingSource(fpsOption, maxSourceFps)
      ? maxSourceFps
      : fpsOption;

  if (!isOpen) return null;

  const handleClose = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    onClose();
  };

  const handleSelectResolutionPreset = (nextRes: ExportResolution) => {
    if (nextRes === 'custom' && resolution !== 'custom') {
      setCustomWidthDraft(String(width));
      setCustomHeightDraft(String(height));
    }
    setResolution(nextRes);
  };

  const handleCommitCustomDim = (
    axis: 'width' | 'height',
    rawVal: string
  ) => {
    const num = Number(rawVal);
    const snapped = ensureEvenDimension(
      Number.isFinite(num) && num > 0 ? num : axis === 'width' ? 1080 : 1920
    );
    if (axis === 'width') {
      setCustomWidthDraft(String(snapped));
    } else {
      setCustomHeightDraft(String(snapped));
    }
  };

  const handleSwapCustomDims = () => {
    setCustomWidthDraft(String(parsedCustomHeight));
    setCustomHeightDraft(String(parsedCustomWidth));
  };

  const handleStartExport = async () => {
    if (exporting) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setDone(false);
    setErrorMessage(null);
    setExportedResult(null);
    setProgress(0);
    setStatusText('Initializing deterministic WebCodecs export...');
    setExporting(true);

    try {
      const result = await exportCaptionedVideo({
        projectName,
        aspectRatio: exportAspect,
        resolution,
        customWidth: parsedCustomWidth,
        customHeight: parsedCustomHeight,
        fps: fpsOption,
        burnCaptions,
        segments,
        styleConfig,
        activeMedia,
        timelineVideoClips,
        mediaClips,
        timelineAudioClips,
        audioTracks,
        activeAudio,
        signal: controller.signal,
        onProgress: ({ progress: nextProgress, status }) => {
          setProgress(nextProgress);
          setStatusText(status);
        },
      });

      if (controller.signal.aborted) return;

      setExportedResult(result);
      setProgress(100);
      setStatusText(`Ready: ${result.filename}`);
      setDone(true);

      triggerBlobDownload(result.blob, result.filename);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExporting(false);
        setProgress(0);
        setStatusText('Export cancelled.');
        return;
      }
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'An unexpected error occurred while encoding your video.';
      setErrorMessage(message);
      setDone(false);
      setProgress(0);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setExporting(false);
    }
  };

  const exportedSizeMb = exportedResult
    ? `${(exportedResult.blob.size / (1024 * 1024)).toFixed(1)} MB`
    : null;

  const isPresetGridOrientationVisible =
    resolution === '720p' || resolution === '1080p' || resolution === '4k';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#131722] border border-[#1E2433] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <h3 id="export-modal-title" className="text-sm font-semibold text-white">
            Export Video
          </h3>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close export dialog"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto studio-scroll">
          {/* Output Summary Card */}
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#1E2433] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">
                {projectName}
              </div>
              <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                {width}×{height} px · {resolvedFpsPreview} fps
                {fpsOption === 'source' ? ' (Match Source)' : ''} · MP4
              </div>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#FBBF24] shrink-0">
              {formatTimecode(durationSeconds)}
            </span>
          </div>

          {!webCodecsAvailable && !errorMessage && (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-[11px] text-red-200">
              <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <span>
                WebCodecs is unavailable in this browser. Deterministic frame-accurate MP4 export requires Chrome, Edge, Safari 16.4+, or Firefox 130+.
              </span>
            </div>
          )}

          {!hasVideoLoaded && !errorMessage && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-[11px] text-amber-200">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Import a video clip in Media or Source before starting export.
              </span>
            </div>
          )}

          {/* Resolution Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-slate-400">Resolution</label>
              <span className="text-[10px] font-mono-tabular text-slate-500">
                {sourceSpecs
                  ? `Source: ${sourceSpecs.width}×${sourceSpecs.height}`
                  : 'Even dimensions enforced'}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
              {(
                [
                  { id: 'match-source', label: 'Source' },
                  { id: '720p', label: '720p' },
                  { id: '1080p', label: '1080p' },
                  { id: '4k', label: '4K' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={exporting}
                  onClick={() => handleSelectResolutionPreset(item.id)}
                  className={`py-1.5 px-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-60 whitespace-nowrap ${
                    resolution === item.id
                      ? 'bg-[#6366F1] text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Aspect / Orientation selector for standard 720p / 1080p / 4K */}
            {isPresetGridOrientationVisible && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-slate-400 shrink-0">
                  Framing
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433] flex-1">
                  {ASPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={exporting}
                      onClick={() => setExportAspect(opt.id)}
                      className={`py-1 rounded text-[11px] font-mono-tabular font-medium transition-colors disabled:opacity-60 ${
                        exportAspect === opt.id
                          ? 'bg-[#1E2433] text-white border border-[#6366F1]/60'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Custom Width x Height Inputs */}
            {resolution === 'custom' && (
              <div className="p-2.5 rounded-lg bg-[#0B0E14] border border-[#1E2433] space-y-2">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label
                      htmlFor="export-custom-width"
                      className="block text-[10px] text-slate-400 mb-1"
                    >
                      Width (px)
                    </label>
                    <input
                      id="export-custom-width"
                      type="number"
                      min={128}
                      max={7680}
                      step={2}
                      disabled={exporting}
                      value={customWidthDraft}
                      onChange={(e) => setCustomWidthDraft(e.target.value)}
                      onBlur={(e) =>
                        handleCommitCustomDim('width', e.target.value)
                      }
                      className="w-full bg-[#131722] border border-[#283044] focus:border-[#6366F1] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-white outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleSwapCustomDims}
                    title="Swap width and height"
                    aria-label="Swap custom width and height"
                    className="p-2 rounded-md bg-[#131722] border border-[#283044] hover:border-[#6366F1] text-slate-300 hover:text-white transition-colors mb-0.5"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                  </button>

                  <div className="flex-1">
                    <label
                      htmlFor="export-custom-height"
                      className="block text-[10px] text-slate-400 mb-1"
                    >
                      Height (px)
                    </label>
                    <input
                      id="export-custom-height"
                      type="number"
                      min={128}
                      max={7680}
                      step={2}
                      disabled={exporting}
                      value={customHeightDraft}
                      onChange={(e) => setCustomHeightDraft(e.target.value)}
                      onBlur={(e) =>
                        handleCommitCustomDim('height', e.target.value)
                      }
                      className="w-full bg-[#131722] border border-[#283044] focus:border-[#6366F1] rounded-md px-2.5 py-1.5 text-xs font-mono-tabular text-white outline-none"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  Auto-snapped to even pixels ({parsedCustomWidth}×{parsedCustomHeight}) for clean hardware encoding.
                </p>
              </div>
            )}
          </div>

          {/* Frame Rate Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] text-slate-400">Frame Rate</label>
              <span className="text-[10px] font-mono-tabular text-slate-500">
                {maxSourceFps
                  ? `Capped at source (${maxSourceFps} fps)`
                  : 'Background worker · Fixed cadence'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
              {(
                [
                  {
                    id: 'source',
                    label: maxSourceFps ? `Source (${maxSourceFps})` : 'Match Source',
                  },
                  { id: 24, label: '24 fps' },
                  { id: 30, label: '30 fps' },
                  { id: 60, label: '60 fps' },
                ] as const
              ).map((item) => {
                const exceedsSource =
                  item.id !== 'source' &&
                  isFpsExceedingSource(item.id, maxSourceFps);
                return (
                  <button
                    key={String(item.id)}
                    type="button"
                    disabled={exporting || exceedsSource}
                    title={
                      exceedsSource && maxSourceFps
                        ? `Disabled: ${item.id} fps exceeds source video (${maxSourceFps} fps)`
                        : undefined
                    }
                    onClick={() => {
                      if (!exceedsSource) setFpsOption(item.id);
                    }}
                    className={`py-1.5 px-1 rounded-md text-[11px] font-mono-tabular font-medium transition-colors whitespace-nowrap truncate ${
                      exceedsSource
                        ? 'text-slate-600 opacity-40 cursor-not-allowed border border-transparent'
                        : fpsOption === item.id
                        ? 'bg-[#1E2433] text-white border border-[#6366F1]/60 disabled:opacity-60'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent disabled:opacity-60'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-slate-200">
              Burn styled captions into video
            </span>
            <button
              type="button"
              role="switch"
              disabled={exporting}
              aria-checked={burnCaptions}
              onClick={() => setBurnCaptions((b) => !b)}
              className={`relative w-9 h-5 rounded-full transition-colors disabled:opacity-60 ${
                burnCaptions ? 'bg-[#6366F1]' : 'bg-[#1E2433]'
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                  burnCaptions ? 'translate-x-[19px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold text-red-100">Export failed</p>
                <p className="text-[11px] text-red-200/90 break-words">
                  {errorMessage}
                </p>
              </div>
            </div>
          )}

          {(exporting || done) && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-300 flex items-center gap-1.5 min-w-0 truncate">
                  {done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 text-[#6366F1] animate-spin shrink-0" />
                  )}
                  <span className="truncate">{statusText}</span>
                </span>
                <span className="font-mono-tabular text-slate-300 shrink-0">
                  {progress}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#0B0E14] overflow-hidden border border-[#1E2433]">
                <div
                  className={`h-full transition-all duration-150 ${
                    done ? 'bg-emerald-500' : 'bg-[#6366F1]'
                  }`}
                  style={{ width: `${progress}%` }}
                />
              </div>

              {done && exportedResult && (
                <div className="pt-1 flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B0E14] border border-emerald-500/30">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-emerald-200 truncate">
                      {exportedResult.filename}
                    </p>
                    <p className="text-[10px] font-mono-tabular text-slate-400">
                      {exportedSizeMb} · {exportedResult.width}×{exportedResult.height} ·{' '}
                      {exportedResult.fps} fps · {exportedResult.codecLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        exportedResult.blob,
                        exportedResult.filename
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-200 shrink-0 transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download File</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1E2433] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            {exporting ? 'Cancel' : 'Close'}
          </button>
          <button
            type="button"
            disabled={exporting || !hasVideoLoaded || !webCodecsAvailable}
            onClick={handleStartExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {done
                ? 'Render Again'
                : exporting
                ? 'Rendering...'
                : 'Start Export'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
