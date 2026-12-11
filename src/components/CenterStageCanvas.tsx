import React, { useEffect, useRef, useState } from 'react';
import {
  Film,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import {
  AspectRatioOption,
  CaptionStyleConfig,
  TranscriptSegment,
} from '../types/editor';
import { formatTimecode } from '../utils/timecode';
import { splitWordsIntoLines } from '../utils/captionsParser';

interface CenterStageCanvasProps {
  currentTime: number;
  totalDuration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  volume: number;
  isMuted: boolean;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  aspectRatio: AspectRatioOption;
  onAspectRatioChange: (ratio: AspectRatioOption) => void;
  zoomPercent: number;
  onZoomChange: (zoom: number) => void;
  activeSegment: TranscriptSegment | undefined;
  styleConfig: CaptionStyleConfig;
  videoUrl?: string;
  videoTimeOffset?: number;
  onOpenMediaTab?: () => void;
  isExpandedPreview: boolean;
  onToggleExpandedPreview: () => void;
}

const ZOOM_STEPS = [75, 90, 100, 115];

export const CenterStageCanvas: React.FC<CenterStageCanvasProps> = ({
  currentTime,
  totalDuration,
  isPlaying,
  onTogglePlay,
  onSeek,
  volume,
  isMuted,
  onVolumeChange,
  onToggleMute,
  aspectRatio,
  onAspectRatioChange,
  zoomPercent,
  onZoomChange,
  activeSegment,
  styleConfig,
  videoUrl,
  videoTimeOffset,
  onOpenMediaTab,
  isExpandedPreview,
  onToggleExpandedPreview,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const [stageBounds, setStageBounds] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [videoError, setVideoError] = useState<string | null>(null);
  const targetVideoTime = videoTimeOffset ?? currentTime;

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setStageBounds({
        width: Math.max(0, Math.floor(rect.width)),
        height: Math.max(0, Math.floor(rect.height - 8)),
      });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setVideoError(null);
  }, [videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    vid.volume = Math.min(1, Math.max(0, volume / 100));
    vid.muted = isMuted;
  }, [volume, isMuted, videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoUrl) return;
    if (isPlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, videoUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !videoUrl || vid.readyState < 1) return;
    if (Math.abs(vid.currentTime - targetVideoTime) > 0.25) {
      vid.currentTime = targetVideoTime;
    }
  }, [targetVideoTime, videoUrl]);
  const aspectClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16]'
      : aspectRatio === '16:9'
      ? 'aspect-video'
      : aspectRatio === '4:5'
      ? 'aspect-[4/5]'
      : 'aspect-square';

  const ratioNumeric =
    aspectRatio === '9:16'
      ? 9 / 16
      : aspectRatio === '16:9'
      ? 16 / 9
      : aspectRatio === '4:5'
      ? 4 / 5
      : 1;

  const fittedStageStyle = (() => {
    const { width, height } = stageBounds;
    if (width <= 0 || height <= 0) {
      return { transform: `scale(${zoomPercent / 100})` };
    }
    let frameH = height;
    let frameW = frameH * ratioNumeric;
    if (frameW > width) {
      frameW = width;
      frameH = frameW / ratioNumeric;
    }
    return {
      width: `${Math.floor(frameW)}px`,
      height: `${Math.floor(frameH)}px`,
      transform: `scale(${zoomPercent / 100})`,
    };
  })();

  // Compute active word index within the current segment for karaoke / word-highlight animation
  const words = activeSegment
    ? activeSegment.text.trim().split(/\s+/).filter(Boolean)
    : [];
  const effectiveLines: 1 | 2 | 3 =
    styleConfig.wordsPerCaption <= 1 || words.length <= 1
      ? 1
      : styleConfig.linesPerCaption;
  const wordLines = splitWordsIntoLines(words, effectiveLines);
  const segDuration = activeSegment
    ? Math.max(0.1, activeSegment.end - activeSegment.start)
    : 1;
  const segProgress = activeSegment
    ? Math.min(0.999, Math.max(0, (currentTime - activeSegment.start) / segDuration))
    : 0;
  const activeWordIdx = Math.floor(segProgress * words.length);

  // Scaled preview font size relative to 44px baseline
  const previewFontSize = Math.max(13, Math.round(styleConfig.fontSize * 0.44));
  const strokeWidth = Math.max(0, Math.round(styleConfig.outlineWidth * 0.45));

  const alignmentClass =
    styleConfig.alignment === 'left'
      ? 'text-left items-start'
      : styleConfig.alignment === 'right'
      ? 'text-right items-end'
      : 'text-center items-center';

  const backdropClass =
    styleConfig.backdropStyle === 'dark'
      ? 'bg-[#0B0E14]/88 px-3 py-1.5 rounded-xl border border-white/10 shadow-lg'
      : styleConfig.backdropStyle === 'frost'
      ? 'bg-slate-900/55 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/20 shadow-lg'
      : styleConfig.backdropStyle === 'accent'
      ? 'bg-[#6366F1] px-3 py-1.5 rounded-xl shadow-lg'
      : '';

  const cycleZoom = () => {
    const idx = ZOOM_STEPS.indexOf(zoomPercent);
    const next = ZOOM_STEPS[(idx + 1) % ZOOM_STEPS.length];
    onZoomChange(next);
  };

  return (
    <section
      aria-label="Video Stage Canvas"
      className="flex-1 min-w-0 min-h-0 bg-[#0B0E14] flex flex-col items-center justify-between px-5 py-3 overflow-hidden relative"
    >
      {/* Video Frame Stage */}
      <div
        ref={stageContainerRef}
        className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-1"
      >
        <div
          style={fittedStageStyle}
          className={`relative ${
            stageBounds.width > 0 ? '' : `h-full max-h-full ${aspectClass}`
          } rounded-xl overflow-hidden border border-[#1E2433] shadow-2xl bg-[#131722] transition-transform duration-200 flex flex-col justify-end`}
        >
          {videoUrl ? (
            <>
              {/* Imported Video Element */}
              <div
                onClick={onTogglePlay}
                className="absolute inset-0 overflow-hidden bg-black cursor-pointer flex items-center justify-center"
              >
                {videoError ? (
                  <div className="px-6 text-center space-y-2">
                    <Film className="w-8 h-8 text-slate-400 mx-auto" />
                    <p className="text-xs font-medium text-slate-200">
                      {videoError}
                    </p>
                  </div>
                ) : (
                  <video
                    key={videoUrl}
                    ref={videoRef}
                    src={videoUrl}
                    preload="auto"
                    playsInline
                    loop={videoTimeOffset === undefined}
                    onLoadedData={(e) => {
                      const vid = e.currentTarget;
                      vid.volume = Math.min(1, Math.max(0, volume / 100));
                      vid.muted = isMuted;
                      if (targetVideoTime > 0) {
                        vid.currentTime = targetVideoTime;
                      } else if (!isPlaying) {
                        vid.currentTime = 0.01;
                      }
                      if (isPlaying) {
                        vid.play().catch(() => {});
                      }
                    }}
                    onError={() =>
                      setVideoError('Unable to decode this video format in browser preview.')
                    }
                    className="w-full h-full object-contain"
                  />
                )}
              </div>

              {/* Live Styled Caption Overlay */}
              {activeSegment && (
                <div
                  style={{
                    left: `${50 + styleConfig.positionX * 0.88}%`,
                    top: `${50 + styleConfig.positionY * 0.82}%`,
                    transform: `translate(${-(50 + styleConfig.positionX)}%, ${-(50 + styleConfig.positionY)}%)`,
                  }}
                  className={`absolute z-10 w-fit max-w-[90%] px-2 flex flex-col pointer-events-none ${alignmentClass}`}
                >
                  <div
                    style={{
                      fontFamily: styleConfig.fontFamily,
                      fontSize: `${previewFontSize}px`,
                      letterSpacing: `${styleConfig.letterSpacing}px`,
                      textDecoration: styleConfig.underline ? 'underline' : 'none',
                      lineHeight: styleConfig.lineHeight,
                      WebkitTextStroke:
                        strokeWidth > 0
                          ? `${strokeWidth}px ${styleConfig.outlineColor}`
                          : undefined,
                      paintOrder: 'stroke fill',
                      textShadow: styleConfig.shadowEnabled
                        ? '0 4px 14px rgba(0,0,0,0.85)'
                        : 'none',
                    }}
                    className={`font-extrabold tracking-tight transition-transform duration-150 flex flex-col ${alignmentClass} ${
                      styleConfig.uppercase ? 'uppercase' : ''
                    } ${backdropClass}`}
                  >
                    {(() => {
                      let globalIdx = 0;
                      return wordLines.map((lineWords, lineIdx) => (
                        <div
                          key={`${activeSegment.id}-line-${lineIdx}`}
                          className="whitespace-nowrap flex items-baseline flex-nowrap"
                        >
                          {lineIdx === 0 &&
                            styleConfig.autoEmojis &&
                            activeSegment.emoji && (
                              <span className="mr-1.5 inline-block align-baseline">
                                {activeSegment.emoji}
                              </span>
                            )}
                          {lineWords.map((word, wordInLineIdx) => {
                            const idx = globalIdx++;
                            const isEmphasized = activeSegment.highlightWords.some(
                              (hw) => hw.toLowerCase() === word.toLowerCase()
                            );
                            const isCurrentWord = idx === activeWordIdx;
                            const isHighlighted =
                              styleConfig.animationType === 'karaoke-sweep'
                                ? idx <= activeWordIdx
                                : isEmphasized || (isPlaying && isCurrentWord);

                            return (
                              <span
                                key={`${activeSegment.id}-prev-${idx}`}
                                style={{
                                  color: isHighlighted
                                    ? styleConfig.highlightColor
                                    : styleConfig.fillColor,
                                  transform:
                                    isPlaying && isCurrentWord
                                      ? 'scale(1.06)'
                                      : 'scale(1)',
                                }}
                                className={`inline-block transition-transform duration-100 ${
                                  wordInLineIdx < lineWords.length - 1
                                    ? 'mr-[0.28em]'
                                    : ''
                                }`}
                              >
                                {word}
                              </span>
                            );
                          })}
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Stock Media Icon Empty Stage */
            <button
              type="button"
              onClick={onOpenMediaTab}
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#131722] hover:bg-[#171C2A] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6366F1]"
            >
              <div className="w-16 h-16 rounded-2xl bg-[#1E2433] border border-[#2C354B] flex items-center justify-center text-slate-300 shadow-sm">
                <Film className="w-8 h-8 text-[#6366F1]" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-slate-200">
                  No video loaded
                </p>
                <p className="text-[11px] text-slate-400">
                  Import a clip in Media to preview
                </p>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Playback Control Bar */}
      <div className="w-full max-w-[660px] shrink-0 pt-2 space-y-2">
        {/* Progress Scrubber */}
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={totalDuration}
            step={0.05}
            value={currentTime}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            aria-label="Seek video timeline"
            className="w-full studio-range"
            style={{
              background: `linear-gradient(to right, #6366F1 ${(currentTime / totalDuration) * 100}%, #1E2433 ${(currentTime / totalDuration) * 100}%)`,
              height: '4px',
              borderRadius: '9999px',
            }}
          />
        </div>

        {/* Transport & Viewport Controls */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          {/* Left: Play/Pause, Skip -5s/+5s, Volume */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-8 h-8 rounded-lg bg-[#1E2433] hover:bg-[#2A3247] text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.max(0, currentTime - 5))}
              title="Back 5 seconds"
              aria-label="Skip back 5 seconds"
              className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] flex items-center justify-center transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onSeek(Math.min(totalDuration, currentTime + 5))}
              title="Forward 5 seconds"
              aria-label="Skip forward 5 seconds"
              className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] flex items-center justify-center transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-[#1E2433]">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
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
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Playback volume"
                className="w-16 studio-range"
              />
            </div>
          </div>

          {/* Center: Timecode Readout */}
          <div className="font-mono-tabular text-xs text-slate-200 whitespace-nowrap">
            <span className="text-white font-semibold">
              {formatTimecode(currentTime)}
            </span>
            <span className="text-slate-500 mx-1.5">/</span>
            <span className="text-slate-400">{formatTimecode(totalDuration)}</span>
          </div>

          {/* Right: Zoom & Aspect Ratio Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={cycleZoom}
              title="Cycle stage zoom"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#131722] border border-[#1E2433] hover:border-[#2E374D] text-[11px] font-mono-tabular text-slate-300 transition-colors whitespace-nowrap"
            >
              <ZoomIn className="w-3 h-3 text-slate-400" />
              <span>{zoomPercent}%</span>
            </button>

            <select
              value={aspectRatio}
              onChange={(e) => onAspectRatioChange(e.target.value as AspectRatioOption)}
              aria-label="Canvas aspect ratio"
              className="bg-[#131722] border border-[#1E2433] hover:border-[#2E374D] rounded-md px-2 py-1 text-[11px] font-mono-tabular text-slate-200 outline-none cursor-pointer"
            >
              <option value="9:16">9:16</option>
              <option value="16:9">16:9</option>
              <option value="4:5">4:5</option>
              <option value="1:1">1:1</option>
            </select>

            <button
              type="button"
              onClick={onToggleExpandedPreview}
              title={isExpandedPreview ? 'Exit focus stage' : 'Focus stage'}
              aria-label="Toggle stage focus"
              className="w-7 h-7 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2433] flex items-center justify-center transition-colors"
            >
              {isExpandedPreview ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
