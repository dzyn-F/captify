import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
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
  exportCaptionedVideo,
  ExportFps,
  ExportResolution,
  ExportVideoResult,
  getExportDimensions,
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
  activeAudio?: AudioTrackItem;
}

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
  activeAudio,
}) => {
  const [resolution, setResolution] = useState<ExportResolution>('1080p');
  const [fps, setFps] = useState<'30' | '60'>('60');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('Preparing export...');
  const [done, setDone] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exportedResult, setExportedResult] = useState<ExportVideoResult | null>(
    null
  );

  const abortControllerRef = useRef<AbortController | null>(null);

  const hasVideoLoaded = Boolean(
    timelineVideoClips.length > 0 || activeMedia?.videoUrl
  );
  const { width, height } = getExportDimensions(resolution, aspectRatio);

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

  if (!isOpen) return null;

  const handleClose = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    onClose();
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
    setStatusText('Initializing video export...');
    setExporting(true);

    try {
      const result = await exportCaptionedVideo({
        projectName,
        aspectRatio,
        resolution,
        fps: Number(fps) as ExportFps,
        burnCaptions,
        segments,
        styleConfig,
        activeMedia,
        timelineVideoClips,
        mediaClips,
        timelineAudioClips,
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

      // Trigger automatic browser download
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#131722] border border-[#1E2433] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E2433] flex items-center justify-between">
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

        <div className="p-5 space-y-4">
          <div className="p-3 rounded-xl bg-[#0B0E14] border border-[#1E2433] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">
                {projectName}
              </div>
              <div className="text-[11px] font-mono-tabular text-slate-400 mt-0.5">
                {aspectRatio} · {width}×{height} · {fps} fps
              </div>
            </div>
            <span className="text-[11px] font-mono-tabular text-[#FBBF24] shrink-0">
              {formatTimecode(durationSeconds)}
            </span>
          </div>

          {!hasVideoLoaded && !errorMessage && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-[11px] text-amber-200">
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Import a video clip in the Media panel before starting export.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1.5">
                Resolution
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
                {(['1080p', '4k'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    disabled={exporting}
                    onClick={() => setResolution(res)}
                    className={`py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-60 ${
                      resolution === res
                        ? 'bg-[#1E2433] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {res.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1.5">
                Frame Rate
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1E2433]">
                {(['30', '60'] as const).map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    disabled={exporting}
                    onClick={() => setFps(rate)}
                    className={`py-1.5 rounded-md text-xs font-mono-tabular font-medium transition-colors disabled:opacity-60 ${
                      fps === rate
                        ? 'bg-[#1E2433] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rate} fps
                  </button>
                ))}
              </div>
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
                      {exportedSizeMb} ·{' '}
                      {exportedResult.encoderUsed === 'webcodecs-mp4'
                        ? 'MP4 (WebCodecs)'
                        : exportedResult.mimeType.split(';')[0]}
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

        <div className="px-5 py-3.5 border-t border-[#1E2433] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            {exporting ? 'Cancel' : 'Close'}
          </button>
          <button
            type="button"
            disabled={exporting}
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
