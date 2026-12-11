import React, { useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  Film,
  GripVertical,
  Layers,
  Loader2,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  User,
  Volume2,
  RotateCcw,
} from 'lucide-react';
import {
  AudioTrackItem,
  CaptionAnimationType,
  CaptionBackdropStyle,
  CaptionPreset,
  CaptionStyleConfig,
  MediaAssetItem,
  RailTab,
  TranscriptSegment,
  WhisperModelVariant,
} from '../types/editor';
import { formatTimeMMSS } from '../utils/timecode';
import { splitWordsIntoLines } from '../utils/captionsParser';

interface ActionFeedback {
  ok: boolean;
  message: string;
}

interface LeftWorkspacePanelProps {
  activeTab: RailTab;
  segments: TranscriptSegment[];
  activeSegmentId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectSegment: (segment: TranscriptSegment) => void;
  onUpdateSegmentText: (id: string, newText: string) => void;
  onAutoCaption: (
    language: string,
    modelVariant: WhisperModelVariant
  ) => Promise<void>;
  isTranscribing: boolean;
  transcribeStatus: string | null;
  transcribeProgress: number | null;
  transcribeError: string | null;
  srtDownloadUrl: string | null;
  srtFileName: string;
  onUploadCaptionFile: (file: File) => Promise<ActionFeedback>;
  onAddManualCaption: (payload: {
    text: string;
    start?: number;
    duration?: number;
    speaker?: string;
  }) => void;
  onDeleteSegment: (id: string) => void;
  onClearSegments: () => void;
  mediaClips: MediaAssetItem[];
  activeMediaId: string;
  onSelectMedia: (clip: MediaAssetItem) => void;
  onImportMediaFiles: (files: File[]) => void;
  onRemoveMedia: (id: string) => void;
  styleConfig: CaptionStyleConfig;
  onChangeStyleConfig: (patch: Partial<CaptionStyleConfig>) => void;
  presets: CaptionPreset[];
  onApplyPreset: (preset: CaptionPreset) => void;
  audioTracks: AudioTrackItem[];
  activeAudioId: string;
  onSelectAudio: (id: string) => void;
  onImportAudioFiles: (files: File[]) => void;
  onRemoveAudio: (id: string) => void;
  width: number;
}

const ANIMATION_CARDS: {
  id: CaptionAnimationType;
  name: string;
  desc: string;
}[] = [
  {
    id: 'word-bounce',
    name: 'Word-by-Word Bounce',
    desc: 'Punches active spoken words upward with crisp scale',
  },
  {
    id: 'karaoke-sweep',
    name: 'Karaoke Sweep',
    desc: 'Colors words progressively along speech cadence',
  },
  {
    id: 'pop-scale',
    name: 'Pop Scale',
    desc: 'High-impact entrance scale on every phrase cut',
  },
  {
    id: 'fade-slide',
    name: 'Minimal Slide',
    desc: 'Subtle 120ms upward glide for calm editorial reels',
  },
];

export const LeftWorkspacePanel: React.FC<LeftWorkspacePanelProps> = ({
  activeTab,
  segments,
  activeSegmentId,
  searchQuery,
  onSearchChange,
  onSelectSegment,
  onUpdateSegmentText,
  onAutoCaption,
  isTranscribing,
  transcribeStatus,
  transcribeProgress,
  transcribeError,
  srtDownloadUrl,
  srtFileName,
  onUploadCaptionFile,
  onAddManualCaption,
  onDeleteSegment,
  onClearSegments,
  mediaClips,
  activeMediaId,
  onSelectMedia,
  onImportMediaFiles,
  onRemoveMedia,
  styleConfig,
  onChangeStyleConfig,
  presets,
  onApplyPreset,
  audioTracks,
  activeAudioId,
  onSelectAudio,
  onImportAudioFiles,
  onRemoveAudio,
  width,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);

  // Overhauled Transcript panel state
  const [expandedOption, setExpandedOption] = useState<'auto' | 'manual' | null>(null);
  const [autoLanguage, setAutoLanguage] = useState<string>('English (US)');
  const [whisperVariant, setWhisperVariant] =
    useState<WhisperModelVariant>('base');
  const [uploadFeedback, setUploadFeedback] = useState<ActionFeedback | null>(null);
  const [isDraggingCaptionFile, setIsDraggingCaptionFile] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualStart, setManualStart] = useState('');
  const [manualDuration, setManualDuration] = useState('2.5');
  const [manualSpeaker, setManualSpeaker] = useState('Speaker 1');

  const filteredSegments = segments.filter((seg) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      seg.text.toLowerCase().includes(q) ||
      seg.speaker.toLowerCase().includes(q)
    );
  });

  const renderHighlightedText = (seg: TranscriptSegment) => {
    const words = seg.text.split(' ');
    return words.map((word, idx) => {
      const isHighlighted = seg.highlightWords.some(
        (hw) => hw.toLowerCase() === word.toLowerCase()
      );
      return (
        <React.Fragment key={`${seg.id}-w-${idx}`}>
          <span
            className={
              isHighlighted
                ? 'px-1 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24] font-semibold'
                : 'text-slate-200'
            }
          >
            {word}
          </span>
          {idx < words.length - 1 ? ' ' : ''}
        </React.Fragment>
      );
    });
  };

  if (activeTab === 'media') {
    const renderClipCard = (clip: MediaAssetItem) => {
      const selected = clip.id === activeMediaId;
      return (
        <div
          key={clip.id}
          draggable={Boolean(clip.videoUrl)}
          onDragStart={(e) => {
            if (!clip.videoUrl) return;
            e.dataTransfer.setData('application/x-captify-media-id', clip.id);
            e.dataTransfer.setData('text/plain', clip.id);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => onSelectMedia(clip)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onSelectMedia(clip);
          }}
          title="Click to preview or drag onto timeline"
          className={`group w-full text-left p-2.5 rounded-xl border cursor-grab active:cursor-grabbing transition-colors ${
            selected
              ? 'bg-[#1E2433] border-[#6366F1]'
              : 'bg-[#0B0E14]/60 border-[#1E2433] hover:border-[#2E374D]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <GripVertical className="w-3.5 h-3.5 text-slate-600 group-hover:text-slate-400 shrink-0 transition-colors" />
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
                      // ignore seek error on unbuffered stream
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
                    title="Remove imported clip"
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
                {clip.fileSizeLabel && (
                  <>
                    <span>·</span>
                    <span>{clip.fileSizeLabel}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    };

    return (
      <section
        aria-label="Media Library"
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          setIsDraggingMedia(true);
        }}
        onDragLeave={() => setIsDraggingMedia(false)}
        onDrop={(e) => {
          setIsDraggingMedia(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            onImportMediaFiles(Array.from(e.dataTransfer.files));
          }
        }}
        style={{ width }}
        className={`shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0 transition-colors ${
          isDraggingMedia ? 'ring-2 ring-inset ring-[#6366F1]' : ''
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-white">Media Library</h2>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {mediaClips.length} clips
          </span>
        </div>

        {/* Import Media Button */}
        <div className="p-3 border-b border-[#1E2433] shrink-0">
          <label className="w-full py-2.5 px-4 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer focus-within:ring-2 focus-within:ring-[#FBBF24]">
            <Upload className="w-3.5 h-3.5" />
            <span>Import Media</span>
            <input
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
              aria-label="Import video files"
              className="sr-only"
            />
          </label>
          <p className="mt-2 text-[11px] text-center text-slate-400">
            {isDraggingMedia
              ? 'Release to import video files'
              : 'Select or drop MP4, MOV, or WebM videos'}
          </p>
        </div>

        {/* Listed right below the Import Media button */}
        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
          {mediaClips.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
              <Film className="w-5 h-5 text-slate-500 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-300">
                No videos imported yet
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Click Import Media or drop video files above to list them here.
              </p>
            </div>
          ) : (
            mediaClips.map(renderClipCard)
          )}
        </div>
      </section>
    );
  }

  if (activeTab === 'animations') {
    return (
      <section
        style={{ width }}
        className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Caption Animations</h2>
          <Sparkles className="w-4 h-4 text-[#FBBF24]" />
        </div>
        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
          {ANIMATION_CARDS.map((anim) => {
            const active = styleConfig.animationType === anim.id;
            return (
              <button
                key={anim.id}
                type="button"
                onClick={() => onChangeStyleConfig({ animationType: anim.id })}
                className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                  active
                    ? 'bg-[#1E2433] border-[#6366F1]'
                    : 'bg-[#0B0E14]/60 border-[#1E2433] hover:border-[#2E374D]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    {anim.name}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[#6366F1]" />}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {anim.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  if (activeTab === 'style') {
    const wordCount = styleConfig.wordsPerCaption;
    const isMultiWord = wordCount > 1;
    const effectiveLines: 1 | 2 | 3 = isMultiWord ? styleConfig.linesPerCaption : 1;

    const activeSeg = segments.find((s) => s.id === activeSegmentId) ?? segments[0];
    const sampleWordsPool = (
      activeSeg?.text || 'Turns raw clips into viral shorts fast'
    )
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const previewWords =
      sampleWordsPool.length >= wordCount
        ? sampleWordsPool.slice(0, wordCount)
        : [
            ...sampleWordsPool,
            ...['viral', 'clips', 'fast', 'today', 'now', 'here', 'always', 'look'].slice(
              0,
              Math.max(0, wordCount - sampleWordsPool.length)
            ),
          ];
    const previewLines = splitWordsIntoLines(previewWords, effectiveLines);

    const previewBackdropClass =
      styleConfig.backdropStyle === 'dark'
        ? 'bg-[#0B0E14]/90 px-3 py-1.5 rounded-lg border border-white/10'
        : styleConfig.backdropStyle === 'frost'
        ? 'bg-slate-900/60 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/20'
        : styleConfig.backdropStyle === 'accent'
        ? 'bg-[#6366F1] px-3 py-1.5 rounded-lg'
        : '';

    return (
      <section
        aria-label="Caption Style"
        style={{ width }}
        className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Type className="w-4 h-4 text-[#6366F1]" />
            <h2 className="text-sm font-semibold text-white">Caption Style</h2>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeStyleConfig({
                wordsPerCaption: 3,
                linesPerCaption: 2,
                lineHeight: 1.18,
                backdropStyle: 'none',
              })
            }
            title="Reset caption layout"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-400 hover:text-white hover:bg-[#1E2433] transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-3">
          {/* Live Layout Mini Preview */}
          <div className="rounded-xl border border-[#1E2433] bg-[#0B0E14] p-3.5 flex flex-col items-center justify-center min-h-[86px]">
            <div
              style={{
                fontFamily: styleConfig.fontFamily,
                lineHeight: styleConfig.lineHeight,
              }}
              className={`flex flex-col items-center text-center font-extrabold text-[15px] tracking-tight ${
                styleConfig.uppercase ? 'uppercase' : ''
              } ${previewBackdropClass}`}
            >
              {previewLines.map((line, lineIdx) => (
                <div key={`style-prev-line-${lineIdx}`} className="whitespace-nowrap">
                  {line.map((w, wIdx) => (
                    <span
                      key={`style-prev-w-${lineIdx}-${wIdx}`}
                      style={{
                        color:
                          lineIdx === 0 && wIdx === 0
                            ? styleConfig.highlightColor
                            : styleConfig.fillColor,
                      }}
                      className={wIdx < line.length - 1 ? 'mr-1.5' : ''}
                    >
                      {w}
                    </span>
                  ))}
                </div>
              ))}
            </div>
            <span className="mt-2 text-[10px] font-mono-tabular text-slate-500">
              {wordCount} {wordCount === 1 ? 'word' : 'words'} ·{' '}
              {effectiveLines} {effectiveLines === 1 ? 'line' : 'lines'}
            </span>
          </div>

          {/* 1. Word Count per Caption */}
          <div className="rounded-xl border border-[#1E2433] bg-[#0B0E14]/65 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-white block">
                  Words per Caption
                </span>
                <span className="text-[11px] text-slate-400 block">
                  Control how many words appear at once
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-[#1E2433] border border-[#2C354B] text-[11px] font-mono-tabular font-semibold text-[#FBBF24] shrink-0">
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
              </span>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {[1, 2, 3, 4, 5, 6].map((count) => {
                const active = wordCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => onChangeStyleConfig({ wordsPerCaption: count })}
                    className={`py-1.5 rounded-lg border text-xs font-mono-tabular font-semibold transition-colors ${
                      active
                        ? 'bg-[#6366F1] border-[#6366F1] text-white'
                        : 'bg-[#131722] border-[#1E2433] text-slate-300 hover:border-[#2E374D] hover:text-white'
                    }`}
                  >
                    {count}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 pt-0.5">
              <span className="text-[10px] font-mono-tabular text-slate-500">1</span>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={wordCount}
                onChange={(e) =>
                  onChangeStyleConfig({ wordsPerCaption: Number(e.target.value) })
                }
                aria-label="Words per caption slider"
                className="flex-1 min-w-0 studio-range"
              />
              <span className="text-[10px] font-mono-tabular text-slate-500">8</span>
            </div>
          </div>

          {/* 2. Lines per Caption (active when word count > 1) */}
          <div
            className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
              isMultiWord
                ? 'border-[#1E2433] bg-[#0B0E14]/65'
                : 'border-[#1E2433]/60 bg-[#0B0E14]/35 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-white block">
                  Lines per Caption
                </span>
                <span className="text-[11px] text-slate-400 block">
                  {isMultiWord
                    ? 'Stack words across 1, 2, or 3 lines'
                    : 'Requires word count above 1'}
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-[#1E2433] border border-[#2C354B] text-[11px] font-mono-tabular font-semibold text-slate-200 shrink-0">
                {effectiveLines} {effectiveLines === 1 ? 'line' : 'lines'}
              </span>
            </div>

            {isMultiWord ? (
              <div className="grid grid-cols-3 gap-2">
                {([1, 2, 3] as const).map((lineOpt) => {
                  const active = styleConfig.linesPerCaption === lineOpt;
                  const disabledByWordCount = lineOpt > wordCount;
                  return (
                    <button
                      key={lineOpt}
                      type="button"
                      disabled={disabledByWordCount}
                      onClick={() =>
                        onChangeStyleConfig({ linesPerCaption: lineOpt })
                      }
                      className={`py-2 px-1 rounded-lg border flex flex-col items-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none min-w-0 ${
                        active
                          ? 'bg-[#1E2433] border-[#6366F1] text-white'
                          : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:border-[#2E374D] hover:text-slate-200'
                      }`}
                    >
                      <div className="flex flex-col items-center gap-0.5 h-4 justify-center">
                        {Array.from({ length: lineOpt }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`h-0.5 rounded-sm ${
                              active ? 'bg-[#FBBF24]' : 'bg-slate-500'
                            } ${idx === lineOpt - 1 && lineOpt > 1 ? 'w-4' : 'w-6'}`}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] font-medium whitespace-nowrap truncate max-w-full">
                        {lineOpt} {lineOpt === 1 ? 'Line' : 'Lines'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="px-2.5 py-2 rounded-lg bg-[#131722] border border-[#1E2433] text-[11px] text-slate-400">
                Single-word captions stay on 1 line. Increase word count to 2+ to adjust lines.
              </div>
            )}
          </div>

          {/* 3. Line Spacing & Text Transform */}
          <div className="rounded-xl border border-[#1E2433] bg-[#0B0E14]/65 p-3 space-y-2.5">
            <span className="text-xs font-semibold text-white block">
              Line Spacing &amp; Casing
            </span>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { label: 'Tight', value: 1.05 },
                  { label: 'Normal', value: 1.18 },
                  { label: 'Airy', value: 1.35 },
                ] as const
              ).map((opt) => {
                const active = Math.abs(styleConfig.lineHeight - opt.value) < 0.04;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => onChangeStyleConfig({ lineHeight: opt.value })}
                    className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-[#1E2433] border-[#6366F1] text-white'
                        : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:border-[#2E374D] hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => onChangeStyleConfig({ uppercase: true })}
                className={`py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                  styleConfig.uppercase
                    ? 'bg-[#1E2433] border-[#6366F1] text-white'
                    : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:text-slate-200'
                }`}
              >
                UPPERCASE
              </button>
              <button
                type="button"
                onClick={() => onChangeStyleConfig({ uppercase: false })}
                className={`py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                  !styleConfig.uppercase
                    ? 'bg-[#1E2433] border-[#6366F1] text-white'
                    : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:text-slate-200'
                }`}
              >
                Natural Case
              </button>
            </div>
          </div>

          {/* 4. Caption Backdrop Box */}
          <div className="rounded-xl border border-[#1E2433] bg-[#0B0E14]/65 p-3 space-y-2.5">
            <span className="text-xs font-semibold text-white block">
              Caption Backdrop
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'none', label: 'None' },
                  { id: 'dark', label: 'Dark Box' },
                  { id: 'frost', label: 'Frosted' },
                  { id: 'accent', label: 'Accent Card' },
                ] as { id: CaptionBackdropStyle; label: string }[]
              ).map((item) => {
                const active = styleConfig.backdropStyle === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeStyleConfig({ backdropStyle: item.id })}
                    className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-medium transition-colors flex items-center justify-between ${
                      active
                        ? 'bg-[#1E2433] border-[#6366F1] text-white'
                        : 'bg-[#131722] border-[#1E2433] text-slate-400 hover:border-[#2E374D] hover:text-slate-200'
                    }`}
                  >
                    <span>{item.label}</span>
                    {active && <Check className="w-3 h-3 text-[#FBBF24]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (activeTab === 'presets') {
    return (
      <section
        style={{ width }}
        className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Style Presets</h2>
          <Layers className="w-4 h-4 text-[#6366F1]" />
        </div>
        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
          {presets.map((preset) => {
            const active = styleConfig.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`w-full text-left p-3 rounded-xl border transition-colors flex items-center gap-3 ${
                  active
                    ? 'bg-[#1E2433] border-[#6366F1]'
                    : 'bg-[#0B0E14]/60 border-[#1E2433] hover:border-[#2E374D]'
                }`}
              >
                <div
                  className="w-16 h-11 rounded-lg flex items-center justify-center text-[11px] font-extrabold tracking-tight shrink-0 border border-white/10"
                  style={{
                    background: preset.previewBg,
                    color: preset.previewAccent,
                  }}
                >
                  {preset.name.split(' ')[0].toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">
                      {preset.name}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[#FBBF24]" />}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {preset.tagline}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  if (activeTab === 'audio') {
    return (
      <section
        aria-label="Audio and SFX"
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          setIsDraggingAudio(true);
        }}
        onDragLeave={() => setIsDraggingAudio(false)}
        onDrop={(e) => {
          setIsDraggingAudio(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            e.preventDefault();
            onImportAudioFiles(Array.from(e.dataTransfer.files));
          }
        }}
        style={{ width }}
        className={`shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0 transition-colors ${
          isDraggingAudio ? 'ring-2 ring-inset ring-[#6366F1]' : ''
        }`}
      >
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-white">Audio &amp; SFX</h2>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {audioTracks.length} tracks
          </span>
        </div>

        {/* Import Media Button for Audio Files */}
        <div className="p-3 border-b border-[#1E2433] shrink-0">
          <label className="w-full py-2.5 px-4 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer focus-within:ring-2 focus-within:ring-[#FBBF24]">
            <Upload className="w-3.5 h-3.5" />
            <span>Import Media</span>
            <input
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
              multiple
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (picked.length > 0) {
                  onImportAudioFiles(picked);
                }
              }}
              aria-label="Import audio files"
              className="sr-only"
            />
          </label>
          <p className="mt-2 text-[11px] text-center text-slate-400">
            {isDraggingAudio
              ? 'Release to import audio files'
              : 'Select or drop MP3, WAV, or M4A tracks'}
          </p>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
          {audioTracks.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
              <Volume2 className="w-5 h-5 text-slate-500 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-300">
                No audio tracks imported yet
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Click Import Media or drop audio files above to list them here.
              </p>
            </div>
          ) : (
            audioTracks.map((track) => {
              const active = track.id === activeAudioId;
              return (
                <div
                  key={track.id}
                  draggable={Boolean(track.audioUrl)}
                  onDragStart={(e) => {
                    if (!track.audioUrl) return;
                    e.dataTransfer.setData('application/x-captify-audio-id', track.id);
                    e.dataTransfer.setData('text/plain', track.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => onSelectAudio(track.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onSelectAudio(track.id);
                  }}
                  title="Click to select or drag onto timeline"
                  className={`group w-full text-left p-3 rounded-xl border cursor-grab active:cursor-grabbing transition-colors ${
                    active
                      ? 'bg-[#1E2433] border-[#6366F1]'
                      : 'bg-[#0B0E14]/60 border-[#1E2433] hover:border-[#2E374D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-600 group-hover:text-slate-400 shrink-0 transition-colors" />
                      <Volume2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-[#6366F1]' : 'text-slate-500'
                        }`}
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {track.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono-tabular text-slate-400">
                        {track.duration}
                      </span>
                      {track.audioUrl && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveAudio(track.id);
                          }}
                          title="Remove imported audio"
                          aria-label={`Remove ${track.title}`}
                          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-[#0B0E14] transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400 pl-5">
                    <span>{track.category}</span>
                    {track.bpm > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-mono-tabular">{track.bpm} BPM</span>
                      </>
                    )}
                    {track.fileSizeLabel && (
                      <>
                        <span>·</span>
                        <span className="font-mono-tabular">{track.fileSizeLabel}</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  }

  const handleCaptionFilePicked = async (file: File | undefined) => {
    if (!file) return;
    const res = await onUploadCaptionFile(file);
    setUploadFeedback(res);
  };

  const handleSubmitManualCaption = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!manualText.trim()) return;
    const parsedStart =
      manualStart.trim() !== '' && !Number.isNaN(Number(manualStart))
        ? Math.max(0, Number(manualStart))
        : undefined;
    const parsedDuration =
      manualDuration.trim() !== '' && !Number.isNaN(Number(manualDuration))
        ? Math.max(0.5, Number(manualDuration))
        : 2.5;
    onAddManualCaption({
      text: manualText,
      start: parsedStart,
      duration: parsedDuration,
      speaker: manualSpeaker,
    });
    setManualText('');
    setManualStart('');
  };

  // Default: Overhauled Transcript Panel (Resizable)
  return (
    <section
      aria-label="Transcript"
      style={{ width }}
      className="shrink-0 min-w-0 overflow-hidden bg-[#131722] flex flex-col min-h-0"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between shrink-0">
        <h2 className="text-sm font-semibold text-white tracking-tight">
          Transcript
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono-tabular text-slate-400">
            {segments.length} {segments.length === 1 ? 'caption' : 'captions'}
          </span>
          {segments.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearSegments();
                setUploadFeedback(null);
              }}
              className="text-[11px] font-medium text-slate-400 hover:text-rose-400 transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body: 3 Option Boxes + Caption Cards */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
        {/* Option 1 Box: Auto Caption */}
        <div
          className={`rounded-xl border transition-colors ${
            expandedOption === 'auto'
              ? 'bg-[#1E2433]/85 border-[#6366F1]'
              : 'bg-[#0B0E14]/65 border-[#1E2433] hover:border-[#2E374D]'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              setExpandedOption((cur) => (cur === 'auto' ? null : 'auto'))
            }
            aria-expanded={expandedOption === 'auto'}
            className="w-full p-3 flex items-center justify-between gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] rounded-xl"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#6366F1]/15 border border-[#6366F1]/30 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-[#818CF8]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold text-white block">
                  Auto Caption
                </span>
                <span className="text-[11px] text-slate-400 block truncate">
                  Generate timed captions automatically
                </span>
              </div>
            </div>
            {expandedOption === 'auto' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {expandedOption === 'auto' && (
            <div className="px-3 pb-3 pt-1 border-t border-[#1E2433]/80 space-y-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="auto-caption-lang"
                  className="text-[10px] font-medium text-slate-400 block"
                >
                  Spoken Language
                </label>
                <select
                  id="auto-caption-lang"
                  disabled={isTranscribing}
                  value={autoLanguage}
                  onChange={(e) => setAutoLanguage(e.target.value)}
                  className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] disabled:opacity-60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                >
                  <option value="English (US)">English (US)</option>
                  <option value="Spanish">Spanish</option>
                  <option value="French">French</option>
                  <option value="German">German</option>
                  <option value="Portuguese">Portuguese</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="auto-caption-whisper-model"
                  className="text-[10px] font-medium text-slate-400 block"
                >
                  Whisper Variant
                </label>
                <select
                  id="auto-caption-whisper-model"
                  disabled={isTranscribing}
                  value={whisperVariant}
                  onChange={(e) =>
                    setWhisperVariant(e.target.value as WhisperModelVariant)
                  }
                  className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] disabled:opacity-60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                >
                  <option value="tiny">Tiny (Fastest)</option>
                  <option value="base">Base (Balanced)</option>
                  <option value="small">Small (High Accuracy)</option>
                </select>
              </div>

              <button
                type="button"
                disabled={isTranscribing}
                onClick={() => {
                  void onAutoCaption(autoLanguage, whisperVariant);
                }}
                className="w-full py-2 px-3 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] disabled:opacity-60 disabled:pointer-events-none text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors shadow-sm"
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Transcribing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Generate Captions</span>
                  </>
                )}
              </button>

              {(isTranscribing || transcribeStatus) && (
                <div className="space-y-1.5">
                  {transcribeProgress !== null && isTranscribing && (
                    <div className="w-full h-1.5 rounded-full bg-[#0B0E14] overflow-hidden border border-[#1E2433]">
                      <div
                        style={{ width: `${transcribeProgress}%` }}
                        className="h-full bg-[#6366F1] transition-all duration-200"
                      />
                    </div>
                  )}
                  {transcribeStatus && (
                    <p
                      className={`text-[11px] leading-snug ${
                        isTranscribing ? 'text-slate-300' : 'text-emerald-400'
                      }`}
                    >
                      {transcribeStatus}
                    </p>
                  )}
                </div>
              )}

              {transcribeError && (
                <p className="text-[11px] leading-snug text-rose-400">
                  {transcribeError}
                </p>
              )}

              {srtDownloadUrl && !isTranscribing && (
                <a
                  href={srtDownloadUrl}
                  download={srtFileName}
                  className="w-full py-1.5 px-2.5 rounded-lg bg-[#0B0E14] border border-[#283044] hover:border-[#6366F1] text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[#FBBF24]" />
                  <span>Download .SRT</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Option 2 Box: Upload Caption File */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingCaptionFile(true);
          }}
          onDragLeave={() => setIsDraggingCaptionFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingCaptionFile(false);
            const file = e.dataTransfer.files?.[0];
            void handleCaptionFilePicked(file);
          }}
          className={`block rounded-xl border p-3 cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#6366F1] ${
            isDraggingCaptionFile
              ? 'bg-[#6366F1]/15 border-[#6366F1]'
              : 'bg-[#0B0E14]/65 border-[#1E2433] hover:border-[#2E374D]'
          }`}
        >
          <input
            type="file"
            accept=".srt,.vtt,.txt,.sub,.sbv,text/plain,text/vtt"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleCaptionFilePicked(file);
            }}
            aria-label="Upload caption file"
            className="sr-only"
          />
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#FBBF24]/15 border border-[#FBBF24]/30 flex items-center justify-center shrink-0">
                <FileUp className="w-4 h-4 text-[#FBBF24]" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold text-white block">
                  Upload Caption File
                </span>
                <span className="text-[11px] text-slate-400 block truncate">
                  {isDraggingCaptionFile
                    ? 'Drop .SRT, .VTT, or .TXT file'
                    : 'Import .SRT, .VTT, or .TXT subtitles'}
                </span>
              </div>
            </div>
            <span className="px-2 py-1 rounded-md bg-[#1E2433] border border-[#2C354B] text-[10px] font-semibold text-slate-200 shrink-0">
              Browse
            </span>
          </div>
          {uploadFeedback && (
            <p
              className={`mt-2 pt-2 border-t border-[#1E2433]/80 text-[11px] leading-snug ${
                uploadFeedback.ok ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {uploadFeedback.message}
            </p>
          )}
        </label>

        {/* Option 3 Box: Manual Caption */}
        <div
          className={`rounded-xl border transition-colors ${
            expandedOption === 'manual'
              ? 'bg-[#1E2433]/85 border-[#6366F1]'
              : 'bg-[#0B0E14]/65 border-[#1E2433] hover:border-[#2E374D]'
          }`}
        >
          <button
            type="button"
            onClick={() =>
              setExpandedOption((cur) => (cur === 'manual' ? null : 'manual'))
            }
            aria-expanded={expandedOption === 'manual'}
            className="w-full p-3 flex items-center justify-between gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] rounded-xl"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#1E2433] border border-[#2C354B] flex items-center justify-center shrink-0">
                <PenLine className="w-4 h-4 text-slate-200" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-semibold text-white block">
                  Manual Caption
                </span>
                <span className="text-[11px] text-slate-400 block truncate">
                  Write and time custom caption segments
                </span>
              </div>
            </div>
            {expandedOption === 'manual' ? (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {expandedOption === 'manual' && (
            <form
              onSubmit={handleSubmitManualCaption}
              className="px-3 pb-3 pt-1 border-t border-[#1E2433]/80 space-y-2.5"
            >
              <textarea
                rows={2}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmitManualCaption();
                  }
                }}
                placeholder="Type your caption text..."
                aria-label="Manual caption text"
                className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] rounded-lg p-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none resize-none"
              />

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label
                    htmlFor="manual-cap-start"
                    className="text-[10px] text-slate-400 block mb-0.5"
                  >
                    Start (s)
                  </label>
                  <input
                    id="manual-cap-start"
                    type="number"
                    min={0}
                    step={0.25}
                    value={manualStart}
                    onChange={(e) => setManualStart(e.target.value)}
                    placeholder="Auto"
                    className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] rounded-md px-2 py-1 text-[11px] font-mono-tabular text-slate-100 placeholder:text-slate-500 outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="manual-cap-dur"
                    className="text-[10px] text-slate-400 block mb-0.5"
                  >
                    Duration (s)
                  </label>
                  <input
                    id="manual-cap-dur"
                    type="number"
                    min={0.5}
                    step={0.5}
                    value={manualDuration}
                    onChange={(e) => setManualDuration(e.target.value)}
                    className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] rounded-md px-2 py-1 text-[11px] font-mono-tabular text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="manual-cap-speaker"
                    className="text-[10px] text-slate-400 block mb-0.5"
                  >
                    Speaker
                  </label>
                  <input
                    id="manual-cap-speaker"
                    type="text"
                    value={manualSpeaker}
                    onChange={(e) => setManualSpeaker(e.target.value)}
                    className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] rounded-md px-2 py-1 text-[11px] text-slate-100 outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!manualText.trim()}
                className="w-full py-2 px-3 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Caption</span>
              </button>
            </form>
          )}
        </div>

        {/* Active Captions List (shown once captions are created or uploaded) */}
        {segments.length > 0 && (
          <div className="pt-2 border-t border-[#1E2433] space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search captions..."
                aria-label="Search transcript"
                className="w-full bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none transition-colors"
              />
            </div>

            {filteredSegments.length === 0 ? (
              <div className="py-6 text-center px-3 rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
                <p className="text-xs font-medium text-slate-300">
                  No matching captions
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Clear your search filter to view all segments.
                </p>
              </div>
            ) : (
              filteredSegments.map((seg) => {
                const isActive = seg.id === activeSegmentId;
                const isEditing = editingId === seg.id;

                return (
                  <div
                    key={seg.id}
                    onClick={() => onSelectSegment(seg)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isEditing) {
                        onSelectSegment(seg);
                      }
                    }}
                    className={`p-3 rounded-xl border cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#1E2433] border-[#6366F1]'
                        : 'bg-[#0B0E14]/55 border-[#1E2433] hover:border-[#2E374D] hover:bg-[#1E2433]/40'
                    }`}
                  >
                    {/* Card Meta Row */}
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-mono-tabular text-slate-400">
                        {formatTimeMMSS(seg.start)} - {formatTimeMMSS(seg.end)}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#131722] border border-[#283044] text-[10px] font-medium text-slate-300">
                          <User className="w-2.5 h-2.5 text-slate-400" />
                          {seg.speaker}
                        </span>
                        <AudioLines
                          className={`w-3.5 h-3.5 ${
                            isActive ? 'text-[#FBBF24]' : 'text-slate-500'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSegment(seg.id);
                          }}
                          title="Delete caption"
                          aria-label="Delete caption"
                          className="p-0.5 rounded text-slate-500 hover:text-rose-400 transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Editable Text Body */}
                    {isEditing ? (
                      <textarea
                        autoFocus
                        rows={2}
                        value={seg.text}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => onUpdateSegmentText(seg.id, e.target.value)}
                        onBlur={() => setEditingId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            setEditingId(null);
                          }
                          if (e.key === 'Escape') {
                            setEditingId(null);
                          }
                        }}
                        className="w-full bg-[#0B0E14] border border-[#6366F1] rounded-md p-2 text-xs leading-relaxed text-white outline-none resize-none"
                      />
                    ) : (
                      <p
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingId(seg.id);
                        }}
                        title="Double-click to edit caption text"
                        className="text-xs leading-relaxed text-slate-200 select-text"
                      >
                        {styleConfig.autoEmojis && seg.emoji && (
                          <span className="mr-1">{seg.emoji}</span>
                        )}
                        {renderHighlightedText(seg)}
                      </p>
                    )}

                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-[10px] text-slate-500">
                        {isEditing ? 'Press Enter to save' : 'Double-click to edit'}
                      </span>
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingId(seg.id);
                          }}
                          className="text-[10px] font-medium text-slate-400 hover:text-[#6366F1] transition-colors"
                        >
                          Edit text
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </section>
  );
};
