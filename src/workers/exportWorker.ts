import {
  ALL_FORMATS,
  AudioCodec,
  AudioSample,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  UrlSource,
  VideoCodec,
} from 'mediabunny';
import {
  ensureWorkerCaptionFontsLoaded,
  renderCaptionOnCanvas,
} from '../utils/canvasCaptionRenderer';
import {
  ExportWorkerIncomingMessage,
  ExportWorkerJob,
  ExportWorkerOutgoingMessage,
} from './exportWorkerTypes';

const workerSelf = self as unknown as {
  onmessage: ((ev: MessageEvent<ExportWorkerIncomingMessage>) => void) | null;
  postMessage(
    message: ExportWorkerOutgoingMessage,
    transfer?: Transferable[]
  ): void;
};

let cancelled = false;
let running = false;

function throwIfCancelled(): void {
  if (cancelled) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }
}

function postProgress(progress: number, status: string): void {
  workerSelf.postMessage({ type: 'progress', progress, status });
}

function getTargetVideoBitrate(width: number, height: number, fps: number): number {
  const pixelsPerSec = width * height * fps;
  if (pixelsPerSec > 450_000_000) return 44_000_000; // 4K60
  if (pixelsPerSec > 200_000_000) return 28_000_000; // 4K24/30
  if (pixelsPerSec > 100_000_000) return 18_000_000; // 1080p60
  if (pixelsPerSec > 45_000_000) return 12_000_000;  // 1080p24/30 or 720p60
  return 7_000_000; // 720p24/30 and lower
}

function formatVideoCodecLabel(codec: VideoCodec): string {
  switch (codec) {
    case 'avc':
      return 'H.264';
    case 'hevc':
      return 'H.265';
    case 'vp9':
      return 'VP9';
    case 'av1':
      return 'AV1';
    default:
      return codec.toUpperCase();
  }
}

function formatAudioCodecLabel(codec: AudioCodec): string {
  switch (codec) {
    case 'aac':
      return 'AAC';
    case 'opus':
      return 'Opus';
    case 'mp3':
      return 'MP3';
    default:
      return codec.toUpperCase();
  }
}

interface OpenedSourceTrack {
  input: Input;
  sink: CanvasSink;
  firstTimestamp: number;
  duration: number;
}

interface ClipRun {
  clipIdx: number;
  startFrame: number;
  endFrameExclusive: number;
}

async function runExportJob(job: ExportWorkerJob): Promise<void> {
  const {
    width,
    height,
    fps,
    totalFrames,
    burnCaptions,
    segments,
    styleConfig,
    videoSources,
    videoClips,
    audio,
  } = job;

  throwIfCancelled();

  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    throw new Error(
      'Background WebCodecs export (OffscreenCanvas + VideoEncoder) is unavailable in this browser.'
    );
  }

  postProgress(3, 'Initializing background worker & caption fonts...');

  if (burnCaptions) {
    await ensureWorkerCaptionFontsLoaded(styleConfig.fontFamily);
  }
  throwIfCancelled();

  const openedSources = new Map<string, OpenedSourceTrack>();
  let output: Output<Mp4OutputFormat, BufferTarget> | null = null;
  let videoSource: CanvasSource | null = null;
  let audioSource: AudioSampleSource | null = null;
  let finalized = false;

  try {
    postProgress(4, 'Opening full-resolution WebCodecs source decoders...');

    for (const src of videoSources) {
      throwIfCancelled();
      const input = new Input({
        formats: ALL_FORMATS,
        source: src.file ? new BlobSource(src.file) : new UrlSource(src.url),
      });

      const readable = await input.canRead();
      if (!readable) {
        input.dispose();
        throw new Error(
          'Unable to demux source video container. Please use MP4, MOV, WebM, or MKV.'
        );
      }

      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack) {
        input.dispose();
        throw new Error('Source media file does not contain a video track.');
      }

      const canDecode = await videoTrack.canDecode();
      if (!canDecode) {
        input.dispose();
        throw new Error(
          'Your browser WebCodecs decoder does not support this video codec.'
        );
      }

      const [firstTimestamp, trackDuration] = await Promise.all([
        videoTrack.getFirstTimestamp(),
        videoTrack.computeDuration(),
      ]);

      const sink = new CanvasSink(videoTrack, {
        width,
        height,
        fit: 'contain',
        poolSize: 2,
        alpha: true,
        decoderOptions: {
          hardwareAcceleration: 'no-preference',
        },
      });

      openedSources.set(src.key, {
        input,
        sink,
        firstTimestamp: Number.isFinite(firstTimestamp) ? firstTimestamp : 0,
        duration: Number.isFinite(trackDuration) ? trackDuration : 0,
      });
    }

    throwIfCancelled();

    const format = new Mp4OutputFormat({ fastStart: 'in-memory' });
    const target = new BufferTarget();
    output = new Output({ format, target });

    const videoBitrate = getTargetVideoBitrate(width, height, fps);
    const videoQuality = new Quality({
      bitrate: videoBitrate,
      bitrateMode: 'variable',
    });

    const videoCodec = await getFirstEncodableVideoCodec(
      ['avc', 'vp9', 'av1', 'hevc'],
      {
        width,
        height,
        quality: videoQuality,
        frameRate: fps,
      }
    );

    if (!videoCodec) {
      throw new Error(
        `Your browser's WebCodecs encoder could not initialize for ${width}×${height} at ${fps} fps.`
      );
    }

    // Use alpha:true + explicit opaque fill per frame to avoid Firefox VideoFrame opaque-canvas bugs
    const compositor = new OffscreenCanvas(width, height);
    const ctx = compositor.getContext('2d', { alpha: true });
    if (!ctx) {
      throw new Error('Failed to create OffscreenCanvas 2D context in worker.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    videoSource = new CanvasSource(compositor, {
      codec: videoCodec,
      quality: videoQuality,
      keyFrameInterval: 2,
      latencyMode: 'quality',
    });
    output.addVideoTrack(videoSource, { frameRate: fps });

    let codecLabel = formatVideoCodecLabel(videoCodec);
    let hasAudioTrack = false;

    if (audio) {
      const audioQuality = new Quality({
        bitrate: 192_000,
        bitrateMode: 'variable',
      });
      const audioCodec = await getFirstEncodableAudioCodec(
        format.getSupportedAudioCodecs().filter((c): c is AudioCodec =>
          ['aac', 'opus', 'mp3'].includes(c)
        ),
        {
          numberOfChannels: 2,
          sampleRate: audio.sampleRate,
          quality: audioQuality,
        }
      );

      if (!audioCodec) {
        throw new Error(
          'No supported WebCodecs audio encoder (AAC or Opus) is available in this browser.'
        );
      }

      audioSource = new AudioSampleSource({
        codec: audioCodec,
        quality: audioQuality,
      });
      output.addAudioTrack(audioSource);
      codecLabel = `${codecLabel} + ${formatAudioCodecLabel(audioCodec)}`;
      hasAudioTrack = true;
    }

    throwIfCancelled();
    await output.start();

    // Map each output frame to its timeline clip and group contiguous runs
    const runs: ClipRun[] = [];
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      const timeSec = frameIdx / fps;
      let matchedIdx = -1;
      for (let i = 0; i < videoClips.length; i++) {
        const c = videoClips[i];
        if (timeSec >= c.start && timeSec < c.end) {
          matchedIdx = i;
          break;
        }
      }
      const lastRun = runs[runs.length - 1];
      if (lastRun && lastRun.clipIdx === matchedIdx) {
        lastRun.endFrameExclusive = frameIdx + 1;
      } else {
        runs.push({
          clipIdx: matchedIdx,
          startFrame: frameIdx,
          endFrameExclusive: frameIdx + 1,
        });
      }
    }

    let lastProgressReportMs = 0;

    const addCompositorFrame = async (frameIdx: number) => {
      throwIfCancelled();
      const timestampSec = frameIdx / fps;
      const nextTimestampSec = (frameIdx + 1) / fps;
      const durationSec = Math.max(0.0001, nextTimestampSec - timestampSec);

      await videoSource!.add(timestampSec, durationSec);

      const now = performance.now();
      if (
        frameIdx === 0 ||
        frameIdx === totalFrames - 1 ||
        now - lastProgressReportMs >= 60
      ) {
        lastProgressReportMs = now;
        const pct = Math.min(
          92,
          Math.max(5, Math.round(((frameIdx + 1) / totalFrames) * 87) + 5)
        );
        postProgress(
          pct,
          `Rendering frames (${frameIdx + 1}/${totalFrames}) · ${width}×${height} @ ${Number(
            fps.toFixed(2)
          )}fps`
        );
      }
    };

    const drawCaptionForTime = (timeSec: number) => {
      if (!burnCaptions) return;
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
    };

    for (const run of runs) {
      throwIfCancelled();

      if (run.clipIdx === -1) {
        for (
          let frameIdx = run.startFrame;
          frameIdx < run.endFrameExclusive;
          frameIdx++
        ) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, height);
          drawCaptionForTime(frameIdx / fps);
          await addCompositorFrame(frameIdx);
        }
        continue;
      }

      const clip = videoClips[run.clipIdx];
      const src = openedSources.get(clip.sourceKey);
      if (!src) {
        for (
          let frameIdx = run.startFrame;
          frameIdx < run.endFrameExclusive;
          frameIdx++
        ) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, width, height);
          drawCaptionForTime(frameIdx / fps);
          await addCompositorFrame(frameIdx);
        }
        continue;
      }

      const minSourceTs = src.firstTimestamp;
      const maxSourceTs =
        src.duration > minSourceTs + 0.002
          ? src.duration - 0.001
          : minSourceTs;

      const timestamps: number[] = [];
      let prevTs = minSourceTs;
      for (
        let frameIdx = run.startFrame;
        frameIdx < run.endFrameExclusive;
        frameIdx++
      ) {
        const timeSec = frameIdx / fps;
        const rawSourceTs =
          clip.sourceOffset + Math.max(0, timeSec - clip.start);
        const clamped = Math.max(minSourceTs, Math.min(maxSourceTs, rawSourceTs));
        const monotonicTs = Math.max(prevTs, clamped);
        prevTs = monotonicTs;
        timestamps.push(monotonicTs);
      }

      let offsetInRun = 0;
      for await (const wrapped of src.sink.canvasesAtTimestamps(timestamps)) {
        throwIfCancelled();

        const frameIdx = run.startFrame + offsetInRun;
        offsetInRun += 1;

        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        if (wrapped) {
          ctx.drawImage(wrapped.canvas, 0, 0);
        }

        drawCaptionForTime(frameIdx / fps);
        await addCompositorFrame(frameIdx);
      }
    }

    videoSource.close();

    if (audioSource && audio) {
      postProgress(94, 'Encoding synced audio track in worker...');
      const { sampleRate, numberOfFrames, ch0, ch1 } = audio;
      const chunkFrames = 1024;

      for (let offset = 0; offset < numberOfFrames; offset += chunkFrames) {
        throwIfCancelled();

        const framesThisChunk = Math.min(chunkFrames, numberOfFrames - offset);
        const planar = new Float32Array(framesThisChunk * 2);
        planar.set(ch0.subarray(offset, offset + framesThisChunk), 0);
        planar.set(
          ch1.subarray(offset, offset + framesThisChunk),
          framesThisChunk
        );

        const audioSample = new AudioSample({
          data: planar,
          format: 'f32-planar',
          numberOfChannels: 2,
          sampleRate,
          timestamp: offset / sampleRate,
        });

        try {
          await audioSource.add(audioSample);
        } finally {
          audioSample.close();
        }
      }

      audioSource.close();
    }

    postProgress(97, 'Finalizing MP4 container...');
    await output.finalize();
    finalized = true;

    const buffer = target.buffer;
    if (!buffer) {
      throw new Error('Export completed without generating MP4 data.');
    }

    workerSelf.postMessage(
      {
        type: 'done',
        buffer,
        codecLabel,
        hasAudio: hasAudioTrack,
      },
      [buffer]
    );
  } finally {
    openedSources.forEach((src) => {
      try {
        src.input.dispose();
      } catch {
        // Ignore dispose errors
      }
    });
    openedSources.clear();

    if (output && !finalized) {
      try {
        await output.cancel();
      } catch {
        // Ignore cancel cleanup errors
      }
    }
  }
}

workerSelf.onmessage = (event) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    cancelled = true;
    return;
  }

  if (msg.type === 'start') {
    if (running) return;
    running = true;
    cancelled = false;

    runExportJob(msg.job)
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') {
          workerSelf.postMessage({ type: 'cancelled' });
          return;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Background video export failed.';
        workerSelf.postMessage({ type: 'error', message });
      })
      .finally(() => {
        running = false;
      });
  }
};
