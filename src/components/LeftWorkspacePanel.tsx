import React, { useState } from 'react';
import {
  AudioLines,
  Check,
  Film,
  GripVertical,
  Layers,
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

interface LeftWorkspacePanelProps {
  activeTab: RailTab;
  segments: TranscriptSegment[];
  activeSegmentId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  autoGenerate: boolean;
  onToggleAutoGenerate: () => void;
  onSelectSegment: (segment: TranscriptSegment) => void;
  onUpdateSegmentText: (id: string, newText: string) => void;
  onAddSegment: () => void;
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
  autoGenerate,
  onToggleAutoGenerate,
  onSelectSegment,
  onUpdateSegmentText,
  onAddSegment,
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

  // Default: Interactive Transcript Panel (320px wide)
  return (
    <section
      aria-label="Interactive Transcript"
      className="w-[320px] shrink-0 bg-[#131722] border-r border-[#1E2433] flex flex-col min-h-0"
    >
      {/* Header & Controls */}
      <div className="p-3.5 border-b border-[#1E2433] space-y-3 shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white tracking-tight">
            Interactive Transcript
          </h2>
          <button
            type="button"
            onClick={onAddSegment}
            title="Add transcript segment"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1E2433] hover:bg-[#283044] text-[11px] font-medium text-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
          >
            <Plus className="w-3 h-3" />
            <span>Add</span>
          </button>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search transcript..."
            aria-label="Search transcript"
            className="w-full bg-[#0B0E14] border border-[#1E2433] focus:border-[#6366F1] rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none transition-colors"
          />
        </div>

        {/* Auto-Generate Captions Toggle Switch */}
        <div className="flex items-center justify-between pt-0.5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-[#6366F1]" />
            <span>Auto-Generate Captions</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoGenerate}
            aria-label="Auto-Generate Captions"
            onClick={onToggleAutoGenerate}
            className={`relative w-9 h-5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] ${
              autoGenerate ? 'bg-[#6366F1]' : 'bg-[#1E2433]'
            }`}
          >
            <span
              className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
                autoGenerate ? 'translate-x-[19px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Scrollable Transcript Cards List */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-2.5">
        {filteredSegments.length === 0 ? (
          <div className="py-10 text-center px-4 rounded-xl border border-dashed border-[#1E2433] bg-[#0B0E14]/40">
            <p className="text-xs font-medium text-slate-300">
              {segments.length === 0 ? 'No captions yet' : 'No matching captions'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {segments.length === 0
                ? 'Add a caption segment to start editing.'
                : 'Clear your search filter to view all segments.'}
            </p>
            {segments.length === 0 && (
              <button
                type="button"
                onClick={onAddSegment}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6366F1] hover:bg-[#5558E6] text-xs font-semibold text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Caption</span>
              </button>
            )}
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
    </section>
  );
};
