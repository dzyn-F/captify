import React, { useEffect, useRef, useState } from 'react';
import {
  Clapperboard,
  Film,
  GripVertical,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  MediaAssetItem,
  SourceCutClip,
  SourceTrimRange,
} from '../types/editor';
import { formatTimecode } from '../utils/timecode';
import { ResizeHandle } from './ResizeHandle';

interface SourceWorkspaceProps {
  mediaClips: MediaAssetItem[];
  activeMediaId: string;
  onSelectMedia: (clip: MediaAssetItem) => void;
  onImportMediaFiles: (files: File[]) => void;
  onRemoveMedia: (id: string) => void;
  trimsByMedia: Record<string, SourceTrimRange>;
  cutsByMedia: Record<string, SourceCutClip[]>;
  onUpdateTrim: (mediaId: string, range: SourceTrimRange) => void;
  onUpdateCuts: (mediaId: string, cuts: SourceCutClip[]) => void;
  onAddTrimmedClipToTimeline: (
    mediaId: string,
    trim: { sourceOffset: number; duration: number; label?: string }
  ) => void;
  leftWidth: number;
  rightWidth: number;
  minLeft: number;
  maxLeft: number;
  minRight: number;
  maxRight: number;
  onResizeLeft: (width: number) => void;
  onResizeRight: (width: number) => void;
  onResetLeft: () => void;
  onResetRight: () => void;
}

const MIN_TRIM_SECONDS = 0.3;

export const SourceWorkspace: React.FC<SourceWorkspaceProps> = ({
  mediaClips,
  activeMediaId,
  onSelectMedia,
  onImportMediaFiles,
  onRemoveMedia,
  trimsByMedia,
  cutsByMedia,
  onUpdateTrim,
  onUpdateCuts,
  onAddTrimmedClipToTimeline,
  leftWidth,
  rightWidth,
  minLeft,
  maxLeft,
  minRight,
  maxRight,
  onResizeLeft,
  onResizeRight,
  onResetLeft,
  onResetRight,
}) => {
  const activeMedia =
    mediaClips.find((c) => c.id === activeMediaId) ?? mediaClips[0];

  const videoRef = useRef<HTMLVideoElement>(null);
  const trimBarRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDraggingUpload, setIsDraggingUpload] = useState(false);
  const [exactDuration, setExactDuration] = useState<number>(
    activeMedia?.durationSeconds ?? 10
  );
  const [sourceTime, setSourceTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playInOutMode, setPlayInOutMode] = useState<boolean>(false);
  const [loopTrim, setLoopTrim] = useState<boolean>(true);
  const [volume, setVolume] = useState<number>(85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [activeCutId, setActiveCutId] = useState<string | null>(null);

  const sourceDuration = Math.max(0.5, exactDuration);
  const savedTrim = activeMedia ? trimsByMedia[activeMedia.id] : undefined;
  const trimStart = savedTrim
    ? Math.max(0, Math.min(sourceDuration - MIN_TRIM_SECONDS, savedTrim.start))
    : 0;
  const trimEnd = savedTrim
    ? Math.max(
        trimStart + MIN_TRIM_SECONDS,
        Math.min(sourceDuration, savedTrim.end)
      )
    : sourceDuration;
  const trimDuration = Math.max(MIN_TRIM_SECONDS, trimEnd - trimStart);
  const currentCuts = activeMedia ? cutsByMedia[activeMedia.id] ?? [] : [];

  // Reset local monitor playback state when switching source media
  useEffect(() => {
    setIsPlaying(false);
    setPlayInOutMode(false);
    setVideoError(null);
    setActiveCutId(null);
    const fallbackDur = activeMedia?.durationSeconds ?? 10;
    setExactDuration(fallbackDur);
    setSourceTime(0);
  }, [activeMedia?.id, activeMedia?.videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeMedia?.videoUrl) return;
    vid.volume = Math.min(1, Math.max(0, volume / 100));
    vid.muted = isMuted;
  }, [volume, isMuted, activeMedia?.videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeMedia?.videoUrl) return;
    if (isPlaying) {
      vid.play().catch(() => setIsPlaying(false));
    } else {
      vid.pause();
    }
  }, [isPlaying, activeMedia?.videoUrl]);

  const seekSource = (nextTime: number) => {
    const clamped = Math.max(0, Math.min(sourceDuration, nextTime));
    setSourceTime(clamped);
    const vid = videoRef.current;
    if (vid && vid.readyState >= 1) {
      vid.currentTime = clamped;
    }
  };

  const handleLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = e.currentTarget;
    const dur =
      Number.isFinite(vid.duration) && vid.duration > 0
        ? Number(vid.duration.toFixed(2))
        : activeMedia?.durationSeconds ?? 10;
    setExactDuration(dur);
    if (activeMedia && !trimsByMedia[activeMedia.id]) {
      onUpdateTrim(activeMedia.id, { start: 0, end: dur });
    }
    try {
      vid.currentTime = Math.min(dur, trimStart);
      setSourceTime(Math.min(dur, trimStart));
    } catch {
      // ignore initial seek error
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const t = vid.currentTime;
    if (playInOutMode && t >= trimEnd - 0.03) {
      if (loopTrim) {
        vid.currentTime = trimStart;
        setSourceTime(trimStart);
      } else {
        vid.pause();
        vid.currentTime = trimEnd;
        setSourceTime(trimEnd);
        setIsPlaying(false);
        setPlayInOutMode(false);
      }
      return;
    }
    setSourceTime(t);
  };

  const togglePlayTrim = () => {
    if (!activeMedia?.videoUrl) return;
    if (isPlaying && playInOutMode) {
      setIsPlaying(false);
      setPlayInOutMode(false);
      return;
    }
    setPlayInOutMode(true);
    seekSource(trimStart);
    setIsPlaying(true);
  };

  const togglePlayFull = () => {
    if (!activeMedia?.videoUrl) return;
    setPlayInOutMode(false);
    setIsPlaying((prev) => !prev);
  };

  const getTimeFromClientX = (clientX: number): number => {
    if (!trimBarRef.current) return 0;
    const rect = trimBarRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / (rect.width || 1)));
    return Number((ratio * sourceDuration).toFixed(2));
  };

  const startBarPointerDrag = (
    e: React.PointerEvent,
    mode: 'scrub' | 'in' | 'out'
  ) => {
    if (e.button !== 0 || !activeMedia?.videoUrl) return;
    e.preventDefault();
    e.stopPropagation();
    setIsPlaying(false);
    setPlayInOutMode(false);

    const initialStart = trimStart;
    const initialEnd = trimEnd;

    const applyMove = (clientX: number) => {
      const t = getTimeFromClientX(clientX);
      if (mode === 'scrub') {
        seekSource(t);
      } else if (mode === 'in') {
        const nextStart = Number(
          Math.max(0, Math.min(initialEnd - MIN_TRIM_SECONDS, t)).toFixed(2)
        );
        onUpdateTrim(activeMedia.id, { start: nextStart, end: initialEnd });
        setActiveCutId(null);
        seekSource(nextStart);
      } else if (mode === 'out') {
        const nextEnd = Number(
          Math.min(
            sourceDuration,
            Math.max(initialStart + MIN_TRIM_SECONDS, t)
          ).toFixed(2)
        );
        onUpdateTrim(activeMedia.id, { start: initialStart, end: nextEnd });
        setActiveCutId(null);
        seekSource(nextEnd);
      }
    };

    if (mode === 'scrub') {
      applyMove(e.clientX);
    }

    const handleMove = (ev: PointerEvent) => applyMove(ev.clientX);
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleSetInAtPlayhead = () => {
    if (!activeMedia) return;
    const nextStart = Number(
      Math.max(0, Math.min(trimEnd - MIN_TRIM_SECONDS, sourceTime)).toFixed(2)
    );
    onUpdateTrim(activeMedia.id, { start: nextStart, end: trimEnd });
    setActiveCutId(null);
  };

  const handleSetOutAtPlayhead = () => {
    if (!activeMedia) return;
    const nextEnd = Number(
      Math.min(
        sourceDuration,
        Math.max(trimStart + MIN_TRIM_SECONDS, sourceTime)
      ).toFixed(2)
    );
    onUpdateTrim(activeMedia.id, { start: trimStart, end: nextEnd });
    setActiveCutId(null);
  };

  const canCutAtPlayhead = Boolean(
    activeMedia?.videoUrl &&
      ((sourceTime > trimStart + 0.25 && sourceTime < trimEnd - 0.25) ||
        currentCuts.some(
          (c) => sourceTime > c.start + 0.25 && sourceTime < c.end - 0.25
        ))
  );

  const handleCutAtPlayhead = () => {
    if (!activeMedia || !canCutAtPlayhead) return;
    const cutPoint = Number(sourceTime.toFixed(2));

    const targetExisting = currentCuts.find(
      (c) => cutPoint > c.start + 0.25 && cutPoint < c.end - 0.25
    );

    if (targetExisting) {
      const firstHalf: SourceCutClip = {
        ...targetExisting,
        end: cutPoint,
      };
      const secondHalf: SourceCutClip = {
        id: `src-cut-${Date.now()}`,
        mediaId: activeMedia.id,
        label: `Cut ${currentCuts.length + 1}`,
        start: cutPoint,
        end: targetExisting.end,
      };
      const next = currentCuts.flatMap((c) =>
        c.id === targetExisting.id ? [firstHalf, secondHalf] : [c]
      );
      onUpdateCuts(activeMedia.id, next);
      setActiveCutId(secondHalf.id);
      onUpdateTrim(activeMedia.id, {
        start: secondHalf.start,
        end: secondHalf.end,
      });
      return;
    }

    const baseIdx = currentCuts.length + 1;
    const leftClip: SourceCutClip = {
      id: `src-cut-${Date.now()}-a`,
      mediaId: activeMedia.id,
      label: `Cut ${baseIdx}`,
      start: Number(trimStart.toFixed(2)),
      end: cutPoint,
    };
    const rightClip: SourceCutClip = {
      id: `src-cut-${Date.now()}-b`,
      mediaId: activeMedia.id,
      label: `Cut ${baseIdx + 1}`,
      start: cutPoint,
      end: Number(trimEnd.toFixed(2)),
    };

    onUpdateCuts(activeMedia.id, [...currentCuts, leftClip, rightClip]);
    setActiveCutId(rightClip.id);
    onUpdateTrim(activeMedia.id, { start: rightClip.start, end: rightClip.end });
  };

  const handleSaveCurrentTrimAsCut = () => {
    if (!activeMedia?.videoUrl) return;
    const newCut: SourceCutClip = {
      id: `src-cut-${Date.now()}`,
      mediaId: activeMedia.id,
      label: `Trim ${currentCuts.length + 1}`,
      start: Number(trimStart.toFixed(2)),
      end: Number(trimEnd.toFixed(2)),
    };
    onUpdateCuts(activeMedia.id, [...currentCuts, newCut]);
    setActiveCutId(newCut.id);
  };

  const handleResetTrim = () => {
    if (!activeMedia) return;
    onUpdateTrim(activeMedia.id, { start: 0, end: sourceDuration });
    setActiveCutId(null);
    seekSource(0);
  };

  const handleDragTrimmedPayload = (
    e: React.DragEvent,
    mediaId: string,
    startOffset: number,
    duration: number,
    label?: string
  ) => {
    e.dataTransfer.setData('application/x-captify-media-id', mediaId);
    e.dataTransfer.setData(
      'application/x-captify-trim',
      JSON.stringify({
        sourceOffset: Number(startOffset.toFixed(2)),
        duration: Number(Math.max(MIN_TRIM_SECONDS, duration).toFixed(2)),
        label,
      })
    );
    e.dataTransfer.setData('text/plain', mediaId);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const startPct = (trimStart / sourceDuration) * 100;
  const endPct = (trimEnd / sourceDuration) * 100;
  const playheadPct = Math.min(100, Math.max(0, (sourceTime / sourceDuration) * 100));

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Left Sidebar: Imported Source Videos */}
      <aside
        aria-label="Source Videos"
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          setIsDraggingUpload(true);
        }}
        onDragLeave={() => setIsDraggingUpload(false)}
        onDrop={(e) => {
          setIsDraggingUpload(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            onImportMediaFiles(Array.from(e.dataTransfer.files));
          }
        }}
        style={{ width: leftWidth }}
        className={`shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0 transition-colors ${
          isDraggingUpload ? 'ring-2 ring-inset ring-[#6366F1]' : ''
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Clapperboard className="w-4 h-4 text-[#6366F1]" />
            <h2 className="text-sm font-semibold text-white">Source Videos</h2>
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {mediaClips.length} {mediaClips.length === 1 ? 'clip' : 'clips'}
          </span>
        </div>

        <div className="p-3 border-b border-[#1E2433] shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-2.5 px-4 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors shadow-sm"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Source Video</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi"
            multiple
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (picked.length > 0) {
                onImportMediaFiles(picked);
              }
            }}
            aria-label="Import source video files"
            className="sr-only"
          />
          <p className="mt-2 text-[11px] text-center text-slate-400">
            {isDraggingUpload
              ? 'Release to import source videos'
              : 'Select a clip to trim or cut before timeline'}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
          {mediaClips.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
              <Film className="w-5 h-5 text-slate-500 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-300">
                No source videos imported
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Import a video above to preview, trim, and cut clips.
              </p>
            </div>
          ) : (
            mediaClips.map((clip) => {
              const selected = clip.id === activeMedia?.id;
              const clipCutsCount = cutsByMedia[clip.id]?.length ?? 0;
              return (
                <div
                  key={clip.id}
                  draggable={Boolean(clip.videoUrl)}
                  onDragStart={(e) => {
                    if (!clip.videoUrl) return;
                    const t = trimsByMedia[clip.id];
                    if (t && t.end > t.start) {
                      handleDragTrimmedPayload(
                        e,
                        clip.id,
                        t.start,
                        t.end - t.start,
                        'Trim'
                      );
                    } else {
                      e.dataTransfer.setData('application/x-captify-media-id', clip.id);
                      e.dataTransfer.setData('text/plain', clip.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }
                  }}
                  onClick={() => onSelectMedia(clip)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSelectMedia(clip);
                  }}
                  className={`group w-full text-left p-2.5 rounded-xl border cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#1E2433] border-[#6366F1]'
                      : 'bg-[#0B0E14]/60 border-[#1E2433] hover:border-[#2E374D]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-11 h-14 rounded-lg bg-[#0B0E14] border border-[#1E2433] flex items-center justify-center shrink-0 overflow-hidden">
                      {clip.videoUrl ? (
                        <video
                          src={clip.videoUrl}
                          muted
                          playsInline
                          preload="metadata"
                          onLoadedData={(e) => {
                            try {
                              e.currentTarget.currentTime = 0.1;
                            } catch {
                              // ignore
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-4 h-4 text-[#6366F1]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {clip.title}
                        </span>
                        {clip.videoUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveMedia(clip.id);
                            }}
                            title="Remove source clip"
                            aria-label={`Remove ${clip.title}`}
                            className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-[#0B0E14] transition-colors shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono-tabular text-slate-400">
                        <span>{clip.duration}</span>
                        <span>·</span>
                        <span>{clip.resolution}</span>
                        {clipCutsCount > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-[#FBBF24]">
                              {clipCutsCount} {clipCutsCount === 1 ? 'cut' : 'cuts'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      <ResizeHandle
        orientation="vertical"
        currentSize={leftWidth}
        minSize={minLeft}
        maxSize={maxLeft}
        label="Resize source videos panel"
        onResize={onResizeLeft}
        onReset={onResetLeft}
      />

      {/* Center Stage: Source Monitor & Trim/Cut Controls */}
      <section
        aria-label="Source Monitor"
        className="flex-1 min-w-0 min-h-0 bg-[#0B0E14] flex flex-col justify-between px-5 py-3 overflow-hidden"
      >
        {/* Top Metadata Bar */}
        <div className="w-full max-w-[780px] mx-auto shrink-0 flex items-center justify-between gap-3 pb-2">
          <div className="min-w-0 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#1E2433] border border-[#2C354B] text-[10px] font-semibold text-[#818CF8] uppercase tracking-wider shrink-0">
              Source
            </span>
            <span className="text-xs font-medium text-slate-200 truncate">
              {activeMedia ? activeMedia.title : 'No source video selected'}
            </span>
          </div>

          {activeMedia && (
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono-tabular text-slate-400">
                In <strong className="text-slate-100">{formatTimecode(trimStart)}</strong>
                {' · '}
                Out <strong className="text-slate-100">{formatTimecode(trimEnd)}</strong>
                {' · '}
                <strong className="text-[#FBBF24]">{trimDuration.toFixed(2)}s</strong>
              </span>
              <button
                type="button"
                onClick={() => setLoopTrim((l) => !l)}
                title="Loop trimmed range during In-Out playback"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                  loopTrim
                    ? 'bg-[#6366F1]/20 border-[#6366F1]/60 text-[#818CF8]'
                    : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Repeat className="w-3 h-3" />
                <span>Loop</span>
              </button>
            </div>
          )}
        </div>

        {/* Source Video Preview Box */}
        <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-1">
          <div className="relative h-full max-h-full w-full max-w-[780px] rounded-xl overflow-hidden border border-[#1E2433] shadow-2xl bg-black flex items-center justify-center">
            {activeMedia?.videoUrl ? (
              videoError ? (
                <div className="px-6 text-center space-y-2">
                  <Film className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-200">{videoError}</p>
                </div>
              ) : (
                <video
                  key={activeMedia.videoUrl}
                  ref={videoRef}
                  src={activeMedia.videoUrl}
                  preload="auto"
                  playsInline
                  onClick={togglePlayFull}
                  onLoadedMetadata={handleLoadedMetadata}
                  onTimeUpdate={handleTimeUpdate}
                  onEnded={() => {
                    setIsPlaying(false);
                    setPlayInOutMode(false);
                  }}
                  onError={() =>
                    setVideoError('Unable to decode this source video in browser preview.')
                  }
                  className="w-full h-full object-contain cursor-pointer"
                />
              )
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#131722] hover:bg-[#171C2A] transition-colors cursor-pointer"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#1E2433] border border-[#2C354B] flex items-center justify-center">
                  <Upload className="w-6 h-6 text-[#6366F1]" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-slate-200">
                    No source video loaded
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Import a video to view, cut, and trim clips for your timeline
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Dual-Handle Trim Bar + Transport Controls */}
        <div className="w-full max-w-[780px] mx-auto shrink-0 pt-2 space-y-2">
          {/* Interactive Source Trim Bar */}
          <div
            ref={trimBarRef}
            onPointerDown={(e) => startBarPointerDrag(e, 'scrub')}
            aria-label="Source video trim range bar"
            className="relative py-2 select-none cursor-pointer"
          >
            {/* Inner Rounded Visual Track */}
            <div className="h-10 rounded-lg bg-[#131722] border border-[#1E2433] relative overflow-hidden pointer-events-none">
              {/* Subtle Filmstrip Tick Bars */}
              <div className="absolute inset-0 flex items-center justify-between px-2 opacity-20">
                {Array.from({ length: 32 }).map((_, i) => (
                  <span key={i} className="w-px h-4 bg-slate-400" />
                ))}
              </div>

              {/* Dimmed Outside Left */}
              <div
                style={{ width: `${startPct}%` }}
                className="absolute inset-y-0 left-0 bg-black/65"
              />
              {/* Dimmed Outside Right */}
              <div
                style={{ left: `${endPct}%`, right: 0 }}
                className="absolute inset-y-0 bg-black/65"
              />

              {/* Saved Cut Markers */}
              {currentCuts.map((cut) => {
                const cutStartPct = (cut.start / sourceDuration) * 100;
                const cutEndPct = (cut.end / sourceDuration) * 100;
                return (
                  <React.Fragment key={cut.id}>
                    <div
                      style={{ left: `${cutStartPct}%` }}
                      className="absolute inset-y-0 w-px bg-[#FBBF24]/55"
                    />
                    <div
                      style={{ left: `${cutEndPct}%` }}
                      className="absolute inset-y-0 w-px bg-[#FBBF24]/55"
                    />
                  </React.Fragment>
                );
              })}

              {/* Active Selected Trim Range Highlight (Non-blocking so clicking inside scrubs playhead) */}
              {activeMedia && (
                <div
                  style={{
                    left: `${startPct}%`,
                    width: `${Math.max(1, endPct - startPct)}%`,
                  }}
                  className="absolute inset-y-0 bg-[#6366F1]/25 border-y-2 border-[#6366F1]"
                />
              )}
            </div>

            {/* Left Trim Handle (In) */}
            {activeMedia && (
              <button
                type="button"
                aria-label="Trim In handle"
                title="Drag In point"
                onPointerDown={(e) => startBarPointerDrag(e, 'in')}
                style={{ left: `${startPct}%` }}
                className="absolute top-2 bottom-2 -translate-x-1/2 w-3 bg-[#6366F1] hover:bg-[#818CF8] border border-white/40 rounded-sm flex items-center justify-center cursor-ew-resize z-20 shadow"
              >
                <span className="w-0.5 h-4 bg-white rounded-full" />
              </button>
            )}

            {/* Right Trim Handle (Out) */}
            {activeMedia && (
              <button
                type="button"
                aria-label="Trim Out handle"
                title="Drag Out point"
                onPointerDown={(e) => startBarPointerDrag(e, 'out')}
                style={{ left: `${endPct}%` }}
                className="absolute top-2 bottom-2 -translate-x-1/2 w-3 bg-[#6366F1] hover:bg-[#818CF8] border border-white/40 rounded-sm flex items-center justify-center cursor-ew-resize z-20 shadow"
              >
                <span className="w-0.5 h-4 bg-white rounded-full" />
              </button>
            )}

            {/* Draggable Playhead Marker (Taller than the trim bar for easy grabbing) */}
            <div
              role="slider"
              aria-label="Source playhead"
              aria-valuemin={0}
              aria-valuemax={sourceDuration}
              aria-valuenow={sourceTime}
              title="Drag playhead to scrub source video"
              onPointerDown={(e) => startBarPointerDrag(e, 'scrub')}
              style={{ left: `${playheadPct}%` }}
              className="group absolute inset-y-0 -translate-x-1/2 w-5 flex flex-col items-center cursor-ew-resize z-30"
            >
              <div className="w-3.5 h-3 rounded-sm bg-white border border-slate-900/40 shadow-md group-hover:scale-110 transition-transform shrink-0" />
              <div className="w-0.5 flex-1 bg-white shadow-[0_0_6px_rgba(255,255,255,0.75)]" />
              <div className="w-2.5 h-1.5 rounded-sm bg-white border border-slate-900/30 shadow shrink-0" />
            </div>
          </div>

          {/* Transport + Trim/Cut Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Transport Controls */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={togglePlayFull}
                aria-label={isPlaying && !playInOutMode ? 'Pause source' : 'Play source'}
                className="w-8 h-8 rounded-lg bg-[#1E2433] hover:bg-[#2A3247] disabled:opacity-40 text-white flex items-center justify-center transition-colors"
              >
                {isPlaying && !playInOutMode ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={togglePlayTrim}
                title="Play from In to Out"
                className={`px-2.5 h-8 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 disabled:opacity-40 transition-colors ${
                  isPlaying && playInOutMode
                    ? 'bg-[#6366F1] border-[#6366F1] text-white'
                    : 'bg-[#131722] border-[#1E2433] hover:border-[#2E374D] text-slate-200'
                }`}
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Play Trim</span>
              </button>

              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={() => seekSource(sourceTime - 1)}
                title="Back 1 second"
                aria-label="Back 1 second"
                className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={() => seekSource(sourceTime + 1)}
                title="Forward 1 second"
                aria-label="Forward 1 second"
                className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] disabled:opacity-40 flex items-center justify-center transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-[#1E2433]">
                <button
                  type="button"
                  onClick={() => setIsMuted((m) => !m)}
                  aria-label={isMuted ? 'Unmute source' : 'Mute source'}
                  className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] flex items-center justify-center transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setVolume(next);
                    if (next > 0 && isMuted) setIsMuted(false);
                  }}
                  aria-label="Source monitor volume"
                  className="w-14 studio-range"
                />
              </div>
            </div>

            {/* Timecode Readout */}
            <div className="font-mono-tabular text-xs text-slate-200 whitespace-nowrap">
              <span className="text-white font-semibold">
                {formatTimecode(sourceTime)}
              </span>
              <span className="text-slate-500 mx-1.5">/</span>
              <span className="text-slate-400">{formatTimecode(sourceDuration)}</span>
            </div>

            {/* Trim & Cut Buttons */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={handleSetInAtPlayhead}
                title="Set Trim In at playhead"
                className="px-2.5 py-1.5 rounded-md bg-[#131722] border border-[#1E2433] hover:border-[#6366F1] disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors"
              >
                Set In
              </button>
              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={handleSetOutAtPlayhead}
                title="Set Trim Out at playhead"
                className="px-2.5 py-1.5 rounded-md bg-[#131722] border border-[#1E2433] hover:border-[#6366F1] disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors"
              >
                Set Out
              </button>
              <button
                type="button"
                disabled={!canCutAtPlayhead}
                onClick={handleCutAtPlayhead}
                title={
                  canCutAtPlayhead
                    ? 'Cut clip at playhead into separate trimmed clips'
                    : 'Move playhead inside trim range to cut'
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1E2433] hover:bg-[#2A3247] disabled:opacity-40 text-[11px] font-medium text-[#FBBF24] transition-colors"
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Cut</span>
              </button>
              <button
                type="button"
                disabled={!activeMedia?.videoUrl}
                onClick={handleSaveCurrentTrimAsCut}
                title="Save current In-Out trim as a cut clip"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1E2433] hover:bg-[#2A3247] disabled:opacity-40 text-[11px] font-medium text-slate-200 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-[#818CF8]" />
                <span>Save Trim</span>
              </button>
              <button
                type="button"
                disabled={!activeMedia?.videoUrl || (trimStart === 0 && trimEnd === sourceDuration)}
                onClick={handleResetTrim}
                title="Reset In and Out points"
                aria-label="Reset trim"
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] disabled:opacity-35 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <ResizeHandle
        orientation="vertical"
        currentSize={rightWidth}
        minSize={minRight}
        maxSize={maxRight}
        invertDelta
        label="Resize trimmed clips panel"
        onResize={onResizeRight}
        onReset={onResetRight}
      />

      {/* Right Sidebar: Draggable Trimmed & Cut Clips */}
      <aside
        aria-label="Trimmed Source Clips"
        style={{ width: rightWidth }}
        className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-white tracking-tight">
            Trim &amp; Cut Clips
          </h2>
          <span className="text-[11px] text-slate-400">Drag to timeline</span>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-3">
          {activeMedia?.videoUrl ? (
            <>
              {/* Active Trimmed Selection — Directly Draggable to Timeline */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-slate-400 block">
                  Active Trimmed Selection
                </span>
                <div
                  draggable
                  onDragStart={(e) =>
                    handleDragTrimmedPayload(
                      e,
                      activeMedia.id,
                      trimStart,
                      trimDuration,
                      'Trimmed'
                    )
                  }
                  title="Drag trimmed video directly onto the Video track below"
                  className="group p-3 rounded-xl border border-[#6366F1]/70 bg-[#1E2433]/80 hover:border-[#818CF8] cursor-grab active:cursor-grabbing transition-colors space-y-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <GripVertical className="w-4 h-4 text-[#818CF8] shrink-0" />
                    <div className="w-10 h-12 rounded-md bg-black border border-[#2C354B] overflow-hidden shrink-0 flex items-center justify-center">
                      <video
                        src={activeMedia.videoUrl}
                        muted
                        playsInline
                        preload="metadata"
                        onLoadedData={(e) => {
                          try {
                            e.currentTarget.currentTime = Math.max(0.05, trimStart);
                          } catch {
                            // ignore
                          }
                        }}
                        className="w-full h-full object-cover pointer-events-none"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">
                        {activeMedia.title}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-slate-300 mt-0.5">
                        {formatTimecode(trimStart)} – {formatTimecode(trimEnd)}
                      </p>
                      <p className="text-[10px] font-mono-tabular text-[#FBBF24] mt-0.5">
                        Duration: {trimDuration.toFixed(2)}s
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2C354B]/70">
                    <span className="text-[10px] text-slate-400">
                      Drag this card onto the timeline
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onAddTrimmedClipToTimeline(activeMedia.id, {
                          sourceOffset: trimStart,
                          duration: trimDuration,
                          label: 'Trimmed',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#6366F1] hover:bg-[#5558E6] text-[11px] font-semibold text-white transition-colors shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Timeline</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="h-px bg-[#1E2433]" />

              {/* Saved / Cut Clips List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">
                    Cut Clips ({currentCuts.length})
                  </span>
                  {currentCuts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateCuts(activeMedia.id, []);
                        setActiveCutId(null);
                      }}
                      className="text-[10px] text-slate-400 hover:text-rose-400 transition-colors"
                    >
                      Clear cuts
                    </button>
                  )}
                </div>

                {currentCuts.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40 text-[11px] text-slate-400 leading-relaxed">
                    Use <strong className="text-slate-200">Cut</strong> at the playhead or{' '}
                    <strong className="text-slate-200">Save Trim</strong> to create multiple trimmed segments, then drag any clip to the timeline.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {currentCuts.map((cut) => {
                      const cutDur = Math.max(MIN_TRIM_SECONDS, cut.end - cut.start);
                      const isSelectedCut = activeCutId === cut.id;
                      return (
                        <div
                          key={cut.id}
                          draggable
                          onDragStart={(e) =>
                            handleDragTrimmedPayload(
                              e,
                              activeMedia.id,
                              cut.start,
                              cutDur,
                              cut.label
                            )
                          }
                          onClick={() => {
                            setActiveCutId(cut.id);
                            onUpdateTrim(activeMedia.id, {
                              start: cut.start,
                              end: cut.end,
                            });
                            seekSource(cut.start);
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              setActiveCutId(cut.id);
                              onUpdateTrim(activeMedia.id, {
                                start: cut.start,
                                end: cut.end,
                              });
                              seekSource(cut.start);
                            }
                          }}
                          title="Click to preview cut or drag directly onto the timeline"
                          className={`group p-2.5 rounded-xl border cursor-grab active:cursor-grabbing transition-colors ${
                            isSelectedCut
                              ? 'bg-[#1E2433] border-[#FBBF24]'
                              : 'bg-[#0B0E14]/65 border-[#1E2433] hover:border-[#6366F1]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <GripVertical className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300 shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {cut.label}
                                </p>
                                <p className="text-[11px] font-mono-tabular text-slate-400">
                                  {formatTimecode(cut.start)} – {formatTimecode(cut.end)} ({cutDur.toFixed(2)}s)
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAddTrimmedClipToTimeline(activeMedia.id, {
                                    sourceOffset: cut.start,
                                    duration: cutDur,
                                    label: cut.label,
                                  });
                                }}
                                title="Add cut clip to timeline"
                                className="p-1.5 rounded-md bg-[#1E2433] hover:bg-[#6366F1] text-slate-200 hover:text-white transition-colors"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUpdateCuts(
                                    activeMedia.id,
                                    currentCuts.filter((c) => c.id !== cut.id)
                                  );
                                  if (activeCutId === cut.id) setActiveCutId(null);
                                }}
                                title="Delete cut clip"
                                aria-label={`Delete ${cut.label}`}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#0B0E14] transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
              <Scissors className="w-5 h-5 text-slate-500 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-300">
                Select a source clip
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Trimmed clips and cuts appear here so you can drag them onto the timeline.
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
