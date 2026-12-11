import { ALL_FORMATS, BlobSource, Input, UrlSource } from 'mediabunny';
import {
  AspectRatioOption,
  AudioTrackItem,
  CaptionStyleConfig,
  MediaAssetItem,
  TimelineAudioClip,
  TimelineVideoClip,
  TranscriptSegment,
} from '../types/editor';
import {
  ExportWorkerIncomingMessage,
  ExportWorkerOutgoingMessage,
  WorkerAudioPayload,
  WorkerVideoClip,
  WorkerVideoSource,
} from '../workers/exportWorkerTypes';

export type ExportResolution = 'match-source' | '720p' | '1080p' | '4k' | 'custom';
export type ExportFpsOption = 'source' | 24 | 30 | 60;

export interface SourceVideoSpecs {
  width: number;
  height: number;
  fps: number | null;
  maxAllowedFps: number | null;
  durationSeconds?: number | null;
}

export interface ExportVideoOptions {
  projectName: string;
  aspectRatio: AspectRatioOption;
  resolution: ExportResolution;
  customWidth?: number;
  customHeight?: number;
  fps: ExportFpsOption;
  burnCaptions: boolean;
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
  activeMedia?: MediaAssetItem;
  timelineVideoClips: TimelineVideoClip[];
  mediaClips: MediaAssetItem[];
  timelineAudioClips: TimelineAudioClip[];
  audioTracks?: AudioTrackItem[];
  activeAudio?: AudioTrackItem;
  signal?: AbortSignal;
  onProgress: (update: { progress: number; status: string }) => void;
}

export interface ExportVideoResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  fps: number;
  codecLabel: string;
  hasAudio: boolean;
}

interface NormalizedVideoClip {
  videoUrl: string;
  file?: File;
  start: number;
  end: number;
  sourceOffset: number;
}

interface NormalizedAudioClip {
  url: string;
  file?: File;
  start: number;
  end: number;
  sourceOffset: number;
}

export function ensureEvenDimension(
  value: number,
  min = 128,
  max = 7680
): number {
  const safeVal = Number.isFinite(value) ? value : min;
  const clamped = Math.max(min, Math.min(max, Math.round(safeVal)));
  const even = clamped % 2 === 0 ? clamped : clamped - 1;
  const minEven = min % 2 === 0 ? min : min + 1;
  return Math.max(minEven, even);
}

export function parseResolutionString(
  resolution?: string
): { width: number; height: number } | null {
  if (!resolution) return null;
  const match = resolution.match(/(\d{2,5})\s*[×xX]\s*(\d{2,5})/);
  if (!match) return null;
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return null;
  }
  return {
    width: ensureEvenDimension(w),
    height: ensureEvenDimension(h),
  };
}

export function getExportDimensions(
  resolution: ExportResolution,
  aspectRatio: AspectRatioOption,
  sourceDimensions?: { width: number; height: number } | null,
  customDimensions?: { width: number; height: number } | null
): { width: number; height: number } {
  if (resolution === 'custom' && customDimensions) {
    return {
      width: ensureEvenDimension(customDimensions.width),
      height: ensureEvenDimension(customDimensions.height),
    };
  }

  if (resolution === 'match-source' && sourceDimensions) {
    return {
      width: ensureEvenDimension(sourceDimensions.width),
      height: ensureEvenDimension(sourceDimensions.height),
    };
  }

  const baseShortSide =
    resolution === '4k' ? 2160 : resolution === '720p' ? 720 : 1080;

  if (aspectRatio === '16:9') {
    return {
      width: ensureEvenDimension((baseShortSide * 16) / 9),
      height: ensureEvenDimension(baseShortSide),
    };
  }
  if (aspectRatio === '4:5') {
    return {
      width: ensureEvenDimension(baseShortSide),
      height: ensureEvenDimension((baseShortSide * 5) / 4),
    };
  }
  if (aspectRatio === '1:1') {
    return {
      width: ensureEvenDimension(baseShortSide),
      height: ensureEvenDimension(baseShortSide),
    };
  }
  // 9:16 vertical default
  return {
    width: ensureEvenDimension(baseShortSide),
    height: ensureEvenDimension((baseShortSide * 16) / 9),
  };
}

export function buildExportFilename(
  projectName: string,
  activeMediaTitle: string | undefined
): string {
  const rawBase = (activeMediaTitle || projectName || 'video')
    .replace(/\s*\((9:16|16:9|4:5|1:1)\)\s*$/i, '')
    .replace(/\.[^/.]+$/, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  const safeBase = rawBase || 'video';
  return `${safeBase}-captioned.mp4`;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 2500);
}

function cleanDetectedFps(rawFps: number): number {
  const roundedInt = Math.round(rawFps);
  if (Math.abs(rawFps - roundedInt) <= 0.02) {
    return roundedInt;
  }
  return Math.round(rawFps * 100) / 100;
}

export function isFpsExceedingSource(
  candidateFps: number,
  maxSourceFps: number | null | undefined
): boolean {
  if (!maxSourceFps || !Number.isFinite(maxSourceFps) || maxSourceFps <= 0) {
    return false;
  }
  // Allow standard NTSC equivalents (23.976 -> 24, 29.97 -> 30, 59.94 -> 60)
  // while strictly blocking higher frame rates (e.g. 25 -> 30 or 30 -> 60).
  return candidateFps > maxSourceFps + 0.15;
}

function resolveAbsoluteMediaUrl(url: string): string {
  try {
    return new URL(url, window.location.href).toString();
  } catch {
    return url;
  }
}

export async function probeSourceVideoSpecs(
  file?: File,
  url?: string,
  fallbackResolutionStr?: string
): Promise<SourceVideoSpecs | null> {
  const parsedFallback = parseResolutionString(fallbackResolutionStr);

  if (file || url) {
    let input: Input | null = null;
    try {
      input = new Input({
        formats: ALL_FORMATS,
        source: file
          ? new BlobSource(file)
          : new UrlSource(resolveAbsoluteMediaUrl(url!)),
      });

      const readable = await input.canRead();
      if (readable) {
        const videoTrack = await input.getPrimaryVideoTrack();
        if (videoTrack) {
          const [displayW, displayH, duration, fpsMetrics] = await Promise.all([
            videoTrack.getDisplayWidth(),
            videoTrack.getDisplayHeight(),
            videoTrack.computeDuration().catch(() => null),
            videoTrack
              .computeFrameRateMetrics({ targetPacketCount: 256 })
              .catch(() => null),
          ]);

          const rawFps = fpsMetrics?.bestGuessFrameRate;
          const validFps =
            rawFps && Number.isFinite(rawFps) && rawFps >= 1 && rawFps <= 240
              ? cleanDetectedFps(rawFps)
              : null;

          const width =
            displayW > 0
              ? ensureEvenDimension(displayW)
              : parsedFallback?.width ?? 0;
          const height =
            displayH > 0
              ? ensureEvenDimension(displayH)
              : parsedFallback?.height ?? 0;

          if (width > 0 && height > 0) {
            return {
              width,
              height,
              fps: validFps,
              maxAllowedFps: validFps,
              durationSeconds:
                duration && Number.isFinite(duration) && duration > 0
                  ? duration
                  : null,
            };
          }
        }
      }
    } catch {
      // Fallback to metadata tag check below
    } finally {
      try {
        input?.dispose();
      } catch {
        // Ignore dispose errors
      }
    }
  }

  if (parsedFallback) {
    return {
      width: parsedFallback.width,
      height: parsedFallback.height,
      fps: null,
      maxAllowedFps: null,
      durationSeconds: null,
    };
  }

  if (!url) return null;

  try {
    const dims = await new Promise<{ width: number; height: number } | null>(
      (resolve) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        v.src = url;
        const cleanup = () => {
          v.removeAttribute('src');
          v.load();
        };
        const timer = window.setTimeout(() => {
          cleanup();
          resolve(null);
        }, 3000);
        v.onloadedmetadata = () => {
          window.clearTimeout(timer);
          const w = v.videoWidth;
          const h = v.videoHeight;
          cleanup();
          if (w > 0 && h > 0) {
            resolve({
              width: ensureEvenDimension(w),
              height: ensureEvenDimension(h),
            });
          } else {
            resolve(null);
          }
        };
        v.onerror = () => {
          window.clearTimeout(timer);
          cleanup();
          resolve(null);
        };
      }
    );
    if (!dims) return null;
    return {
      width: dims.width,
      height: dims.height,
      fps: null,
      maxAllowedFps: null,
      durationSeconds: null,
    };
  } catch {
    return null;
  }
}

export async function probeTimelineSourceVideoSpecs(
  sources: Array<{ file?: File; videoUrl?: string; resolution?: string }>
): Promise<SourceVideoSpecs | null> {
  const validSources = sources.filter((s) => s.file || s.videoUrl);
  if (validSources.length === 0) return null;

  const uniqueMap = new Map<
    string,
    { file?: File; videoUrl?: string; resolution?: string }
  >();
  for (const src of validSources) {
    const key = src.videoUrl || src.file?.name || 'default';
    const existing = uniqueMap.get(key);
    if (!existing || (!existing.file && src.file)) {
      uniqueMap.set(key, src);
    }
  }

  const probedList = await Promise.all(
    Array.from(uniqueMap.values()).map((src) =>
      probeSourceVideoSpecs(src.file, src.videoUrl, src.resolution)
    )
  );

  const primary = probedList.find((p) => p !== null) ?? null;
  if (!primary) return null;

  const detectedFpsValues = probedList
    .map((p) => p?.fps ?? null)
    .filter((f): f is number => f !== null && f > 0);

  const minSourceFps =
    detectedFpsValues.length > 0 ? Math.min(...detectedFpsValues) : null;

  return {
    width: primary.width,
    height: primary.height,
    fps: minSourceFps ?? primary.fps,
    maxAllowedFps: minSourceFps,
    durationSeconds: primary.durationSeconds,
  };
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }
}

async function decodeMediaAudio(
  audioCtx: AudioContext,
  source: { file?: File; url: string }
): Promise<AudioBuffer | null> {
  try {
    const arrayBuffer = source.file
      ? await source.file.arrayBuffer()
      : await fetch(source.url).then((res) => {
          if (!res.ok) throw new Error('Failed to fetch audio source');
          return res.arrayBuffer();
        });
    if (arrayBuffer.byteLength === 0) return null;
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    if (decoded.length === 0 || decoded.numberOfChannels === 0) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function renderMixedAudioPayload(
  videoClips: NormalizedVideoClip[],
  audioClips: NormalizedAudioClip[],
  exactDurationSeconds: number,
  signal?: AbortSignal
): Promise<WorkerAudioPayload | null> {
  throwIfAborted(signal);
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx || typeof OfflineAudioContext === 'undefined') {
    return null;
  }

  const targetSampleRate = 48000;
  const tempCtx = new AudioCtx({ sampleRate: targetSampleRate });

  try {
    const uniqueSources = new Map<string, { file?: File; url: string }>();
    videoClips.forEach((c) => {
      const existing = uniqueSources.get(c.videoUrl);
      if (!existing || (!existing.file && c.file)) {
        uniqueSources.set(c.videoUrl, { file: c.file, url: c.videoUrl });
      }
    });
    audioClips.forEach((c) => {
      const existing = uniqueSources.get(c.url);
      if (!existing || (!existing.file && c.file)) {
        uniqueSources.set(c.url, { file: c.file, url: c.url });
      }
    });

    const decodedMap = new Map<string, AudioBuffer>();
    for (const [key, src] of uniqueSources.entries()) {
      throwIfAborted(signal);
      const buf = await decodeMediaAudio(tempCtx, src);
      if (buf) {
        decodedMap.set(key, buf);
      }
    }

    if (decodedMap.size === 0) {
      return null;
    }

    const totalSamples = Math.max(
      1,
      Math.round(exactDurationSeconds * targetSampleRate)
    );
    const offlineCtx = new OfflineAudioContext(2, totalSamples, targetSampleRate);
    let scheduledCount = 0;

    for (const clip of videoClips) {
      const buf = decodedMap.get(clip.videoUrl);
      if (!buf) continue;
      const playDur = Math.min(
        Math.max(0, clip.end - clip.start),
        Math.max(0, buf.duration - clip.sourceOffset),
        Math.max(0, exactDurationSeconds - Math.max(0, clip.start))
      );
      if (playDur <= 0.005) continue;
      const srcNode = offlineCtx.createBufferSource();
      srcNode.buffer = buf;
      srcNode.connect(offlineCtx.destination);
      srcNode.start(Math.max(0, clip.start), Math.max(0, clip.sourceOffset), playDur);
      scheduledCount++;
    }

    for (const clip of audioClips) {
      const buf = decodedMap.get(clip.url);
      if (!buf) continue;
      const playDur = Math.min(
        Math.max(0, clip.end - clip.start),
        Math.max(0, buf.duration - clip.sourceOffset),
        Math.max(0, exactDurationSeconds - Math.max(0, clip.start))
      );
      if (playDur <= 0.005) continue;
      const srcNode = offlineCtx.createBufferSource();
      srcNode.buffer = buf;
      srcNode.connect(offlineCtx.destination);
      srcNode.start(Math.max(0, clip.start), Math.max(0, clip.sourceOffset), playDur);
      scheduledCount++;
    }

    if (scheduledCount === 0) {
      return null;
    }

    const rendered = await offlineCtx.startRendering();
    const ch0 = rendered.getChannelData(0).slice();
    const ch1 =
      rendered.numberOfChannels > 1
        ? rendered.getChannelData(1).slice()
        : ch0.slice();

    return {
      sampleRate: rendered.sampleRate,
      numberOfFrames: rendered.length,
      ch0,
      ch1,
    };
  } finally {
    await tempCtx.close().catch(() => {});
  }
}

export async function exportCaptionedVideo(
  options: ExportVideoOptions
): Promise<ExportVideoResult> {
  const {
    projectName,
    aspectRatio,
    resolution,
    customWidth,
    customHeight,
    fps,
    burnCaptions,
    segments,
    styleConfig,
    activeMedia,
    timelineVideoClips,
    mediaClips,
    timelineAudioClips,
    audioTracks = [],
    activeAudio,
    signal,
    onProgress,
  } = options;

  throwIfAborted(signal);

  if (
    typeof Worker === 'undefined' ||
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    throw new Error(
      'Background WebCodecs video export requires a modern browser supporting Web Workers and WebCodecs (Chrome, Edge, Safari 16.4+, or Firefox 130+).'
    );
  }

  const videoClips: NormalizedVideoClip[] = [];
  if (timelineVideoClips.length > 0) {
    const sorted = [...timelineVideoClips].sort((a, b) => a.start - b.start);
    for (const clip of sorted) {
      const media = mediaClips.find((m) => m.id === clip.mediaId);
      videoClips.push({
        videoUrl: clip.videoUrl,
        file: media?.file,
        start: clip.start,
        end: clip.end,
        sourceOffset: clip.sourceOffset ?? 0,
      });
    }
  } else if (activeMedia?.videoUrl) {
    videoClips.push({
      videoUrl: activeMedia.videoUrl,
      file: activeMedia.file,
      start: 0,
      end: activeMedia.durationSeconds ?? 0,
      sourceOffset: 0,
    });
  }

  if (videoClips.length === 0) {
    throw new Error(
      'No video loaded. Import a video clip in Media or Source before exporting.'
    );
  }

  onProgress({ progress: 1, status: 'Probing source resolution & frame rate...' });

  const sourceSpecs = await probeTimelineSourceVideoSpecs(
    videoClips.map((c) => ({
      file: c.file,
      videoUrl: c.videoUrl,
      resolution: activeMedia?.resolution,
    }))
  );
  throwIfAborted(signal);

  // Fill exact duration if exporting a single unplaced clip with unknown duration
  if (timelineVideoClips.length === 0 && videoClips.length === 1 && videoClips[0].end <= 0) {
    if (sourceSpecs?.durationSeconds && sourceSpecs.durationSeconds > 0) {
      videoClips[0].end = Number(sourceSpecs.durationSeconds.toFixed(3));
    } else {
      videoClips[0].end = 24;
    }
  }

  const nativeSourceDims = sourceSpecs
    ? { width: sourceSpecs.width, height: sourceSpecs.height }
    : parseResolutionString(activeMedia?.resolution);

  const { width, height } = getExportDimensions(
    resolution,
    aspectRatio,
    nativeSourceDims,
    customWidth && customHeight
      ? { width: customWidth, height: customHeight }
      : null
  );

  const maxSourceFps = sourceSpecs?.maxAllowedFps ?? sourceSpecs?.fps ?? null;

  let resolvedFps: number;
  if (fps === 'source') {
    resolvedFps = maxSourceFps ?? 30;
  } else {
    if (maxSourceFps && isFpsExceedingSource(fps, maxSourceFps)) {
      throw new Error(
        `Export frame rate (${fps} fps) cannot exceed the source video frame rate (${maxSourceFps} fps).`
      );
    }
    resolvedFps = fps;
  }

  const maxVideoEnd = videoClips.reduce((m, c) => Math.max(m, c.end), 0);
  const maxAudioEnd = timelineAudioClips.reduce((m, c) => Math.max(m, c.end), 0);
  const rawDurationSeconds = Math.max(0.5, maxVideoEnd, maxAudioEnd);
  const totalFrames = Math.max(1, Math.round(rawDurationSeconds * resolvedFps));
  const exactExportDuration = totalFrames / resolvedFps;

  const audioClips: NormalizedAudioClip[] = [];
  if (timelineAudioClips.length > 0) {
    for (const clip of timelineAudioClips) {
      const track = audioTracks.find((a) => a.id === clip.audioId);
      audioClips.push({
        url: clip.audioUrl,
        file: track?.file,
        start: clip.start,
        end: clip.end,
        sourceOffset: clip.sourceOffset ?? 0,
      });
    }
  } else if (activeAudio?.audioUrl) {
    audioClips.push({
      url: activeAudio.audioUrl,
      file: activeAudio.file,
      start: 0,
      end: Math.min(
        exactExportDuration,
        activeAudio.durationSeconds ?? exactExportDuration
      ),
      sourceOffset: 0,
    });
  }

  onProgress({ progress: 2, status: 'Decoding & syncing audio tracks...' });
  const audioPayload = await renderMixedAudioPayload(
    videoClips,
    audioClips,
    exactExportDuration,
    signal
  );
  throwIfAborted(signal);

  const uniqueSourcesMap = new Map<string, WorkerVideoSource>();
  for (const clip of videoClips) {
    const absUrl = resolveAbsoluteMediaUrl(clip.videoUrl);
    const existing = uniqueSourcesMap.get(clip.videoUrl);
    if (!existing) {
      uniqueSourcesMap.set(clip.videoUrl, {
        key: clip.videoUrl,
        url: absUrl,
        file: clip.file,
      });
    } else if (!existing.file && clip.file) {
      existing.file = clip.file;
    }
  }

  const workerClips: WorkerVideoClip[] = videoClips.map((c) => ({
    sourceKey: c.videoUrl,
    start: c.start,
    end: c.end,
    sourceOffset: c.sourceOffset,
  }));

  const worker = new Worker(
    new URL('../workers/exportWorker.ts', import.meta.url),
    { type: 'module' }
  );

  const workerOutcome = await new Promise<{
    buffer: ArrayBuffer;
    codecLabel: string;
    hasAudio: boolean;
  }>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      try {
        const cancelMsg: ExportWorkerIncomingMessage = { type: 'cancel' };
        worker.postMessage(cancelMsg);
      } catch {
        // Ignore postMessage failure on termination
      }
      cleanup();
      reject(new DOMException('Export cancelled.', 'AbortError'));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    worker.onmessage = (event: MessageEvent<ExportWorkerOutgoingMessage>) => {
      if (settled) return;
      const msg = event.data;

      if (msg.type === 'progress') {
        onProgress({ progress: msg.progress, status: msg.status });
        return;
      }

      if (msg.type === 'done') {
        settled = true;
        cleanup();
        resolve({
          buffer: msg.buffer,
          codecLabel: msg.codecLabel,
          hasAudio: msg.hasAudio,
        });
        return;
      }

      if (msg.type === 'cancelled') {
        settled = true;
        cleanup();
        reject(new DOMException('Export cancelled.', 'AbortError'));
        return;
      }

      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (errEvent) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(
          errEvent.message || 'Background video export worker crashed.'
        )
      );
    };

    const startMsg: ExportWorkerIncomingMessage = {
      type: 'start',
      job: {
        width,
        height,
        fps: resolvedFps,
        totalFrames,
        burnCaptions,
        segments,
        styleConfig,
        videoSources: Array.from(uniqueSourcesMap.values()),
        videoClips: workerClips,
        audio: audioPayload,
      },
    };

    const transferList: Transferable[] = audioPayload
      ? [audioPayload.ch0.buffer, audioPayload.ch1.buffer]
      : [];
    worker.postMessage(startMsg, transferList);
  });

  onProgress({ progress: 100, status: 'Export complete' });
  const blob = new Blob([workerOutcome.buffer], { type: 'video/mp4' });

  return {
    blob,
    filename: buildExportFilename(projectName, activeMedia?.title),
    mimeType: 'video/mp4',
    width,
    height,
    fps: resolvedFps,
    codecLabel: workerOutcome.codecLabel,
    hasAudio: workerOutcome.hasAudio,
  };
}
