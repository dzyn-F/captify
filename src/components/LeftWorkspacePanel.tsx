import React, { useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  FileUp,
  Film,
  GripVertical,
  Layers,
  PenLine,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  Volume2,
} from 'lucide-react';
import {
  AudioTrackItem,
  CaptionAnimationType,
  CaptionPreset,
  CaptionStyleConfig,
  MediaAssetItem,
  RailTab,
  TranscriptSegment,
} from '../types/editor';
import { formatTimeMMSS } from '../utils/timecode';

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
  onAutoCaption: (language: string) => ActionFeedback;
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
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isDraggingMedia, setIsDraggingMedia] = useState(false);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);

  // Overhauled Transcript panel state
  const [expandedOption, setExpandedOption] = useState<'auto' | 'manual' | null>(null);
  const [autoLanguage, setAutoLanguage] = useState<string>('English (US)');
  const [autoFeedback, setAutoFeedback] = useState<ActionFeedback | null>(null);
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
        className={`w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0 transition-colors ${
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
      <section className="w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0">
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

  if (activeTab === 'presets' || activeTab === 'style') {
    return (
      <section className="w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0">
        <div className="px-4 py-3.5 border-b border-[#1E2433] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">
            {activeTab === 'presets' ? 'Style Presets' : 'Quick Caption Styles'}
          </h2>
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
        className={`w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0 transition-colors ${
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

  // Default: Overhauled Transcript Panel (320px wide)
  return (
    <section
      aria-label="Transcript"
      className="w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0"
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
                setAutoFeedback(null);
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
                  value={autoLanguage}
                  onChange={(e) => setAutoLanguage(e.target.value)}
                  className="w-full bg-[#0B0E14] border border-[#283044] focus:border-[#6366F1] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                >
                  <option value="English (US)">English (US)</option>
                  <option value="Spanish">Spanish</option>
                  <option value="French">French</option>
                  <option value="German">German</option>
                  <option value="Portuguese">Portuguese</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  const res = onAutoCaption(autoLanguage);
                  setAutoFeedback(res);
                }}
                className="w-full py-2 px-3 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] active:bg-[#4F46E5] text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors shadow-sm"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate Captions</span>
              </button>

              {autoFeedback && (
                <p
                  className={`text-[11px] leading-snug ${
                    autoFeedback.ok ? 'text-emerald-400' : 'text-[#FBBF24]'
                  }`}
                >
                  {autoFeedback.message}
                </p>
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
