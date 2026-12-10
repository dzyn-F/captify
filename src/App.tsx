import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CAPTION_PRESETS,
  DEFAULT_STYLE_CONFIG,
  TOTAL_DURATION,
} from './data/mockEditorData';
import {
  AspectRatioOption,
  AudioTrackItem,
  CaptionPreset,
  CaptionStyleConfig,
  MediaAssetItem,
  RailTab,
  TimelineAudioClip,
  TimelineVideoClip,
  TopMode,
  TranscriptSegment,
} from './types/editor';
import { TopHeaderBar } from './components/TopHeaderBar';
import { LeftNavRail } from './components/LeftNavRail';
import { LeftWorkspacePanel } from './components/LeftWorkspacePanel';
import { CenterStageCanvas } from './components/CenterStageCanvas';
import { RightInspectorPanel } from './components/RightInspectorPanel';
import { BottomTimeline } from './components/BottomTimeline';
import { ExportModal } from './components/ExportModal';
import { formatTimeMMSS } from './utils/timecode';
import { resolveNonOverlappingStart } from './utils/timeline';
import { parseCaptionFileContent } from './utils/captionsParser';

interface EditorSnapshot {
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
}

export default function App() {
  const [projectName, setProjectName] = useState('Untitled Project (9:16)');
  const [activeMode, setActiveMode] = useState<TopMode>('editor');
  const [activeRailTab, setActiveRailTab] = useState<RailTab>('transcripts');

  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [styleConfig, setStyleConfig] = useState<CaptionStyleConfig>(DEFAULT_STYLE_CONFIG);

  // Undo / Redo stacks
  const [past, setPast] = useState<EditorSnapshot[]>([]);
  const [future, setFuture] = useState<EditorSnapshot[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);

  // Playback & Canvas state
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(85);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [isExpandedPreview, setIsExpandedPreview] = useState<boolean>(false);

  // Media & Audio library selection state
  const [mediaClips, setMediaClips] = useState<MediaAssetItem[]>([]);
  const [activeMediaId, setActiveMediaId] = useState<string>('');
  const [timelineVideoClips, setTimelineVideoClips] = useState<TimelineVideoClip[]>([]);
  const [selectedVideoClipId, setSelectedVideoClipId] = useState<string | null>(null);
  const [audioTracks, setAudioTracks] = useState<AudioTrackItem[]>([]);
  const [activeAudioId, setActiveAudioId] = useState<string>('');
  const [timelineAudioClips, setTimelineAudioClips] = useState<TimelineAudioClip[]>([]);
  const [selectedAudioClipId, setSelectedAudioClipId] = useState<string | null>(null);
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const audioPlayerRef = useRef<HTMLAudioElement>(null);

  const pushHistory = useCallback(
    (nextSegments: TranscriptSegment[], nextStyle: CaptionStyleConfig) => {
      setPast((prev) => [...prev.slice(-19), { segments, styleConfig }]);
      setFuture([]);
      setSegments(nextSegments);
      setStyleConfig(nextStyle);
    },
    [segments, styleConfig]
  );

  const handleUndo = () => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setFuture((prev) => [{ segments, styleConfig }, ...prev]);
    setPast((prev) => prev.slice(0, -1));
    setSegments(previous.segments);
    setStyleConfig(previous.styleConfig);
  };

  const handleRedo = () => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((prev) => [...prev, { segments, styleConfig }]);
    setFuture((prev) => prev.slice(1));
    setSegments(next.segments);
    setStyleConfig(next.styleConfig);
  };

  const activeMedia = useMemo(
    () => mediaClips.find((c) => c.id === activeMediaId) ?? mediaClips[0],
    [mediaClips, activeMediaId]
  );

  const activeTimelineVideo = useMemo(
    () =>
      timelineVideoClips.find(
        (clip) => currentTime >= clip.start && currentTime < clip.end
      ),
    [timelineVideoClips, currentTime]
  );

  const activeAudio = useMemo(
    () => audioTracks.find((a) => a.id === activeAudioId) ?? audioTracks[0],
    [audioTracks, activeAudioId]
  );

  const activeTimelineAudio = useMemo(
    () =>
      timelineAudioClips.find(
        (clip) => currentTime >= clip.start && currentTime < clip.end
      ),
    [timelineAudioClips, currentTime]
  );

  const playbackAudioUrl =
    timelineAudioClips.length > 0
      ? activeTimelineAudio?.audioUrl
      : activeAudio?.audioUrl;

  const targetAudioTime =
    timelineAudioClips.length > 0 && activeTimelineAudio
      ? Math.max(
          0,
          (activeTimelineAudio.sourceOffset ?? 0) +
            (currentTime - activeTimelineAudio.start)
        )
      : currentTime;

  const maxVideoEnd = timelineVideoClips.reduce(
    (max, clip) => Math.max(max, clip.end),
    0
  );
  const maxAudioEnd = timelineAudioClips.reduce(
    (max, clip) => Math.max(max, clip.end),
    0
  );
  const maxCaptionEnd = segments.reduce(
    (max, seg) => Math.max(max, seg.end),
    0
  );
  const effectiveDuration = Math.max(
    TOTAL_DURATION,
    maxVideoEnd,
    maxAudioEnd,
    maxCaptionEnd,
    activeMedia?.durationSeconds ?? 0,
    activeAudio?.durationSeconds ?? 0
  );

  // Sync imported audio playback with transport
  useEffect(() => {
    const audioEl = audioPlayerRef.current;
    if (!audioEl || !playbackAudioUrl) return;
    audioEl.volume = Math.min(1, Math.max(0, volume / 100));
    audioEl.muted = isMuted;
  }, [volume, isMuted, playbackAudioUrl]);

  useEffect(() => {
    const audioEl = audioPlayerRef.current;
    if (!audioEl || !playbackAudioUrl) return;
    if (isPlaying) {
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
  }, [isPlaying, playbackAudioUrl]);

  useEffect(() => {
    const audioEl = audioPlayerRef.current;
    if (!audioEl || !playbackAudioUrl) return;
    if (Math.abs(audioEl.currentTime - targetAudioTime) > 0.25) {
      audioEl.currentTime = targetAudioTime;
    }
  }, [targetAudioTime, playbackAudioUrl]);

  // Smooth playback loop
  useEffect(() => {
    if (!isPlaying) return;
    const interval = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.05;
        if (next >= effectiveDuration) {
          return 0;
        }
        return Number(next.toFixed(2));
      });
    }, 50);
    return () => window.clearInterval(interval);
  }, [isPlaying, effectiveDuration]);

  // Active segment strictly based on whether currentTime falls inside [start, end)
  const activeSegment = useMemo(() => {
    return segments.find(
      (seg) => currentTime >= seg.start && currentTime < seg.end
    );
  }, [segments, currentTime]);

  // Keep selected card synced during playback (and clear when playhead leaves captions)
  useEffect(() => {
    if (!isPlaying) return;
    const nextId = activeSegment?.id ?? null;
    if (nextId !== selectedSegmentId) {
      setSelectedSegmentId(nextId);
    }
  }, [isPlaying, activeSegment, selectedSegmentId]);

  const handleSelectSegment = (seg: TranscriptSegment) => {
    setSelectedSegmentId(seg.id);
    setSelectedVideoClipId(null);
    setSelectedAudioClipId(null);
    setCurrentTime(Number(Math.min(seg.end - 0.01, seg.start + 0.01).toFixed(2)));
  };

  const handleSelectVideoClip = (clip: TimelineVideoClip) => {
    setSelectedVideoClipId(clip.id);
    setSelectedAudioClipId(null);
    setSelectedSegmentId(null);
    setActiveMediaId(clip.mediaId);
    setProjectName(`${clip.title} (${aspectRatio})`);
    setCurrentTime(clip.start + 0.01);
    setIsPlaying(false);
  };

  const handleDropMediaToTimeline = (mediaId: string, dropTime: number) => {
    const media = mediaClips.find((m) => m.id === mediaId);
    if (!media || !media.videoUrl) return;
    const duration = media.durationSeconds ?? 8;
    const start = resolveNonOverlappingStart(dropTime, duration, timelineVideoClips);
    const end = Number((start + duration).toFixed(2));
    const newClip: TimelineVideoClip = {
      id: `tl-vid-${Date.now()}`,
      mediaId: media.id,
      title: media.title,
      videoUrl: media.videoUrl,
      start,
      end,
    };
    setTimelineVideoClips((prev) => [...prev, newClip]);
    setSelectedVideoClipId(newClip.id);
    setSelectedAudioClipId(null);
    setSelectedSegmentId(null);
    setActiveMediaId(media.id);
    setProjectName(`${media.title} (${aspectRatio})`);
    setCurrentTime(start);
    setIsPlaying(false);
  };

  const handleSelectAudioClip = (clip: TimelineAudioClip) => {
    setSelectedAudioClipId(clip.id);
    setSelectedVideoClipId(null);
    setSelectedSegmentId(null);
    setActiveAudioId(clip.audioId);
    setCurrentTime(clip.start + 0.01);
    setIsPlaying(false);
  };

  const handleDropAudioToTimeline = (audioId: string, dropTime: number) => {
    const track = audioTracks.find((a) => a.id === audioId);
    if (!track || !track.audioUrl) return;
    const duration = track.durationSeconds ?? 8;
    const start = resolveNonOverlappingStart(dropTime, duration, timelineAudioClips);
    const end = Number((start + duration).toFixed(2));
    const newClip: TimelineAudioClip = {
      id: `tl-aud-${Date.now()}`,
      audioId: track.id,
      title: track.title,
      audioUrl: track.audioUrl,
      start,
      end,
    };
    setTimelineAudioClips((prev) => [...prev, newClip]);
    setSelectedAudioClipId(newClip.id);
    setSelectedVideoClipId(null);
    setSelectedSegmentId(null);
    setActiveAudioId(track.id);
    setCurrentTime(start);
    setIsPlaying(false);
  };

  const handleMoveSegment = (id: string, newStart: number) => {
    const targetSeg = segments.find((seg) => seg.id === id);
    if (!targetSeg) return;
    const dur = Math.max(0.25, targetSeg.end - targetSeg.start);
    const start = resolveNonOverlappingStart(newStart, dur, segments, id);
    const nextSegments = segments.map((seg) =>
      seg.id === id
        ? {
            ...seg,
            start,
            end: Number((start + dur).toFixed(2)),
          }
        : seg
    );
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(id);
    setSelectedVideoClipId(null);
    setSelectedAudioClipId(null);
  };

  const handleMoveVideoClip = (id: string, newStart: number) => {
    setTimelineVideoClips((prev) => {
      const targetClip = prev.find((c) => c.id === id);
      if (!targetClip) return prev;
      const dur = Math.max(0.25, targetClip.end - targetClip.start);
      const start = resolveNonOverlappingStart(newStart, dur, prev, id);
      return prev.map((clip) =>
        clip.id === id
          ? {
              ...clip,
              start,
              end: Number((start + dur).toFixed(2)),
            }
          : clip
      );
    });
    setSelectedVideoClipId(id);
    setSelectedAudioClipId(null);
    setSelectedSegmentId(null);
  };

  const handleMoveAudioClip = (id: string, newStart: number) => {
    setTimelineAudioClips((prev) => {
      const targetClip = prev.find((c) => c.id === id);
      if (!targetClip) return prev;
      const dur = Math.max(0.25, targetClip.end - targetClip.start);
      const start = resolveNonOverlappingStart(newStart, dur, prev, id);
      return prev.map((clip) =>
        clip.id === id
          ? {
              ...clip,
              start,
              end: Number((start + dur).toFixed(2)),
            }
          : clip
      );
    });
    setSelectedAudioClipId(id);
    setSelectedVideoClipId(null);
    setSelectedSegmentId(null);
  };

  const handleUpdateSegmentText = (id: string, newText: string) => {
    const nextSegments = segments.map((seg) =>
      seg.id === id ? { ...seg, text: newText } : seg
    );
    pushHistory(nextSegments, styleConfig);
  };

  const handleAutoCaption = (
    language: string
  ): { ok: boolean; message: string } => {
    const hasTimelineMedia =
      timelineVideoClips.length > 0 ||
      timelineAudioClips.length > 0 ||
      Boolean(activeMedia?.videoUrl) ||
      Boolean(activeAudio?.audioUrl);

    if (!hasTimelineMedia) {
      return {
        ok: false,
        message: 'Import or place a video or audio clip first to auto-caption.',
      };
    }

    // Build timed segments aligned to the loaded video/audio span
    const sourceRanges =
      timelineVideoClips.length > 0
        ? timelineVideoClips.map((c) => ({ start: c.start, end: c.end, title: c.title }))
        : timelineAudioClips.length > 0
        ? timelineAudioClips.map((c) => ({ start: c.start, end: c.end, title: c.title }))
        : [
            {
              start: 0,
              end:
                activeMedia?.durationSeconds ??
                activeAudio?.durationSeconds ??
                TOTAL_DURATION,
              title: activeMedia?.title ?? activeAudio?.title ?? 'Clip',
            },
          ];

    const phrasePool: Record<string, string[]> = {
      'English (US)': [
        'Welcome back — let us jump straight into this clip',
        'Pay close attention to this key moment right here',
        'Here is how everything comes together on screen',
        'Stay tuned for the final reveal at the end',
      ],
      Spanish: [
        'Bienvenidos de nuevo — vamos directo al contenido',
        'Presta mucha atención a este momento clave',
        'Así es como todo encaja perfectamente aquí',
        'Quédate hasta el final para ver el resultado',
      ],
      French: [
        'Bienvenue — passons directement à cet extrait',
        'Regardez bien ce moment important juste ici',
        'Voici comment tout prend forme à l’écran',
        'Restez jusqu’à la fin pour la suite',
      ],
      German: [
        'Willkommen zurück — starten wir direkt in den Clip',
        'Achte genau auf diesen entscheidenden Moment hier',
        'So fügt sich am Ende alles perfekt zusammen',
        'Bleib dran bis zum finalen Ergebnis',
      ],
      Portuguese: [
        'Bem-vindo de volta — vamos direto para este clipe',
        'Preste atenção neste momento principal aqui',
        'Veja como tudo se conecta perfeitamente na tela',
        'Fique até o final para conferir o resultado',
      ],
    };

    const phrases = phrasePool[language] ?? phrasePool['English (US)'];
    const generated: TranscriptSegment[] = [];
    let phraseIdx = 0;

    for (const range of sourceRanges) {
      let cursor = range.start;
      while (cursor < range.end - 0.5) {
        const segEnd = Number(Math.min(range.end, cursor + 3).toFixed(2));
        const text = phrases[phraseIdx % phrases.length];
        const words = text
          .split(/\s+/)
          .filter((w) => w.replace(/[^a-zA-Z0-9]/g, '').length >= 5);
        generated.push({
          id: `seg-auto-${Date.now()}-${generated.length + 1}`,
          start: Number(cursor.toFixed(2)),
          end: segEnd,
          speaker: 'Speaker 1',
          text,
          highlightWords: words.slice(0, 2),
        });
        cursor = segEnd;
        phraseIdx += 1;
      }
    }

    if (generated.length === 0) {
      return {
        ok: false,
        message: 'Selected media clip is too short to auto-caption.',
      };
    }

    pushHistory(generated, styleConfig);
    setSelectedSegmentId(generated[0].id);
    setSelectedVideoClipId(null);
    setSelectedAudioClipId(null);
    setCurrentTime(generated[0].start + 0.05);
    return {
      ok: true,
      message: `Generated ${generated.length} timed captions (${language}).`,
    };
  };

  const handleUploadCaptionFile = async (
    file: File
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const text = await file.text();
      const parsed = parseCaptionFileContent(text, file.name);
      if (parsed.length === 0) {
        return {
          ok: false,
          message: 'No valid caption cues were found in that file.',
        };
      }

      // Normalize sequential non-overlapping placement
      const normalized: TranscriptSegment[] = [];
      for (const seg of parsed) {
        const dur = Math.max(0.5, seg.end - seg.start);
        const safeStart = resolveNonOverlappingStart(seg.start, dur, normalized);
        normalized.push({
          ...seg,
          start: safeStart,
          end: Number((safeStart + dur).toFixed(2)),
        });
      }

      pushHistory(normalized, styleConfig);
      setSelectedSegmentId(normalized[0].id);
      setSelectedVideoClipId(null);
      setSelectedAudioClipId(null);
      setCurrentTime(normalized[0].start + 0.05);
      return {
        ok: true,
        message: `Loaded ${normalized.length} captions from ${file.name}.`,
      };
    } catch {
      return {
        ok: false,
        message: 'Could not read that caption file.',
      };
    }
  };

  const handleAddManualCaption = (payload: {
    text: string;
    start?: number;
    duration?: number;
    speaker?: string;
  }) => {
    const cleanText = payload.text.trim();
    if (!cleanText) return;
    const duration = Math.max(0.5, payload.duration ?? 2.5);
    const maxEnd = segments.reduce((max, s) => Math.max(max, s.end), 0);
    const desiredStart = payload.start ?? maxEnd;
    const start = resolveNonOverlappingStart(desiredStart, duration, segments);
    const end = Number((start + duration).toFixed(2));
    const highlightWords = cleanText
      .split(/\s+/)
      .filter((w) => w.replace(/[^a-zA-Z0-9]/g, '').length >= 5)
      .slice(0, 2);

    const newSeg: TranscriptSegment = {
      id: `seg-man-${Date.now()}`,
      start,
      end,
      speaker: payload.speaker?.trim() || 'Speaker 1',
      text: cleanText,
      highlightWords,
    };
    const nextSegments = [...segments, newSeg].sort((a, b) => a.start - b.start);
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(newSeg.id);
    setSelectedVideoClipId(null);
    setSelectedAudioClipId(null);
    setCurrentTime(newSeg.start + 0.05);
  };

  const handleDeleteSegment = (id: string) => {
    const nextSegments = segments.filter((s) => s.id !== id);
    pushHistory(nextSegments, styleConfig);
    if (selectedSegmentId === id) {
      setSelectedSegmentId(nextSegments[0]?.id ?? null);
    }
  };

  const handleClearSegments = () => {
    if (segments.length === 0) return;
    pushHistory([], styleConfig);
    setSelectedSegmentId(null);
  };

  const handleSplitAtPlayhead = () => {
    if (selectedVideoClipId) {
      const targetClip = timelineVideoClips.find(
        (c) =>
          c.id === selectedVideoClipId &&
          currentTime > c.start + 0.35 &&
          currentTime < c.end - 0.35
      );
      if (targetClip) {
        const splitTime = Number(currentTime.toFixed(2));
        const firstHalf: TimelineVideoClip = {
          ...targetClip,
          end: splitTime,
        };
        const secondHalf: TimelineVideoClip = {
          ...targetClip,
          id: `${targetClip.id}-split-${Date.now()}`,
          start: splitTime,
          sourceOffset: Number(
            ((targetClip.sourceOffset ?? 0) + (splitTime - targetClip.start)).toFixed(2)
          ),
        };
        setTimelineVideoClips((prev) =>
          prev.flatMap((c) => (c.id === targetClip.id ? [firstHalf, secondHalf] : [c]))
        );
        setSelectedVideoClipId(secondHalf.id);
        return;
      }
    }

    if (selectedAudioClipId) {
      const targetAudio = timelineAudioClips.find(
        (c) =>
          c.id === selectedAudioClipId &&
          currentTime > c.start + 0.35 &&
          currentTime < c.end - 0.35
      );
      if (targetAudio) {
        const splitTime = Number(currentTime.toFixed(2));
        const firstHalf: TimelineAudioClip = {
          ...targetAudio,
          end: splitTime,
        };
        const secondHalf: TimelineAudioClip = {
          ...targetAudio,
          id: `${targetAudio.id}-split-${Date.now()}`,
          start: splitTime,
          sourceOffset: Number(
            ((targetAudio.sourceOffset ?? 0) + (splitTime - targetAudio.start)).toFixed(2)
          ),
        };
        setTimelineAudioClips((prev) =>
          prev.flatMap((c) => (c.id === targetAudio.id ? [firstHalf, secondHalf] : [c]))
        );
        setSelectedAudioClipId(secondHalf.id);
        return;
      }
    }

    const target = segments.find(
      (seg) => currentTime > seg.start + 0.35 && currentTime < seg.end - 0.35
    );
    if (!target) return;

    const words = target.text.split(' ');
    const splitWordIdx = Math.max(1, Math.floor(words.length / 2));
    const firstText = words.slice(0, splitWordIdx).join(' ');
    const secondText = words.slice(splitWordIdx).join(' ') || target.text;

    const firstHalf: TranscriptSegment = {
      ...target,
      end: Number(currentTime.toFixed(2)),
      text: firstText,
    };
    const secondHalf: TranscriptSegment = {
      ...target,
      id: `${target.id}-split-${Date.now()}`,
      start: Number(currentTime.toFixed(2)),
      text: secondText,
    };

    const nextSegments = segments.flatMap((seg) =>
      seg.id === target.id ? [firstHalf, secondHalf] : [seg]
    );
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(secondHalf.id);
  };

  const handleDeleteSelected = () => {
    if (selectedVideoClipId) {
      setTimelineVideoClips((prev) =>
        prev.filter((c) => c.id !== selectedVideoClipId)
      );
      setSelectedVideoClipId(null);
      return;
    }
    if (selectedAudioClipId) {
      setTimelineAudioClips((prev) =>
        prev.filter((c) => c.id !== selectedAudioClipId)
      );
      setSelectedAudioClipId(null);
      return;
    }
    if (!selectedSegmentId) return;
    const nextSegments = segments.filter((s) => s.id !== selectedSegmentId);
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(nextSegments[0]?.id ?? null);
  };

  const handleChangeStyle = (patch: Partial<CaptionStyleConfig>) => {
    const nextStyle = { ...styleConfig, ...patch };
    pushHistory(segments, nextStyle);
  };

  const handleApplyPreset = (preset: CaptionPreset) => {
    const nextStyle: CaptionStyleConfig = {
      ...styleConfig,
      ...preset.config,
      presetId: preset.id,
    };
    pushHistory(segments, nextStyle);
  };

  const handleResetStyle = () => {
    pushHistory(segments, DEFAULT_STYLE_CONFIG);
  };

  const handleModeChange = (mode: TopMode) => {
    setActiveMode(mode);
    if (mode === 'export') {
      setIsExportOpen(true);
    }
  };

  const handleSelectMedia = (clip: MediaAssetItem) => {
    setActiveMediaId(clip.id);
    setProjectName(`${clip.title} (${aspectRatio})`);
    setCurrentTime(0);
    setIsPlaying(false);
  };

  const handleImportMediaFiles = (files: File[]) => {
    const videoFiles = files.filter((file) =>
      file.type.startsWith('video/') ||
      file.type === '' ||
      /\.(mp4|mov|webm|mkv|m4v|avi|wmv|flv|mpeg|mpg|3gp|ogv)$/i.test(file.name)
    );
    if (videoFiles.length === 0) return;

    videoFiles.forEach((file, idx) => {
      const objectUrl = URL.createObjectURL(file);
      const id = `import-${Date.now()}-${idx}`;
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const newClip: MediaAssetItem = {
        id,
        title: file.name,
        duration: '00:24',
        resolution: 'Video',
        fileSizeLabel: `${sizeMb} MB`,
        videoUrl: objectUrl,
        sceneTheme: 'studio',
      };

      setMediaClips((prev) => [newClip, ...prev]);

      if (idx === 0) {
        setActiveMediaId(id);
        setProjectName(`${file.name} (${aspectRatio})`);
        setCurrentTime(0);
        setIsPlaying(false);
      }

      // Probe video metadata for duration & resolution
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.src = objectUrl;
      probe.onloadedmetadata = () => {
        const dur = Number.isFinite(probe.duration) && probe.duration > 0
          ? probe.duration
          : TOTAL_DURATION;
        const w = probe.videoWidth;
        const h = probe.videoHeight;
        setMediaClips((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  duration: formatTimeMMSS(dur),
                  durationSeconds: Math.max(4, Math.round(dur)),
                  resolution: w && h ? `${w}×${h}` : item.resolution,
                }
              : item
          )
        );
        probe.removeAttribute('src');
        probe.load();
      };
      probe.onerror = () => {
        probe.removeAttribute('src');
      };
    });
  };

  const handleRemoveMedia = (id: string) => {
    const target = mediaClips.find((c) => c.id === id);
    if (target?.videoUrl) {
      URL.revokeObjectURL(target.videoUrl);
    }
    setTimelineVideoClips((prev) => prev.filter((c) => c.mediaId !== id));
    setMediaClips((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeMediaId === id) {
        if (next[0]) {
          setActiveMediaId(next[0].id);
          setProjectName(`${next[0].title} (${aspectRatio})`);
        } else {
          setActiveMediaId('');
          setProjectName(`Untitled Project (${aspectRatio})`);
        }
        setCurrentTime(0);
        setIsPlaying(false);
      }
      return next;
    });
  };

  const handleImportAudioFiles = (files: File[]) => {
    const audioFiles = files.filter((file) =>
      file.type.startsWith('audio/') ||
      /\.(mp3|wav|m4a|aac|ogg|flac|wma)$/i.test(file.name)
    );
    if (audioFiles.length === 0) return;

    audioFiles.forEach((file, idx) => {
      const objectUrl = URL.createObjectURL(file);
      const id = `audio-import-${Date.now()}-${idx}`;
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const newTrack: AudioTrackItem = {
        id,
        title: file.name,
        category: 'Imported Audio',
        bpm: 0,
        duration: '00:24',
        fileSizeLabel: `${sizeMb} MB`,
        audioUrl: objectUrl,
      };

      setAudioTracks((prev) => [newTrack, ...prev]);

      if (idx === 0) {
        setActiveAudioId(id);
      }

      const probe = new Audio(objectUrl);
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        const dur = Number.isFinite(probe.duration) && probe.duration > 0
          ? probe.duration
          : TOTAL_DURATION;
        setAudioTracks((prev) =>
          prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  duration: formatTimeMMSS(dur),
                  durationSeconds: Math.max(4, Math.round(dur)),
                }
              : item
          )
        );
      };
    });
  };

  const handleRemoveAudio = (id: string) => {
    const target = audioTracks.find((a) => a.id === id);
    if (target?.audioUrl) {
      URL.revokeObjectURL(target.audioUrl);
    }
    setTimelineAudioClips((prev) => prev.filter((c) => c.audioId !== id));
    setSelectedAudioClipId((prev) => {
      const targetClip = timelineAudioClips.find((c) => c.id === prev);
      return targetClip?.audioId === id ? null : prev;
    });
    setAudioTracks((prev) => {
      const next = prev.filter((a) => a.id !== id);
      if (activeAudioId === id) {
        setActiveAudioId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B0E14] text-slate-100">
      {/* 1. Top Header Bar */}
      <TopHeaderBar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        statusLabel="Ready"
        activeMode={activeMode}
        onModeChange={handleModeChange}
        onExportClick={() => setIsExportOpen(true)}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 2. Left Vertical Navigation Rail */}
        <LeftNavRail
          activeTab={activeRailTab}
          onSelectTab={setActiveRailTab}
        />

        {/* Center Workspace + Bottom Multi-Track Timeline */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* 3. Left Workspace Panel (320px wide) */}
            {!isExpandedPreview && (
              <LeftWorkspacePanel
                activeTab={activeRailTab}
                segments={segments}
                activeSegmentId={activeSegment?.id ?? selectedSegmentId}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onSelectSegment={handleSelectSegment}
                onUpdateSegmentText={handleUpdateSegmentText}
                onAutoCaption={handleAutoCaption}
                onUploadCaptionFile={handleUploadCaptionFile}
                onAddManualCaption={handleAddManualCaption}
                onDeleteSegment={handleDeleteSegment}
                onClearSegments={handleClearSegments}
                mediaClips={mediaClips}
                activeMediaId={activeMediaId}
                onSelectMedia={handleSelectMedia}
                onImportMediaFiles={handleImportMediaFiles}
                onRemoveMedia={handleRemoveMedia}
                styleConfig={styleConfig}
                onChangeStyleConfig={handleChangeStyle}
                presets={CAPTION_PRESETS}
                onApplyPreset={handleApplyPreset}
                audioTracks={audioTracks}
                activeAudioId={activeAudioId}
                onSelectAudio={setActiveAudioId}
                onImportAudioFiles={handleImportAudioFiles}
                onRemoveAudio={handleRemoveAudio}
              />
            )}

            {/* 4. Center Stage Canvas */}
            <CenterStageCanvas
              currentTime={currentTime}
              totalDuration={effectiveDuration}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSeek={(t) => setCurrentTime(t)}
              volume={volume}
              isMuted={isMuted}
              onVolumeChange={(v) => {
                setVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              onToggleMute={() => setIsMuted((m) => !m)}
              aspectRatio={aspectRatio}
              onAspectRatioChange={setAspectRatio}
              zoomPercent={zoomPercent}
              onZoomChange={setZoomPercent}
              activeSegment={activeSegment}
              styleConfig={styleConfig}
              videoUrl={
                timelineVideoClips.length > 0
                  ? activeTimelineVideo?.videoUrl
                  : activeMedia?.videoUrl
              }
              videoTimeOffset={
                timelineVideoClips.length > 0 && activeTimelineVideo
                  ? Math.max(
                      0,
                      (activeTimelineVideo.sourceOffset ?? 0) +
                        (currentTime - activeTimelineVideo.start)
                    )
                  : undefined
              }
              onOpenMediaTab={() => setActiveRailTab('media')}
              activeMode={activeMode}
              isExpandedPreview={isExpandedPreview}
              onToggleExpandedPreview={() => setIsExpandedPreview((e) => !e)}
            />
          </div>

          {/* 6. Bottom Multi-Track Timeline (240px height) */}
          {!isExpandedPreview && (
            <BottomTimeline
              segments={segments}
              selectedSegmentId={activeSegment?.id ?? selectedSegmentId}
              onSelectSegment={handleSelectSegment}
              onMoveSegment={handleMoveSegment}
              videoClips={timelineVideoClips}
              selectedVideoClipId={selectedVideoClipId}
              onSelectVideoClip={handleSelectVideoClip}
              onDropMediaToTimeline={handleDropMediaToTimeline}
              onMoveVideoClip={handleMoveVideoClip}
              audioClips={timelineAudioClips}
              selectedAudioClipId={selectedAudioClipId}
              onSelectAudioClip={handleSelectAudioClip}
              onDropAudioToTimeline={handleDropAudioToTimeline}
              onMoveAudioClip={handleMoveAudioClip}
              currentTime={currentTime}
              totalDuration={effectiveDuration}
              onSeek={(t) => setCurrentTime(t)}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onDeleteSelected={handleDeleteSelected}
              isPlaying={isPlaying}
            />
          )}
        </div>

        {/* 5. Right Inspector Panel (320px wide) */}
        {!isExpandedPreview && (
          <RightInspectorPanel
            styleConfig={styleConfig}
            presets={CAPTION_PRESETS}
            onApplyPreset={handleApplyPreset}
            onChangeStyle={handleChangeStyle}
            onResetStyle={handleResetStyle}
          />
        )}
      </div>

      {/* Hidden audio element for imported track playback */}
      {playbackAudioUrl && (
        <audio
          key={playbackAudioUrl}
          ref={audioPlayerRef}
          src={playbackAudioUrl}
          loop={timelineAudioClips.length === 0}
          onLoadedData={(e) => {
            const audioEl = e.currentTarget;
            audioEl.volume = Math.min(1, Math.max(0, volume / 100));
            audioEl.muted = isMuted;
            if (targetAudioTime > 0) {
              audioEl.currentTime = targetAudioTime;
            }
            if (isPlaying) {
              audioEl.play().catch(() => {});
            }
          }}
        />
      )}

      {/* Export Dialog */}
      <ExportModal
        isOpen={isExportOpen}
        onClose={() => {
          setIsExportOpen(false);
          if (activeMode === 'export') setActiveMode('editor');
        }}
        projectName={projectName}
        aspectRatio={aspectRatio}
      />
    </div>
  );
}
