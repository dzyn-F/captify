import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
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
  drawVideoFrameContain,
  ensureCaptionFontsLoaded,
  renderCaptionOnCanvas,
} from './canvasCaptionRenderer';

export type ExportResolution = '1080p' | '4k';
export type ExportFps = 30 | 60;

export interface ExportVideoOptions {
  projectName: string;
  aspectRatio: AspectRatioOption;
  resolution: ExportResolution;
  fps: ExportFps;
  burnCaptions: boolean;
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
  activeMedia?: MediaAssetItem;
  timelineVideoClips: TimelineVideoClip[];
  mediaClips: MediaAssetItem[];
  timelineAudioClips: TimelineAudioClip[];
  activeAudio?: AudioTrackItem;
  signal?: AbortSignal;
  onProgress: (update: { progress: number; status: string }) => void;
}

export interface ExportVideoResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  encoderUsed: 'webcodecs-mp4' | 'mediarecorder';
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

export function getExportDimensions(
  resolution: ExportResolution,
  aspectRatio: AspectRatioOption
): { width: number; height: number } {
  const baseShortSide = resolution === '4k' ? 2160 : 1080;
  if (aspectRatio === '4:5') {
    return {
      width: baseShortSide,
      height: Math.round((baseShortSide * 5) / 4),
    };
  }
  if (aspectRatio === '1:1') {
    return {
      width: baseShortSide,
      height: baseShortSide,
    };
  }
  return {
    width: baseShortSide,
    height: Math.round((baseShortSide * 16) / 9),
  };
}

export function buildExportFilename(
  projectName: string,
  activeMediaTitle: string | undefined,
  extension: 'mp4' | 'webm'
): string {
  const rawBase = (activeMediaTitle || projectName || 'video')
    .replace(/\s*\((9:16|4:5|1:1)\)\s*$/i, '')
    .replace(/\.[^/.]+$/, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
  const safeBase = rawBase || 'video';
  return `${safeBase}-captioned.${extension}`;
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

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function loadHiddenVideo(
  url: string,
  signal?: AbortSignal
): Promise<HTMLVideoElement> {
  throwIfAborted(signal);
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  video.style.width = '2px';
  video.style.height = '2px';
  video.style.opacity = '0.001';
  video.style.pointerEvents = 'none';
  video.src = url;
  document.body.appendChild(video);

  try {
    await new Promise<void>((resolve, reject) => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        resolve();
        return;
      }
      let settled = false;
      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('Unable to load video frames for export.'));
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Export cancelled.', 'AbortError'));
      };
      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        if (video.readyState >= 1) {
          resolve();
        } else {
          reject(new Error('Timed out while loading the video for export.'));
        }
      }, 15000);
      const cleanup = () => {
        window.clearTimeout(timeoutId);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('canplay', onReady);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
      };

      video.addEventListener('loadeddata', onReady);
      video.addEventListener('canplay', onReady);
      video.addEventListener('error', onError);
      signal?.addEventListener('abort', onAbort, { once: true });
      video.load();
    });
  } catch (err) {
    video.removeAttribute('src');
    video.load();
    video.remove();
    throw err;
  }

  return video;
}

async function seekVideoTo(
  video: HTMLVideoElement,
  targetTime: number,
  signal?: AbortSignal
): Promise<void> {
  throwIfAborted(signal);
  const maxTime =
    Number.isFinite(video.duration) && video.duration > 0
      ? Math.max(0, video.duration - 0.002)
      : targetTime;
  const clamped = Math.max(0, Math.min(targetTime, maxTime));

  if (Math.abs(video.currentTime - clamped) < 0.001 && video.readyState >= 2) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Video decoding failed while seeking a frame.'));
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Export cancelled.', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 3000);
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = clamped;
  });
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

async function renderMixedAudioBuffer(
  videoClips: NormalizedVideoClip[],
  audioClips: NormalizedAudioClip[],
  totalDuration: number,
  signal?: AbortSignal
): Promise<AudioBuffer | null> {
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
    videoClips.forEach((c) => uniqueSources.set(c.videoUrl, { file: c.file, url: c.videoUrl }));
    audioClips.forEach((c) => uniqueSources.set(c.url, { file: c.file, url: c.url }));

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

    const totalFrames = Math.max(1, Math.ceil(totalDuration * targetSampleRate));
    const offlineCtx = new OfflineAudioContext(2, totalFrames, targetSampleRate);
    let scheduledCount = 0;

    for (const clip of videoClips) {
      const buf = decodedMap.get(clip.videoUrl);
      if (!buf) continue;
      const playDur = Math.min(
        Math.max(0.01, clip.end - clip.start),
        Math.max(0, buf.duration - clip.sourceOffset)
      );
      if (playDur <= 0.01) continue;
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
        Math.max(0.01, clip.end - clip.start),
        Math.max(0, buf.duration - clip.sourceOffset)
      );
      if (playDur <= 0.01) continue;
      const srcNode = offlineCtx.createBufferSource();
      srcNode.buffer = buf;
      srcNode.connect(offlineCtx.destination);
      srcNode.start(Math.max(0, clip.start), Math.max(0, clip.sourceOffset), playDur);
      scheduledCount++;
    }

    if (scheduledCount === 0) {
      return null;
    }

    return await offlineCtx.startRendering();
  } finally {
    await tempCtx.close().catch(() => {});
  }
}

interface SupportedWebCodecsSetup {
  videoConfig: VideoEncoderConfig;
  muxerVideoCodec: 'avc' | 'vp9';
  audioConfig: AudioEncoderConfig | null;
  muxerAudioCodec: 'aac' | 'opus' | null;
}

async function probeWebCodecsSupport(
  width: number,
  height: number,
  fps: ExportFps,
  needsAudio: boolean,
  sampleRate: number
): Promise<SupportedWebCodecsSetup | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined'
  ) {
    return null;
  }

  const pixelCount = width * height;
  const videoBitrate =
    pixelCount > 3_000_000
      ? fps === 60
        ? 26_000_000
        : 18_000_000
      : fps === 60
      ? 12_000_000
      : 8_000_000;

  const videoCandidates: Array<{ codec: string; muxer: 'avc' | 'vp9' }> =
    pixelCount > 2_500_000
      ? [
          { codec: 'avc1.640034', muxer: 'avc' },
          { codec: 'avc1.640033', muxer: 'avc' },
          { codec: 'avc1.4d0033', muxer: 'avc' },
          { codec: 'avc1.420033', muxer: 'avc' },
          { codec: 'vp09.00.51.08', muxer: 'vp9' },
        ]
      : [
          { codec: 'avc1.64002a', muxer: 'avc' },
          { codec: 'avc1.4d002a', muxer: 'avc' },
          { codec: 'avc1.42002a', muxer: 'avc' },
          { codec: 'avc1.4d0029', muxer: 'avc' },
          { codec: 'avc1.42E01F', muxer: 'avc' },
          { codec: 'vp09.00.41.08', muxer: 'vp9' },
        ];

  let chosenVideo: VideoEncoderConfig | null = null;
  let muxerVideoCodec: 'avc' | 'vp9' = 'avc';

  for (const candidate of videoCandidates) {
    for (const hw of ['no-preference', 'prefer-software'] as const) {
      const cfg: VideoEncoderConfig = {
        codec: candidate.codec,
        width,
        height,
        bitrate: videoBitrate,
        framerate: fps,
        hardwareAcceleration: hw,
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) {
          chosenVideo = res.config ?? cfg;
          muxerVideoCodec = candidate.muxer;
          break;
        }
      } catch {
        // Try next candidate
      }
    }
    if (chosenVideo) break;
  }

  if (!chosenVideo) {
    return null;
  }

  if (!needsAudio) {
    return {
      videoConfig: chosenVideo,
      muxerVideoCodec,
      audioConfig: null,
      muxerAudioCodec: null,
    };
  }

  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return null;
  }

  const audioCandidates: Array<{
    codec: string;
    muxer: 'aac' | 'opus';
    bitrate: number;
  }> = [
    { codec: 'mp4a.40.2', muxer: 'aac', bitrate: 128_000 },
    { codec: 'opus', muxer: 'opus', bitrate: 128_000 },
  ];

  for (const candidate of audioCandidates) {
    const cfg: AudioEncoderConfig = {
      codec: candidate.codec,
      numberOfChannels: 2,
      sampleRate,
      bitrate: candidate.bitrate,
    };
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported) {
        return {
          videoConfig: chosenVideo,
          muxerVideoCodec,
          audioConfig: res.config ?? cfg,
          muxerAudioCodec: candidate.muxer,
        };
      }
    } catch {
      // Try next audio codec
    }
  }

  return null;
}

async function encodeWithWebCodecs(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fps: ExportFps,
  durationSeconds: number,
  videoClips: NormalizedVideoClip[],
  videoElements: Map<string, HTMLVideoElement>,
  mixedAudioBuffer: AudioBuffer | null,
  burnCaptions: boolean,
  segments: TranscriptSegment[],
  styleConfig: CaptionStyleConfig,
  setup: SupportedWebCodecsSetup,
  signal: AbortSignal | undefined,
  onProgress: (update: { progress: number; status: string }) => void
): Promise<Blob> {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: setup.muxerVideoCodec,
      width,
      height,
      frameRate: fps,
    },
    audio:
      mixedAudioBuffer && setup.muxerAudioCodec
        ? {
            codec: setup.muxerAudioCodec,
            numberOfChannels: mixedAudioBuffer.numberOfChannels,
            sampleRate: mixedAudioBuffer.sampleRate,
          }
        : undefined,
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(setup.videoConfig);

  let audioEncoder: AudioEncoder | null = null;
  if (mixedAudioBuffer && setup.audioConfig) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(setup.audioConfig);
  }

  try {
    const totalFrames = Math.max(1, Math.ceil(durationSeconds * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;

      const timeSec = Math.min(durationSeconds, frameIdx / fps);
      const activeClip = videoClips.find(
        (c) => timeSec >= c.start && timeSec < c.end
      );

      if (activeClip) {
        const videoEl = videoElements.get(activeClip.videoUrl);
        if (videoEl) {
          const sourceTime =
            activeClip.sourceOffset + (timeSec - activeClip.start);
          await seekVideoTo(videoEl, sourceTime, signal);
          drawVideoFrameContain(ctx, videoEl, width, height);
        } else {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, height);
        }
      } else {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
      }

      if (burnCaptions) {
        const activeSeg = segments.find(
          (seg) => timeSec >= seg.start && timeSec < seg.end
        );
        if (activeSeg) {
          renderCaptionOnCanvas(
            ctx,
            activeSeg,
            timeSec,
            styleConfig,
            width,
            height
          );
        }
      }

      while (videoEncoder.encodeQueueSize > 6) {
        throwIfAborted(signal);
        if (encoderError) throw encoderError;
        await sleep(8);
      }

      const timestampUs = Math.round((frameIdx * 1_000_000) / fps);
      const videoFrame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      try {
        videoEncoder.encode(videoFrame, {
          keyFrame: frameIdx % (fps * 2) === 0,
        });
      } finally {
        videoFrame.close();
      }

      const ratio = Math.min(1, timeSec / Math.max(0.01, durationSeconds));
      const pct = Math.min(94, Math.max(1, Math.round(ratio * 94)));
      onProgress({
        progress: pct,
        status: `Rendering frames (${frameIdx + 1}/${totalFrames})...`,
      });

      if (frameIdx % 4 === 0) {
        await sleep(0);
      }
    }

    if (audioEncoder && mixedAudioBuffer) {
      onProgress({ progress: 95, status: 'Encoding audio track...' });
      const sampleRate = mixedAudioBuffer.sampleRate;
      const numChannels = mixedAudioBuffer.numberOfChannels;
      const ch0 = mixedAudioBuffer.getChannelData(0);
      const ch1 = numChannels > 1 ? mixedAudioBuffer.getChannelData(1) : ch0;
      const chunkFrames = 1024;

      for (let offset = 0; offset < mixedAudioBuffer.length; offset += chunkFrames) {
        throwIfAborted(signal);
        if (encoderError) throw encoderError;

        const framesThisChunk = Math.min(
          chunkFrames,
          mixedAudioBuffer.length - offset
        );
        const planar = new Float32Array(framesThisChunk * 2);
        planar.set(ch0.subarray(offset, offset + framesThisChunk), 0);
        planar.set(ch1.subarray(offset, offset + framesThisChunk), framesThisChunk);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: framesThisChunk,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });
        try {
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }

        while (audioEncoder.encodeQueueSize > 16) {
          await sleep(4);
        }
      }
    }

    onProgress({ progress: 98, status: 'Finalizing MP4 container...' });
    await videoEncoder.flush();
    if (audioEncoder) {
      await audioEncoder.flush();
    }
    if (encoderError) throw encoderError;

    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore cleanup close errors
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore cleanup close errors
    }
  }
}

function pickSupportedRecorderMimeType(): {
  mimeType: string;
  extension: 'mp4' | 'webm';
} {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support video recording or WebCodecs export.');
  }

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  for (const item of candidates) {
    if (MediaRecorder.isTypeSupported(item.mimeType)) {
      return item;
    }
  }

  throw new Error('No supported video export MIME type is available in this browser.');
}

async function encodeWithMediaRecorder(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fps: ExportFps,
  durationSeconds: number,
  videoClips: NormalizedVideoClip[],
  videoElements: Map<string, HTMLVideoElement>,
  mixedAudioBuffer: AudioBuffer | null,
  burnCaptions: boolean,
  segments: TranscriptSegment[],
  styleConfig: CaptionStyleConfig,
  signal: AbortSignal | undefined,
  onProgress: (update: { progress: number; status: string }) => void
): Promise<{ blob: Blob; extension: 'mp4' | 'webm'; mimeType: string }> {
  throwIfAborted(signal);
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas stream capture is not supported in this browser.');
  }

  const { mimeType, extension } = pickSupportedRecorderMimeType();
  const canvasStream = canvas.captureStream(fps);
  const combinedStream = new MediaStream(canvasStream.getVideoTracks());

  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  if (mixedAudioBuffer) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx({ sampleRate: mixedAudioBuffer.sampleRate });
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = mixedAudioBuffer;
      audioSource.connect(dest);
      dest.stream.getAudioTracks().forEach((track) => {
        combinedStream.addTrack(track);
      });
    }
  }

  const pixelCount = width * height;
  const videoBitsPerSecond = pixelCount > 3_000_000 ? 18_000_000 : 8_000_000;
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  // Draw initial frame before starting recorder
  const initialClip = videoClips.find((c) => 0 >= c.start && 0 < c.end);
  if (initialClip) {
    const firstVideo = videoElements.get(initialClip.videoUrl);
    if (firstVideo) {
      await seekVideoTo(firstVideo, initialClip.sourceOffset, signal);
      drawVideoFrameContain(ctx, firstVideo, width, height);
    }
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
  }
  if (burnCaptions) {
    const firstSeg = segments.find((seg) => 0 >= seg.start && 0 < seg.end);
    if (firstSeg) {
      renderCaptionOnCanvas(ctx, firstSeg, 0, styleConfig, width, height);
    }
  }

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.onerror = () => {
      reject(new Error('MediaRecorder encoding failed during export.'));
    };
  });

  let activePlayingUrl: string | null = null;
  let rafId = 0;

  try {
    recorder.start(250);
    if (audioSource) {
      audioSource.start(0);
    }

    const startPerf = performance.now();

    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (signal?.aborted) {
          reject(new DOMException('Export cancelled.', 'AbortError'));
          return;
        }

        const elapsed = (performance.now() - startPerf) / 1000;
        const clampedTime = Math.min(durationSeconds, elapsed);
        const activeClip = videoClips.find(
          (c) => clampedTime >= c.start && clampedTime < c.end
        );

        if (activeClip) {
          const vid = videoElements.get(activeClip.videoUrl);
          if (vid) {
            const desiredSourceTime =
              activeClip.sourceOffset + (clampedTime - activeClip.start);

            if (activePlayingUrl !== activeClip.videoUrl) {
              videoElements.forEach((otherVid, otherUrl) => {
                if (otherUrl !== activeClip.videoUrl) otherVid.pause();
              });
              activePlayingUrl = activeClip.videoUrl;
              vid.currentTime = desiredSourceTime;
              vid.play().catch(() => {});
            } else if (Math.abs(vid.currentTime - desiredSourceTime) > 0.35) {
              vid.currentTime = desiredSourceTime;
            }

            if (vid.readyState >= 2) {
              drawVideoFrameContain(ctx, vid, width, height);
            }
          }
        } else {
          if (activePlayingUrl !== null) {
            videoElements.forEach((v) => v.pause());
            activePlayingUrl = null;
          }
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, height);
        }

        if (burnCaptions) {
          const activeSeg = segments.find(
            (seg) => clampedTime >= seg.start && clampedTime < seg.end
          );
          if (activeSeg) {
            renderCaptionOnCanvas(
              ctx,
              activeSeg,
              clampedTime,
              styleConfig,
              width,
              height
            );
          }
        }

        const pct = Math.min(
          97,
          Math.max(1, Math.round((clampedTime / Math.max(0.01, durationSeconds)) * 97))
        );
        onProgress({
          progress: pct,
          status: `Recording video (${clampedTime.toFixed(1)}s / ${durationSeconds.toFixed(1)}s)...`,
        });

        if (elapsed >= durationSeconds) {
          resolve();
          return;
        }
        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);
    });

    onProgress({ progress: 98, status: 'Finalizing video file...' });
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const blob = await stopPromise;
    return { blob, extension, mimeType };
  } finally {
    if (rafId) window.cancelAnimationFrame(rafId);
    videoElements.forEach((v) => v.pause());
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // Ignore cleanup errors
    }
    try {
      audioSource?.stop();
    } catch {
      // Ignore cleanup errors
    }
    combinedStream.getTracks().forEach((t) => t.stop());
    canvasStream.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}

export async function exportCaptionedVideo(
  options: ExportVideoOptions
): Promise<ExportVideoResult> {
  const {
    projectName,
    aspectRatio,
    resolution,
    fps,
    burnCaptions,
    segments,
    styleConfig,
    activeMedia,
    timelineVideoClips,
    mediaClips,
    timelineAudioClips,
    activeAudio,
    signal,
    onProgress,
  } = options;

  throwIfAborted(signal);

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
      'No video loaded. Import a video clip in the Media tab before exporting.'
    );
  }

  onProgress({ progress: 1, status: 'Loading video frames & caption fonts...' });

  await ensureCaptionFontsLoaded(styleConfig.fontFamily);
  throwIfAborted(signal);

  const uniqueVideoUrls = Array.from(new Set(videoClips.map((c) => c.videoUrl)));
  const videoElements = new Map<string, HTMLVideoElement>();

  try {
    for (const url of uniqueVideoUrls) {
      const vid = await loadHiddenVideo(url, signal);
      videoElements.set(url, vid);
    }

    // Resolve true duration from probed <video> element if single clip had placeholder duration
    if (timelineVideoClips.length === 0 && videoClips.length === 1) {
      const vid = videoElements.get(videoClips[0].videoUrl);
      if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
        videoClips[0].end = Number(vid.duration.toFixed(2));
      } else if (videoClips[0].end <= 0) {
        videoClips[0].end = 24;
      }
    }

    const maxVideoEnd = videoClips.reduce((m, c) => Math.max(m, c.end), 0);
    const maxAudioEnd = timelineAudioClips.reduce((m, c) => Math.max(m, c.end), 0);
    const durationSeconds = Math.max(0.5, maxVideoEnd, maxAudioEnd);

    const audioClips: NormalizedAudioClip[] = [];
    if (timelineAudioClips.length > 0) {
      for (const clip of timelineAudioClips) {
        audioClips.push({
          url: clip.audioUrl,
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
          durationSeconds,
          activeAudio.durationSeconds ?? durationSeconds
        ),
        sourceOffset: 0,
      });
    }

    onProgress({ progress: 3, status: 'Preparing audio track...' });
    const mixedAudioBuffer = await renderMixedAudioBuffer(
      videoClips,
      audioClips,
      durationSeconds,
      signal
    );
    throwIfAborted(signal);

    const { width, height } = getExportDimensions(resolution, aspectRatio);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Unable to initialize offscreen 2D canvas for export.');
    }

    const webCodecsSetup = await probeWebCodecsSupport(
      width,
      height,
      fps,
      mixedAudioBuffer !== null,
      mixedAudioBuffer?.sampleRate ?? 48000
    );

    if (webCodecsSetup) {
      const blob = await encodeWithWebCodecs(
        canvas,
        ctx,
        width,
        height,
        fps,
        durationSeconds,
        videoClips,
        videoElements,
        mixedAudioBuffer,
        burnCaptions,
        segments,
        styleConfig,
        webCodecsSetup,
        signal,
        onProgress
      );
      onProgress({ progress: 100, status: 'Export complete' });
      return {
        blob,
        filename: buildExportFilename(projectName, activeMedia?.title, 'mp4'),
        mimeType: 'video/mp4',
        encoderUsed: 'webcodecs-mp4',
      };
    }

    // Fallback for Firefox or browsers lacking WebCodecs H.264/AudioEncoder
    const recorded = await encodeWithMediaRecorder(
      canvas,
      ctx,
      width,
      height,
      fps,
      durationSeconds,
      videoClips,
      videoElements,
      mixedAudioBuffer,
      burnCaptions,
      segments,
      styleConfig,
      signal,
      onProgress
    );

    onProgress({ progress: 100, status: 'Export complete' });
    return {
      blob: recorded.blob,
      filename: buildExportFilename(
        projectName,
        activeMedia?.title,
        recorded.extension
      ),
      mimeType: recorded.mimeType,
      encoderUsed: 'mediarecorder',
    };
  } finally {
    videoElements.forEach((vid) => {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
      vid.remove();
    });
    videoElements.clear();
  }
}
