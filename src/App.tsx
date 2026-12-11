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
  SourceCutClip,
  SourceTrimRange,
  TimelineAudioClip,
  TimelineVideoClip,
  TopMode,
  TranscriptSegment,
  WhisperModelVariant,
} from './types/editor';
import { TopHeaderBar } from './components/TopHeaderBar';
import { LeftNavRail } from './components/LeftNavRail';
import { LeftWorkspacePanel } from './components/LeftWorkspacePanel';
import { CenterStageCanvas } from './components/CenterStageCanvas';
import { RightInspectorPanel } from './components/RightInspectorPanel';
import { BottomTimeline } from './components/BottomTimeline';
import { ExportModal } from './components/ExportModal';
import { SourceWorkspace } from './components/SourceWorkspace';
import { ResizeHandle } from './components/ResizeHandle';
import { useResizablePanels } from './utils/panelLayout';
import { formatTimeMMSS } from './utils/timecode';
import { resolveNonOverlappingStart } from './utils/timeline';
import {
  buildSrtFromChunks,
  parseCaptionFileContent,
  regroupSegmentsByWordCount,
  type WhisperChunk,
} from './utils/captionsParser';
import {
  extractTimelineMono16kAudio,
  type TimelineAudioRange,
  type TimelineAudioSourceClip,
} from './utils/audioExtractor';

interface EditorSnapshot {
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
}

export default function App() {
  const [projectName, setProjectName] = useState('Untitled Project (9:16)');
  const [activeMode, setActiveMode] = useState<TopMode>('editor');
  const [activeRailTab, setActiveRailTab] = useState<RailTab>('transcripts');

  const {
    sizes: panelSizes,
    bounds: panelBounds,
    updateLeftWidth,
    updateRightWidth,
    updateTimelineHeight,
    resetLeftWidth,
    resetRightWidth,
    resetTimelineHeight,
  } = useResizablePanels(activeMode !== 'source');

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
  const [sourceTrimsByMedia, setSourceTrimsByMedia] = useState<
    Record<string, SourceTrimRange>
  >({});
  const [sourceCutsByMedia, setSourceCutsByMedia] = useState<
    Record<string, SourceCutClip[]>
  >({});
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const audioPlayerRef = useRef<HTMLAudioElement>(null);

  // Client-side Whisper transcription state & worker ref
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [transcribeStatus, setTranscribeStatus] = useState<string | null>(null);
  const [transcribeProgress, setTranscribeProgress] = useState<number | null>(null);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [srtDownloadUrl, setSrtDownloadUrl] = useState<string | null>(null);
  const [srtFileName, setSrtFileName] = useState<string>('captions.srt');
  const transcribeWorkerRef = useRef<Worker | null>(null);
  const srtUrlRef = useRef<string | null>(null);
  const lastAsrSourceRef = useRef<{
    chunks: WhisperChunk[];
    text: string;
    durationSeconds: number;
    activeRanges: TimelineAudioRange[];
    baseName: string;
  } | null>(null);
  const sourceSegmentsRef = useRef<TranscriptSegment[] | null>(null);

  useEffect(() => {
    return () => {
      transcribeWorkerRef.current?.terminate();
      transcribeWorkerRef.current = null;
      if (srtUrlRef.current) {
        URL.revokeObjectURL(srtUrlRef.current);
        srtUrlRef.current = null;
      }
    };
  }, []);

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

  const handleDropMediaToTimeline = (
    mediaId: string,
    dropTime: number,
    trim?: { sourceOffset: number; duration: number; label?: string }
  ) => {
    const media = mediaClips.find((m) => m.id === mediaId);
    if (!media || !media.videoUrl) return;
    const duration = trim
      ? Math.max(0.3, trim.duration)
      : media.durationSeconds ?? 8;
    const sourceOffset = trim ? Math.max(0, trim.sourceOffset) : 0;
    const start = resolveNonOverlappingStart(dropTime, duration, timelineVideoClips);
    const end = Number((start + duration).toFixed(2));
    const newClip: TimelineVideoClip = {
      id: `tl-vid-${Date.now()}`,
      mediaId: media.id,
      title: trim?.label ? `${media.title} · ${trim.label}` : media.title,
      videoUrl: media.videoUrl,
      start,
      end,
      sourceOffset,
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
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = nextSegments;
    pushHistory(nextSegments, styleConfig);
  };

  const transcribe = async (
    language: string,
    modelVariant: WhisperModelVariant = 'base'
  ): Promise<void> => {
    if (isTranscribing) return;

    const timelineVideoSources: TimelineAudioSourceClip[] =
      timelineVideoClips.length > 0
        ? [...timelineVideoClips]
            .sort((a, b) => a.start - b.start)
            .map((clip) => {
              const media = mediaClips.find((m) => m.id === clip.mediaId);
              return {
                file: media?.file,
                url: clip.videoUrl,
                start: clip.start,
                end: clip.end,
                sourceOffset: clip.sourceOffset ?? 0,
              };
            })
        : [];

    const timelineAudioSources: TimelineAudioSourceClip[] =
      timelineAudioClips.length > 0
        ? [...timelineAudioClips]
            .sort((a, b) => a.start - b.start)
            .map((clip) => {
              const track = audioTracks.find((a) => a.id === clip.audioId);
              return {
                file: track?.file,
                url: clip.audioUrl,
                start: clip.start,
                end: clip.end,
                sourceOffset: clip.sourceOffset ?? 0,
              };
            })
        : [];

    const selectedTimelineClip = selectedVideoClipId
      ? timelineVideoClips.find((c) => c.id === selectedVideoClipId)
      : undefined;

    const targetMedia =
      (selectedTimelineClip
        ? mediaClips.find((m) => m.id === selectedTimelineClip.mediaId)
        : undefined) ?? activeMedia;

    const fallbackSourceClips: TimelineAudioSourceClip[] =
      timelineVideoSources.length > 0
        ? timelineVideoSources
        : timelineAudioSources.length > 0
        ? timelineAudioSources
        : targetMedia && (targetMedia.file || targetMedia.videoUrl)
        ? [
            {
              file: targetMedia.file,
              url: targetMedia.videoUrl,
              start: 0,
              sourceOffset: 0,
            },
          ]
        : activeAudio && (activeAudio.file || activeAudio.audioUrl)
        ? [
            {
              file: activeAudio.file,
              url: activeAudio.audioUrl,
              start: 0,
              sourceOffset: 0,
            },
          ]
        : [];

    if (fallbackSourceClips.length === 0) {
      setTranscribeError('No video selected. Import and select a video clip first.');
      setTranscribeStatus(null);
      setTranscribeProgress(null);
      return;
    }

    const languageMap: Record<string, string> = {
      'English (US)': 'english',
      Spanish: 'spanish',
      French: 'french',
      German: 'german',
      Portuguese: 'portuguese',
    };
    const whisperLang = languageMap[language] ?? 'english';

    if (srtUrlRef.current) {
      URL.revokeObjectURL(srtUrlRef.current);
      srtUrlRef.current = null;
    }
    setSrtDownloadUrl(null);
    setTranscribeError(null);
    setTranscribeProgress(0);
    setTranscribeStatus(
      timelineVideoSources.length > 0
        ? 'Extracting 16 kHz audio from timeline clips...'
        : 'Extracting 16 kHz mono audio...'
    );
    setIsTranscribing(true);

    try {
      let extracted;
      try {
        extracted = await extractTimelineMono16kAudio(fallbackSourceClips);
      } catch (primaryErr) {
        if (timelineVideoSources.length > 0 && timelineAudioSources.length > 0) {
          extracted = await extractTimelineMono16kAudio(timelineAudioSources);
        } else {
          throw primaryErr;
        }
      }

      const { audio, durationSeconds, activeRanges } = extracted;

      if (!transcribeWorkerRef.current) {
        transcribeWorkerRef.current = new Worker(
          new URL('./workers/transcribeWorker.ts', import.meta.url),
          { type: 'module' }
        );
      }
      const worker = transcribeWorkerRef.current;
      const requestId = `tx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      const result = await new Promise<{
        text: string;
        chunks: WhisperChunk[];
        device: string;
      }>((resolve, reject) => {
        const cleanup = () => {
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleWorkerError);
        };

        const handleMessage = (
          event: MessageEvent<{
            type: 'status' | 'progress' | 'result' | 'error';
            requestId?: string;
            status?: string;
            progress?: number;
            message?: string;
            text?: string;
            chunks?: WhisperChunk[];
            device?: string;
          }>
        ) => {
          const data = event.data;
          if (!data || data.requestId !== requestId) return;

          if (data.type === 'status' || data.type === 'progress') {
            if (data.message) setTranscribeStatus(data.message);
            if (typeof data.progress === 'number') {
              setTranscribeProgress(data.progress);
            }
          } else if (data.type === 'result') {
            cleanup();
            resolve({
              text: data.text ?? '',
              chunks: data.chunks ?? [],
              device: data.device ?? 'wasm',
            });
          } else if (data.type === 'error') {
            cleanup();
            reject(new Error(data.message || 'Transcription failed.'));
          }
        };

        const handleWorkerError = (err: ErrorEvent) => {
          cleanup();
          reject(new Error(err.message || 'Transcription worker encountered an error.'));
        };

        worker.addEventListener('message', handleMessage);
        worker.addEventListener('error', handleWorkerError);
        worker.postMessage(
          {
            type: 'transcribe',
            requestId,
            audio,
            language: whisperLang,
            modelVariant,
            activeRanges,
          },
          [audio.buffer]
        );
      });

      const { srtText, segments: timelineSegments } = buildSrtFromChunks(
        result.chunks,
        result.text,
        durationSeconds,
        styleConfig.wordsPerCaption,
        activeRanges
      );

      if (timelineSegments.length === 0 || !srtText) {
        throw new Error('No speech was detected in this video.');
      }

      const rawBaseTitle =
        targetMedia?.title ||
        timelineVideoClips[0]?.title ||
        timelineAudioClips[0]?.title ||
        projectName ||
        'captions';
      const baseName =
        rawBaseTitle
          .replace(/\s*\((9:16|16:9|4:5|1:1)\)\s*$/i, '')
          .replace(/\.[^.]+$/, '') || 'captions';

      lastAsrSourceRef.current = {
        chunks: result.chunks,
        text: result.text,
        durationSeconds,
        activeRanges,
        baseName,
      };
      sourceSegmentsRef.current = null;

      const srtBlob = new Blob([srtText], {
        type: 'application/x-subrip;charset=utf-8',
      });
      const downloadUrl = URL.createObjectURL(srtBlob);
      srtUrlRef.current = downloadUrl;

      setSrtDownloadUrl(downloadUrl);
      setSrtFileName(`${baseName}.srt`);

      pushHistory(timelineSegments, styleConfig);
      setSelectedSegmentId(timelineSegments[0].id);
      setSelectedVideoClipId(null);
      setSelectedAudioClipId(null);
      setCurrentTime(Number((timelineSegments[0].start + 0.01).toFixed(2)));
      setTranscribeProgress(100);
      const variantLabel =
        modelVariant === 'tiny'
          ? 'Tiny'
          : modelVariant === 'small'
          ? 'Small'
          : 'Base';
      setTranscribeStatus(
        `Generated ${timelineSegments.length} captions (Whisper ${variantLabel} · ${result.device.toUpperCase()}).`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to transcribe this video.';
      setTranscribeError(msg);
      setTranscribeStatus(null);
      setTranscribeProgress(null);
    } finally {
      setIsTranscribing(false);
    }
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

      lastAsrSourceRef.current = null;
      sourceSegmentsRef.current = normalized;
      const chunked = regroupSegmentsByWordCount(
        normalized,
        styleConfig.wordsPerCaption
      );
      const finalSegments = chunked.length > 0 ? chunked : normalized;

      pushHistory(finalSegments, styleConfig);
      setSelectedSegmentId(finalSegments[0].id);
      setSelectedVideoClipId(null);
      setSelectedAudioClipId(null);
      setCurrentTime(finalSegments[0].start + 0.05);
      return {
        ok: true,
        message: `Loaded ${finalSegments.length} captions from ${file.name}.`,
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
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = nextSegments;
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(newSeg.id);
    setSelectedVideoClipId(null);
    setSelectedAudioClipId(null);
    setCurrentTime(newSeg.start + 0.05);
  };

  const handleDeleteSegment = (id: string) => {
    const nextSegments = segments.filter((s) => s.id !== id);
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = nextSegments;
    pushHistory(nextSegments, styleConfig);
    if (selectedSegmentId === id) {
      setSelectedSegmentId(nextSegments[0]?.id ?? null);
    }
  };

  const handleClearSegments = () => {
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = null;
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
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = nextSegments;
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
    lastAsrSourceRef.current = null;
    sourceSegmentsRef.current = nextSegments;
    pushHistory(nextSegments, styleConfig);
    setSelectedSegmentId(nextSegments[0]?.id ?? null);
  };

  const handleChangeStyle = (patch: Partial<CaptionStyleConfig>) => {
    const nextStyle = { ...styleConfig, ...patch };
    const nextWordCount =
      patch.wordsPerCaption !== undefined
        ? Math.min(8, Math.max(1, Math.round(patch.wordsPerCaption)))
        : styleConfig.wordsPerCaption;
    nextStyle.wordsPerCaption = nextWordCount;

    if (
      patch.wordsPerCaption !== undefined &&
      nextWordCount !== styleConfig.wordsPerCaption &&
      segments.length > 0
    ) {
      let nextSegments = segments;

      if (lastAsrSourceRef.current) {
        const src = lastAsrSourceRef.current;
        const { srtText, segments: parsedSegments } = buildSrtFromChunks(
          src.chunks,
          src.text,
          src.durationSeconds,
          nextWordCount,
          src.activeRanges
        );
        if (parsedSegments.length > 0 && srtText) {
          nextSegments = parsedSegments;
          if (srtUrlRef.current) {
            URL.revokeObjectURL(srtUrlRef.current);
          }
          const srtBlob = new Blob([srtText], {
            type: 'application/x-subrip;charset=utf-8',
          });
          const downloadUrl = URL.createObjectURL(srtBlob);
          srtUrlRef.current = downloadUrl;
          setSrtDownloadUrl(downloadUrl);
          setSrtFileName(`${src.baseName}.srt`);
          setTranscribeStatus(
            `Updated to ${nextSegments.length} captions (${nextWordCount} ${
              nextWordCount === 1 ? 'word' : 'words'
            }/caption).`
          );
        }
      } else {
        if (!sourceSegmentsRef.current) {
          sourceSegmentsRef.current = segments;
        }
        const regrouped = regroupSegmentsByWordCount(
          sourceSegmentsRef.current,
          nextWordCount
        );
        if (regrouped.length > 0) {
          nextSegments = regrouped;
        }
      }

      pushHistory(nextSegments, nextStyle);
      const matchingAtPlayhead =
        nextSegments.find(
          (seg) => currentTime >= seg.start && currentTime < seg.end
        ) ?? nextSegments[0];
      setSelectedSegmentId(matchingAtPlayhead?.id ?? null);
      return;
    }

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
    handleChangeStyle(DEFAULT_STYLE_CONFIG);
  };

  const handleModeChange = (mode: TopMode) => {
    setIsPlaying(false);
    setActiveMode(mode);
    if (mode === 'source') {
      setIsExpandedPreview(false);
    }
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
        file,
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
    setSourceTrimsByMedia((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSourceCutsByMedia((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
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
        file,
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
        onExportClick={() => {
          setIsPlaying(false);
          setIsExportOpen(true);
        }}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex overflow-x-auto overflow-y-hidden studio-scroll">
        {activeMode === 'source' ? (
          <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
            <SourceWorkspace
              mediaClips={mediaClips}
              activeMediaId={activeMediaId}
              onSelectMedia={handleSelectMedia}
              onImportMediaFiles={handleImportMediaFiles}
              onRemoveMedia={handleRemoveMedia}
              trimsByMedia={sourceTrimsByMedia}
              cutsByMedia={sourceCutsByMedia}
              onUpdateTrim={(mediaId, range) =>
                setSourceTrimsByMedia((prev) => ({ ...prev, [mediaId]: range }))
              }
              onUpdateCuts={(mediaId, cuts) =>
                setSourceCutsByMedia((prev) => ({ ...prev, [mediaId]: cuts }))
              }
              onAddTrimmedClipToTimeline={(mediaId, trim) => {
                const nextDropTime = timelineVideoClips.reduce(
                  (max, clip) => Math.max(max, clip.end),
                  0
                );
                handleDropMediaToTimeline(mediaId, nextDropTime, trim);
              }}
              leftWidth={panelSizes.leftWidth}
              rightWidth={panelSizes.rightWidth}
              minLeft={panelBounds.minLeft}
              maxLeft={panelBounds.maxLeft}
              minRight={panelBounds.minRight}
              maxRight={panelBounds.maxRight}
              onResizeLeft={updateLeftWidth}
              onResizeRight={updateRightWidth}
              onResetLeft={resetLeftWidth}
              onResetRight={resetRightWidth}
            />

            <ResizeHandle
              orientation="horizontal"
              currentSize={panelSizes.timelineHeight}
              minSize={panelBounds.minTimeline}
              maxSize={panelBounds.maxTimeline}
              invertDelta
              label="Resize bottom timeline"
              onResize={updateTimelineHeight}
              onReset={resetTimelineHeight}
            />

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
              height={panelSizes.timelineHeight}
            />
          </div>
        ) : (
          <>
            {/* 2. Left Vertical Navigation Rail */}
            <LeftNavRail
              activeTab={activeRailTab}
              onSelectTab={setActiveRailTab}
            />

            {/* Center Workspace + Bottom Multi-Track Timeline */}
            <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 flex overflow-hidden">
                {/* 3. Left Workspace Panel (Resizable with screen limits) */}
                {!isExpandedPreview && (
                  <>
                    <LeftWorkspacePanel
                      activeTab={activeRailTab}
                      segments={segments}
                      activeSegmentId={activeSegment?.id ?? selectedSegmentId}
                      searchQuery={searchQuery}
                      onSearchChange={setSearchQuery}
                      onSelectSegment={handleSelectSegment}
                      onUpdateSegmentText={handleUpdateSegmentText}
                      onAutoCaption={transcribe}
                      isTranscribing={isTranscribing}
                      transcribeStatus={transcribeStatus}
                      transcribeProgress={transcribeProgress}
                      transcribeError={transcribeError}
                      srtDownloadUrl={srtDownloadUrl}
                      srtFileName={srtFileName}
                      onUploadCaptionFile={handleUploadCaptionFile}
                      onAddManualCaption={handleAddManualCaption}
                      onDeleteSegment={handleDeleteSegment}
                      onClearSegments={() => {
                        handleClearSegments();
                        setTranscribeError(null);
                        setTranscribeStatus(null);
                        setTranscribeProgress(null);
                        if (srtUrlRef.current) {
                          URL.revokeObjectURL(srtUrlRef.current);
                          srtUrlRef.current = null;
                        }
                        setSrtDownloadUrl(null);
                      }}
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
                      width={panelSizes.leftWidth}
                    />
                    <ResizeHandle
                      orientation="vertical"
                      currentSize={panelSizes.leftWidth}
                      minSize={panelBounds.minLeft}
                      maxSize={panelBounds.maxLeft}
                      label="Resize workspace panel"
                      onResize={updateLeftWidth}
                      onReset={resetLeftWidth}
                    />
                  </>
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
                  isExpandedPreview={isExpandedPreview}
                  onToggleExpandedPreview={() => setIsExpandedPreview((e) => !e)}
                />
              </div>

              {/* 6. Bottom Multi-Track Timeline (Resizable with screen limits) */}
              {!isExpandedPreview && (
                <>
                  <ResizeHandle
                    orientation="horizontal"
                    currentSize={panelSizes.timelineHeight}
                    minSize={panelBounds.minTimeline}
                    maxSize={panelBounds.maxTimeline}
                    invertDelta
                    label="Resize bottom timeline"
                    onResize={updateTimelineHeight}
                    onReset={resetTimelineHeight}
                  />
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
                    height={panelSizes.timelineHeight}
                  />
                </>
              )}
            </div>

            {/* 5. Right Inspector Panel (Resizable with screen limits) */}
            {!isExpandedPreview && (
              <>
                <ResizeHandle
                  orientation="vertical"
                  currentSize={panelSizes.rightWidth}
                  minSize={panelBounds.minRight}
                  maxSize={panelBounds.maxRight}
                  invertDelta
                  label="Resize caption styling inspector"
                  onResize={updateRightWidth}
                  onReset={resetRightWidth}
                />
                <RightInspectorPanel
                  styleConfig={styleConfig}
                  presets={CAPTION_PRESETS}
                  onApplyPreset={handleApplyPreset}
                  onChangeStyle={handleChangeStyle}
                  onResetStyle={handleResetStyle}
                  width={panelSizes.rightWidth}
                />
              </>
            )}
          </>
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
        durationSeconds={
          timelineVideoClips.length > 0
            ? Math.max(maxVideoEnd, maxAudioEnd)
            : activeMedia?.durationSeconds ?? effectiveDuration
        }
        segments={segments}
        styleConfig={styleConfig}
        activeMedia={activeMedia}
        timelineVideoClips={timelineVideoClips}
        mediaClips={mediaClips}
        timelineAudioClips={timelineAudioClips}
        audioTracks={audioTracks}
        activeAudio={activeAudio}
      />
    </div>
  );
}
