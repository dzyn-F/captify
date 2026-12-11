import React, { useRef, useState } from 'react';
import {
  Captions,
  Eye,
  EyeOff,
  Film,
  Lock,
  Magnet,
  Scissors,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  TimelineAudioClip,
  TimelineVideoClip,
  TranscriptSegment,
} from '../types/editor';
import { formatTimeMMSS, formatTimecode } from '../utils/timecode';
import { resolveNonOverlappingStart } from '../utils/timeline';

interface BottomTimelineProps {
  segments: TranscriptSegment[];
  selectedSegmentId: string | null;
  onSelectSegment: (segment: TranscriptSegment) => void;
  onMoveSegment: (id: string, newStart: number) => void;
  videoClips: TimelineVideoClip[];
  selectedVideoClipId: string | null;
  onSelectVideoClip: (clip: TimelineVideoClip) => void;
  onDropMediaToTimeline: (
    mediaId: string,
    dropTime: number,
    trim?: { sourceOffset: number; duration: number; label?: string }
  ) => void;
  onMoveVideoClip: (id: string, newStart: number) => void;
  audioClips: TimelineAudioClip[];
  selectedAudioClipId: string | null;
  onSelectAudioClip: (clip: TimelineAudioClip) => void;
  onDropAudioToTimeline: (audioId: string, dropTime: number) => void;
  onMoveAudioClip: (id: string, newStart: number) => void;
  currentTime: number;
  totalDuration: number;
  onSeek: (time: number) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  isPlaying: boolean;
  height: number;
}

const WAVEFORM_BARS = [
  28, 45, 72, 38, 84, 62, 30, 76, 92, 54, 40, 88, 66, 34, 70, 95, 58, 42, 80,
  48, 35, 74, 89, 52, 64, 90, 44, 32, 78, 60, 85, 42, 68, 94, 50, 38, 72, 84,
  46, 56, 82, 36, 65, 91, 48, 40, 75, 62, 87, 50, 33, 79, 64, 44, 86, 55,
];

interface DragPreviewState {
  kind: 'caption' | 'video' | 'audio';
  id: string;
  start: number;
  end: number;
}

export const BottomTimeline: React.FC<BottomTimelineProps> = ({
  segments,
  selectedSegmentId,
  onSelectSegment,
  onMoveSegment,
  videoClips,
  selectedVideoClipId,
  onSelectVideoClip,
  onDropMediaToTimeline,
  onMoveVideoClip,
  audioClips,
  selectedAudioClipId,
  onSelectAudioClip,
  onDropAudioToTimeline,
  onMoveAudioClip,
  currentTime,
  totalDuration,
  onSeek,
  onSplitAtPlayhead,
  onDeleteSelected,
  isPlaying,
  height,
}) => {
  const [timelineZoom, setTimelineZoom] = useState<number>(100);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [captionsVisible, setCaptionsVisible] = useState<boolean>(true);
  const [videoLocked, setVideoLocked] = useState<boolean>(false);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [draggingTrackKind, setDraggingTrackKind] = useState<'video' | 'audio' | null>(null);
  const [dropGuideTime, setDropGuideTime] = useState<number | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreviewState | null>(null);

  const trackAreaRef = useRef<HTMLDivElement>(null);
  const justDraggedRef = useRef<boolean>(false);

  const getTimeFromClientX = (clientX: number): number => {
    if (!trackAreaRef.current) return 0;
    const rect = trackAreaRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    let nextTime = (x / rect.width) * totalDuration;
    if (snapEnabled) {
      nextTime = Math.round(nextTime * 4) / 4; // 0.25s snap grid
    }
    return Math.max(0, Math.min(totalDuration, nextTime));
  };

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    onSeek(getTimeFromClientX(e.clientX));
  };

  const startClipDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    kind: 'caption' | 'video' | 'audio',
    id: string,
    initialStart: number,
    initialEnd: number
  ) => {
    if (e.button !== 0) return;
    if (kind === 'video' && videoLocked) return;
    if (!trackAreaRef.current) return;

    e.stopPropagation();
    const startClientX = e.clientX;
    const clipDuration = Math.max(0.25, initialEnd - initialStart);
    const frozenDuration = totalDuration;
    const trackWidth = trackAreaRef.current.getBoundingClientRect().width || 1;
    let hasMoved = false;
    let latestStart = initialStart;

    const trackClips =
      kind === 'video' ? videoClips : kind === 'audio' ? audioClips : segments;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startClientX;
      if (!hasMoved && Math.abs(dx) < 4) return;
      hasMoved = true;

      const dt = (dx / trackWidth) * frozenDuration;
      let rawStart = Math.max(0, initialStart + dt);
      if (snapEnabled) {
        rawStart = Math.round(rawStart * 4) / 4;
      }
      const nextStart = resolveNonOverlappingStart(
        rawStart,
        clipDuration,
        trackClips,
        id
      );
      latestStart = nextStart;

      setDragPreview({
        kind,
        id,
        start: nextStart,
        end: Number((nextStart + clipDuration).toFixed(2)),
      });
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);

      if (hasMoved) {
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 50);

        setDragPreview(null);
        if (kind === 'video') {
          onMoveVideoClip(id, latestStart);
        } else if (kind === 'audio') {
          onMoveAudioClip(id, latestStart);
        } else {
          onMoveSegment(id, latestStart);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const handleTimelineDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    const types = Array.from(e.dataTransfer.types);
    const isMediaDrag = types.includes('application/x-captify-media-id');
    const isAudioDrag = types.includes('application/x-captify-audio-id');

    if (isMediaDrag && !videoLocked) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDraggingTrackKind('video');
      setDropGuideTime(getTimeFromClientX(e.clientX));
      return;
    }

    if (isAudioDrag) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDraggingTrackKind('audio');
      setDropGuideTime(getTimeFromClientX(e.clientX));
    }
  };

  const handleTimelineDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setDraggingTrackKind(null);
    setDropGuideTime(null);
    const dropTime = getTimeFromClientX(e.clientX);

    const mediaId = e.dataTransfer.getData('application/x-captify-media-id');
    if (mediaId) {
      if (videoLocked) return;
      e.preventDefault();
      let trimPayload:
        | { sourceOffset: number; duration: number; label?: string }
        | undefined;
      const rawTrim = e.dataTransfer.getData('application/x-captify-trim');
      if (rawTrim) {
        try {
          const parsed = JSON.parse(rawTrim) as {
            sourceOffset?: number;
            duration?: number;
            label?: string;
          };
          if (
            typeof parsed.sourceOffset === 'number' &&
            typeof parsed.duration === 'number' &&
            parsed.duration > 0
          ) {
            trimPayload = {
              sourceOffset: Math.max(0, parsed.sourceOffset),
              duration: Math.max(0.25, parsed.duration),
              label: parsed.label,
            };
          }
        } catch {
          // Ignore malformed trim payload
        }
      }
      onDropMediaToTimeline(mediaId, dropTime, trimPayload);
      return;
    }

    const audioId = e.dataTransfer.getData('application/x-captify-audio-id');
    if (audioId) {
      e.preventDefault();
      onDropAudioToTimeline(audioId, dropTime);
    }
  };

  const step = totalDuration <= 30 ? 3 : totalDuration <= 60 ? 5 : 10;
  const rulerTicks: number[] = [];
  for (let t = 0; t <= totalDuration; t += step) {
    rulerTicks.push(t);
  }
  const roundedEnd = Math.round(totalDuration);
  if (roundedEnd > (rulerTicks[rulerTicks.length - 1] ?? -1)) {
    rulerTicks.push(roundedEnd);
  }

  const playheadPercent = Math.min(100, Math.max(0, (currentTime / totalDuration) * 100));

  return (
    <section
      aria-label="Multi-Track Timeline"
      style={{ height }}
      className="shrink-0 bg-[#131722] flex flex-col min-h-0 select-none overflow-hidden"
    >
      {/* Top Timeline Toolbar */}
      <div className="min-h-10 shrink-0 px-3 py-1 border-b border-[#1E2433] flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {/* Left: Split, Delete, Snap, Zoom */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1 pr-2 border-r border-[#1E2433]">
            <button
              type="button"
              onClick={onSplitAtPlayhead}
              title="Split selected clip at playhead"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1E2433] hover:bg-[#2A3247] text-[11px] font-medium text-slate-200 transition-colors"
            >
              <Scissors className="w-3.5 h-3.5 text-slate-300" />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              disabled={!selectedSegmentId && !selectedVideoClipId && !selectedAudioClipId}
              title="Delete selected clip"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-300 hover:text-rose-400 hover:bg-[#1E2433] disabled:opacity-35 disabled:pointer-events-none transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
            <button
              type="button"
              onClick={() => setSnapEnabled((s) => !s)}
              title="Toggle grid snapping"
              aria-pressed={snapEnabled}
              className={`p-1.5 rounded-md transition-colors ${
                snapEnabled
                  ? 'bg-[#6366F1]/20 text-[#818CF8]'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-[#1E2433]'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Zoom Slider */}
          <div className="flex items-center gap-2 pl-1">
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.max(100, z - 25))}
              aria-label="Zoom out timeline"
              className="p-1 text-slate-400 hover:text-white transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={100}
              max={220}
              step={10}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              aria-label="Timeline zoom"
              className="w-24 studio-range"
            />
            <button
              type="button"
              onClick={() => setTimelineZoom((z) => Math.min(220, z + 25))}
              aria-label="Zoom in timeline"
              className="p-1 text-slate-400 hover:text-white transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono-tabular text-slate-400 w-9">
              {timelineZoom}%
            </span>
          </div>
        </div>

        {/* Center Timecode */}
        <div className="font-mono-tabular text-xs text-slate-200">
          <span className="text-white font-semibold">
            {formatTimecode(currentTime)}
          </span>
          <span className="text-slate-500 mx-1.5">/</span>
          <span className="text-slate-400">{formatTimecode(totalDuration)}</span>
        </div>

        {/* Right: Mini Audio Level Bars */}
        <div
          aria-hidden="true"
          className="hidden md:flex items-center gap-0.5 h-4 px-2 py-1 rounded bg-[#0B0E14] border border-[#1E2433]"
        >
          {[45, 75, 90, 60, 82, 95, 70, 50, 65, 40].map((val, idx) => (
            <span
              key={idx}
              style={{
                height: `${isPlaying ? Math.max(25, (val + ((idx * 17) % 30)) % 100) : 25}%`,
              }}
              className={`w-1 rounded-full transition-all duration-150 ${
                idx > 7
                  ? 'bg-[#FBBF24]'
                  : idx > 4
                  ? 'bg-emerald-400'
                  : 'bg-[#6366F1]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Ruler + 3 Horizontal Track Rows */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Track Headers Column */}
        <div className="w-[116px] sm:w-[132px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col">
          {/* Ruler Spacer */}
          <div className="h-7 shrink-0 border-b border-[#1E2433] px-3 flex items-center">
            <span className="text-[10px] font-mono-tabular text-slate-500">
              Timecode
            </span>
          </div>

          {/* Track Header 1: Captions */}
          <div className="flex-1 border-b border-[#1E2433] px-3 flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Captions className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
              <span className="text-xs font-medium text-slate-200 truncate">
                Captions
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCaptionsVisible((v) => !v)}
              aria-label="Toggle captions track visibility"
              className="text-slate-400 hover:text-white transition-colors"
            >
              {captionsVisible ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-slate-600" />
              )}
            </button>
          </div>

          {/* Track Header 2: Video */}
          <div className="flex-1 border-b border-[#1E2433] px-3 flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Film className="w-3.5 h-3.5 text-[#6366F1] shrink-0" />
              <span className="text-xs font-medium text-slate-200 truncate">
                Video
              </span>
            </div>
            <button
              type="button"
              onClick={() => setVideoLocked((l) => !l)}
              aria-label="Toggle video track lock"
              className="text-slate-400 hover:text-white transition-colors"
            >
              {videoLocked ? (
                <Lock className="w-3.5 h-3.5 text-[#FBBF24]" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Track Header 3: Audio */}
          <div className="flex-1 px-3 flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Volume2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="text-xs font-medium text-slate-200 truncate">
                Audio
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAudioMuted((m) => !m)}
              aria-label="Toggle audio track mute"
              className="text-slate-400 hover:text-white transition-colors"
            >
              {audioMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Right Scrollable Multi-Track Lane */}
        <div className="flex-1 min-w-0 bg-[#0B0E14] overflow-x-auto studio-scroll relative">
          <div
            ref={trackAreaRef}
            onClick={handleTrackClick}
            onDragOver={handleTimelineDragOver}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDraggingTrackKind(null);
                setDropGuideTime(null);
              }
            }}
            onDrop={handleTimelineDrop}
            style={{ width: `${timelineZoom}%` }}
            className="h-full min-w-full flex flex-col relative cursor-pointer"
          >
            {/* Time Ruler */}
            <div className="h-7 shrink-0 bg-[#131722]/75 border-b border-[#1E2433] relative">
              {rulerTicks.map((tick) => {
                const leftPct = Math.min(100, (tick / totalDuration) * 100);
                return (
                  <div
                    key={tick}
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-0 bottom-0 flex flex-col justify-between -translate-x-1/2 first:translate-x-1 last:-translate-x-full pointer-events-none"
                  >
                    <span className="text-[10px] font-mono-tabular text-slate-400 pt-0.5">
                      {formatTimeMMSS(tick)}
                    </span>
                    <span className="w-px h-2 bg-[#2B3347] mx-auto" />
                  </div>
                );
              })}
            </div>

            {/* Track 1: Captions Clips */}
            <div className="flex-1 border-b border-[#1E2433] relative px-0.5 py-1.5 flex items-center justify-center">
              {captionsVisible && segments.length === 0 && (
                <span className="text-[11px] text-slate-500 pointer-events-none">
                  No captions in timeline
                </span>
              )}
              {captionsVisible &&
                segments.map((seg) => {
                  const isDraggingThis =
                    dragPreview?.kind === 'caption' && dragPreview.id === seg.id;
                  const displayStart = isDraggingThis ? dragPreview.start : seg.start;
                  const displayEnd = isDraggingThis ? dragPreview.end : seg.end;
                  const leftPct = (displayStart / totalDuration) * 100;
                  const widthPct = ((displayEnd - displayStart) / totalDuration) * 100;
                  const isSelected = seg.id === selectedSegmentId;

                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onPointerDown={(e) =>
                        startClipDrag(e, 'caption', seg.id, seg.start, seg.end)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (justDraggedRef.current) {
                          justDraggedRef.current = false;
                          return;
                        }
                        onSelectSegment(seg);
                      }}
                      title="Hold and drag to reposition"
                      style={{
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                      }}
                      className={`absolute top-1 bottom-1 rounded-lg px-2 py-0.5 text-left overflow-hidden border transition-colors flex flex-col justify-between ${
                        isDraggingThis
                          ? 'z-10 cursor-grabbing bg-[#FBBF24]/25 border-[#FBBF24] ring-1 ring-[#FBBF24] shadow-lg'
                          : isSelected
                          ? 'cursor-grab bg-[#FBBF24]/15 border-[#FBBF24] shadow-sm'
                          : 'cursor-grab bg-[#1E2433]/80 border-[#2D364E] hover:border-[#6366F1]'
                      }`}
                    >
                      <span className="text-[10px] font-medium text-slate-100 truncate block">
                        <span className="font-mono-tabular text-slate-400 mr-1">
                          {formatTimeMMSS(displayStart)}
                        </span>
                        {seg.text}
                      </span>
                      <div className="flex items-end gap-[2px] h-2.5 opacity-75">
                        {[35, 70, 50, 90, 65, 40, 85, 55, 75, 45, 65, 80].map(
                          (h, idx) => (
                            <span
                              key={idx}
                              style={{ height: `${h}%` }}
                              className={`flex-1 rounded-full ${
                                isSelected ? 'bg-[#FBBF24]' : 'bg-[#6366F1]'
                              }`}
                            />
                          )
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>

            {/* Track 2: Video Clips Drop Target */}
            <div
              className={`flex-1 border-b border-[#1E2433] relative px-0.5 py-1.5 flex items-center justify-center transition-colors ${
                draggingTrackKind === 'video'
                  ? 'bg-[#6366F1]/15 ring-1 ring-inset ring-[#6366F1]'
                  : ''
              }`}
            >
              {videoClips.length === 0 ? (
                <span className="text-[11px] text-slate-500 pointer-events-none">
                  {draggingTrackKind === 'video'
                    ? 'Drop clip onto Video track'
                    : 'Drag imported videos here'}
                </span>
              ) : (
                videoClips.map((clip) => {
                  const isDraggingThis =
                    dragPreview?.kind === 'video' && dragPreview.id === clip.id;
                  const displayStart = isDraggingThis ? dragPreview.start : clip.start;
                  const displayEnd = isDraggingThis ? dragPreview.end : clip.end;
                  const leftPct = (displayStart / totalDuration) * 100;
                  const widthPct = ((displayEnd - displayStart) / totalDuration) * 100;
                  const isSelected = clip.id === selectedVideoClipId;

                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onPointerDown={(e) =>
                        startClipDrag(e, 'video', clip.id, clip.start, clip.end)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (justDraggedRef.current) {
                          justDraggedRef.current = false;
                          return;
                        }
                        onSelectVideoClip(clip);
                      }}
                      title={
                        videoLocked
                          ? 'Video track is locked'
                          : 'Hold and drag to reposition'
                      }
                      style={{
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                      }}
                      className={`absolute top-1 bottom-1 rounded-lg border overflow-hidden text-left transition-colors flex items-center ${
                        isDraggingThis
                          ? 'z-10 cursor-grabbing border-[#818CF8] ring-2 ring-[#6366F1] bg-[#1E2433] shadow-lg'
                          : isSelected
                          ? `${videoLocked ? 'cursor-not-allowed' : 'cursor-grab'} border-[#6366F1] ring-1 ring-[#6366F1] bg-[#1E2433]`
                          : `${videoLocked ? 'cursor-not-allowed' : 'cursor-grab'} border-[#252D42] bg-[#131722] hover:border-[#6366F1]/70`
                      } ${videoLocked ? 'opacity-75' : ''}`}
                    >
                      <div className="h-full w-10 shrink-0 bg-black border-r border-[#1E2433] overflow-hidden flex items-center justify-center">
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
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      </div>
                      <div className="min-w-0 flex-1 px-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-medium text-slate-100 truncate">
                          {clip.title}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                          {formatTimeMMSS(displayStart)} - {formatTimeMMSS(displayEnd)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Track 3: Audio Clips Drop Target */}
            <div
              className={`flex-1 relative py-1.5 px-0.5 flex items-center justify-center transition-colors ${
                draggingTrackKind === 'audio'
                  ? 'bg-[#6366F1]/15 ring-1 ring-inset ring-[#6366F1]'
                  : ''
              }`}
            >
              {audioClips.length === 0 ? (
                <span className="text-[11px] text-slate-500 pointer-events-none">
                  {draggingTrackKind === 'audio'
                    ? 'Drop audio onto Audio track'
                    : 'Drag imported audios here'}
                </span>
              ) : (
                audioClips.map((clip) => {
                  const isDraggingThis =
                    dragPreview?.kind === 'audio' && dragPreview.id === clip.id;
                  const displayStart = isDraggingThis ? dragPreview.start : clip.start;
                  const displayEnd = isDraggingThis ? dragPreview.end : clip.end;
                  const leftPct = (displayStart / totalDuration) * 100;
                  const widthPct = ((displayEnd - displayStart) / totalDuration) * 100;
                  const isSelected = clip.id === selectedAudioClipId;

                  return (
                    <button
                      key={clip.id}
                      type="button"
                      onPointerDown={(e) =>
                        startClipDrag(e, 'audio', clip.id, clip.start, clip.end)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (justDraggedRef.current) {
                          justDraggedRef.current = false;
                          return;
                        }
                        onSelectAudioClip(clip);
                      }}
                      title="Hold and drag to reposition"
                      style={{
                        left: `calc(${leftPct}% + 2px)`,
                        width: `calc(${widthPct}% - 4px)`,
                      }}
                      className={`absolute top-1 bottom-1 rounded-lg border px-2 py-0.5 overflow-hidden text-left transition-colors flex flex-col justify-between ${
                        isDraggingThis
                          ? 'z-10 cursor-grabbing border-[#818CF8] ring-2 ring-[#6366F1] bg-[#1E2433] shadow-lg'
                          : isSelected
                          ? 'cursor-grab border-[#6366F1] ring-1 ring-[#6366F1] bg-[#1E2433]'
                          : 'cursor-grab border-[#252D42] bg-[#131722]/90 hover:border-[#6366F1]/70'
                      } ${audioMuted ? 'opacity-35' : 'opacity-95'}`}
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-[10px] font-medium text-slate-100 truncate">
                          {clip.title}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-slate-400 shrink-0">
                          {formatTimeMMSS(displayStart)} - {formatTimeMMSS(displayEnd)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-[2px] h-3 opacity-85">
                        {WAVEFORM_BARS.slice(0, 28).map((height, idx) => (
                          <span
                            key={idx}
                            style={{ height: `${height}%` }}
                            className={`flex-1 rounded-full ${
                              isSelected
                                ? 'bg-[#818CF8]'
                                : idx % 5 === 0
                                ? 'bg-[#6366F1]'
                                : 'bg-[#4F46E5]/65'
                            }`}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Drag Drop Position Indicator */}
            {draggingTrackKind !== null && dropGuideTime !== null && (
              <div
                style={{
                  left: `${Math.min(100, Math.max(0, (dropGuideTime / totalDuration) * 100))}%`,
                }}
                className="absolute top-7 bottom-0 w-0.5 bg-[#6366F1] pointer-events-none z-20"
              />
            )}

            {/* Reposition Start Alignment Guide */}
            {dragPreview !== null && (
              <div
                style={{
                  left: `${Math.min(100, Math.max(0, (dragPreview.start / totalDuration) * 100))}%`,
                }}
                className="absolute top-7 bottom-0 w-px bg-[#FBBF24] pointer-events-none z-20"
              />
            )}

            {/* Global Playhead Vertical Marker */}
            <div
              style={{ left: `${playheadPercent}%` }}
              className="absolute top-0 bottom-0 w-px bg-white pointer-events-none z-20"
            >
              <div className="w-2.5 h-3 bg-white rounded-b-sm -translate-x-1/2 shadow" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
