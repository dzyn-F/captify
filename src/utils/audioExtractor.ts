export interface ExtractedAudioResult {
  audio: Float32Array<ArrayBuffer>;
  durationSeconds: number;
}

export interface TimelineAudioSourceClip {
  file?: File;
  url?: string;
  start: number;
  end?: number;
  sourceOffset?: number;
}

export interface TimelineAudioRange {
  start: number;
  end: number;
}

export interface ExtractedTimelineAudioResult {
  audio: Float32Array<ArrayBuffer>;
  durationSeconds: number;
  activeRanges: TimelineAudioRange[];
}

const TARGET_SAMPLE_RATE = 16000;

function computeRmsAndPeak(samples: Float32Array): { rms: number; peak: number } {
  if (samples.length === 0) return { rms: 0, peak: 0 };
  let sumSq = 0;
  let peak = 0;
  // Sample stride keeps analysis instantaneous even on long videos
  const step = samples.length > 1_000_000 ? 4 : 1;
  let count = 0;
  for (let i = 0; i < samples.length; i += step) {
    const v = samples[i];
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
    count += 1;
  }
  return {
    rms: count > 0 ? Math.sqrt(sumSq / count) : 0,
    peak,
  };
}

function downmixChannelsToMono(buffer: AudioBuffer): Float32Array<ArrayBuffer> {
  const numChannels = buffer.numberOfChannels;
  const length = buffer.length;

  if (numChannels === 1) {
    const ch0 = buffer.getChannelData(0);
    const mono = new Float32Array(new ArrayBuffer(length * 4));
    mono.set(ch0);
    return mono;
  }

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  const mono = new Float32Array(new ArrayBuffer(length * 4));
  const scale = 1 / numChannels;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let c = 0; c < numChannels; c++) {
      sum += channels[c][i];
    }
    mono[i] = sum * scale;
  }

  // Guard against phase-inverted stereo tracks canceling speech when summed
  const mixedStats = computeRmsAndPeak(mono);
  let bestChannel = channels[0];
  let bestRms = computeRmsAndPeak(bestChannel).rms;
  for (let c = 1; c < channels.length; c++) {
    const chRms = computeRmsAndPeak(channels[c]).rms;
    if (chRms > bestRms) {
      bestRms = chRms;
      bestChannel = channels[c];
    }
  }

  if (mixedStats.rms < bestRms * 0.35) {
    const fallback = new Float32Array(new ArrayBuffer(length * 4));
    fallback.set(bestChannel);
    return fallback;
  }

  return mono;
}

async function decodeSourceTo16kMono(
  audioCtx: AudioContext,
  source: { file?: File; url?: string }
): Promise<Float32Array<ArrayBuffer>> {
  let arrayBuffer: ArrayBuffer;
  try {
    if (source.file) {
      arrayBuffer = await source.file.arrayBuffer();
    } else if (source.url) {
      const response = await fetch(source.url);
      if (!response.ok) {
        throw new Error('Failed to read the selected video file.');
      }
      arrayBuffer = await response.arrayBuffer();
    } else {
      throw new Error('No video selected. Import and select a video clip first.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('No video')) {
      throw err;
    }
    throw new Error('Unable to read the selected video file in browser memory.');
  }

  if (arrayBuffer.byteLength === 0) {
    throw new Error('The selected video file appears to be empty.');
  }

  let decoded: AudioBuffer;
  try {
    decoded = await audioCtx.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error(
      'This video has no audio track or uses an unsupported audio codec.'
    );
  }

  if (decoded.numberOfChannels === 0 || decoded.length === 0) {
    throw new Error('This video does not contain a playable audio track.');
  }

  let finalBuffer = decoded;
  if (
    decoded.sampleRate !== TARGET_SAMPLE_RATE &&
    typeof OfflineAudioContext !== 'undefined'
  ) {
    const targetLength = Math.max(
      1,
      Math.ceil(decoded.duration * TARGET_SAMPLE_RATE)
    );
    const monoSource = downmixChannelsToMono(decoded);
    const offlineCtx = new OfflineAudioContext(
      1,
      targetLength,
      TARGET_SAMPLE_RATE
    );
    const tempBuffer = offlineCtx.createBuffer(
      1,
      monoSource.length,
      decoded.sampleRate
    );
    tempBuffer.copyToChannel(monoSource, 0);
    const bufferSource = offlineCtx.createBufferSource();
    bufferSource.buffer = tempBuffer;
    bufferSource.connect(offlineCtx.destination);
    bufferSource.start(0);
    finalBuffer = await offlineCtx.startRendering();
  }

  const monoAudio = downmixChannelsToMono(finalBuffer);
  if (monoAudio.length === 0) {
    throw new Error('Extracted audio channel is empty.');
  }

  return monoAudio;
}

/**
 * Extracts and assembles a 16 kHz mono Float32Array matching the exact
 * cut/trimmed/moved clips on the timeline so Whisper timestamps align
 * 1:1 with timeline playback.
 */
export async function extractTimelineMono16kAudio(
  clips: TimelineAudioSourceClip[]
): Promise<ExtractedTimelineAudioResult> {
  const validClips = clips.filter((c) => Boolean(c.file || c.url));
  if (validClips.length === 0) {
    throw new Error('No video selected. Import and select a video clip first.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const audioCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
  const fileKeyMap = new WeakMap<File, string>();
  let fileCounter = 0;

  const getSourceKey = (clip: TimelineAudioSourceClip): string => {
    if (clip.url) return `url:${clip.url}`;
    if (clip.file) {
      let existing = fileKeyMap.get(clip.file);
      if (!existing) {
        fileCounter += 1;
        existing = `file:${fileCounter}:${clip.file.name}`;
        fileKeyMap.set(clip.file, existing);
      }
      return existing;
    }
    return '';
  };

  try {
    const decodedByKey = new Map<string, Float32Array<ArrayBuffer>>();
    for (const clip of validClips) {
      const key = getSourceKey(clip);
      if (!key || decodedByKey.has(key)) continue;
      const mono = await decodeSourceTo16kMono(audioCtx, {
        file: clip.file,
        url: clip.url,
      });
      decodedByKey.set(key, mono);
    }

    const sortedClips = [...validClips].sort((a, b) => a.start - b.start);

    // Resolve each clip's actual timeline span and source slice
    const resolvedSlices: Array<{
      sourceKey: string;
      samples: Float32Array<ArrayBuffer>;
      timelineStart: number;
      timelineEnd: number;
      sourceOffset: number;
      copyCount: number;
      srcStartIdx: number;
      dstStartIdx: number;
    }> = [];

    let timelineDuration = 0;

    for (const clip of sortedClips) {
      const key = getSourceKey(clip);
      const srcSamples = decodedByKey.get(key);
      if (!srcSamples) continue;

      const srcDurationSec = srcSamples.length / TARGET_SAMPLE_RATE;
      const startSec = Math.max(0, clip.start);
      const sourceOffsetSec = Math.max(0, clip.sourceOffset ?? 0);
      const maxRemainingSource = Math.max(0, srcDurationSec - sourceOffsetSec);
      const requestedEnd =
        typeof clip.end === 'number' && clip.end > startSec
          ? clip.end
          : startSec + maxRemainingSource;
      const clampedDuration = Math.min(
        Math.max(0, requestedEnd - startSec),
        maxRemainingSource
      );

      if (clampedDuration < 0.05) continue;

      const endSec = startSec + clampedDuration;
      timelineDuration = Math.max(timelineDuration, endSec);

      const srcStartIdx = Math.floor(sourceOffsetSec * TARGET_SAMPLE_RATE);
      const dstStartIdx = Math.floor(startSec * TARGET_SAMPLE_RATE);
      const desiredSamples = Math.floor(clampedDuration * TARGET_SAMPLE_RATE);
      const copyCount = Math.min(
        desiredSamples,
        Math.max(0, srcSamples.length - srcStartIdx)
      );
      if (copyCount <= 0) continue;

      resolvedSlices.push({
        sourceKey: key,
        samples: srcSamples,
        timelineStart: startSec,
        timelineEnd: startSec + copyCount / TARGET_SAMPLE_RATE,
        sourceOffset: sourceOffsetSec,
        copyCount,
        srcStartIdx,
        dstStartIdx,
      });
    }

    if (resolvedSlices.length === 0 || timelineDuration <= 0) {
      throw new Error('No playable audio spans were found in the timeline clips.');
    }

    const totalSamples = Math.max(
      1,
      Math.ceil(timelineDuration * TARGET_SAMPLE_RATE)
    );
    const timelineAudio = new Float32Array(new ArrayBuffer(totalSamples * 4));

    const rawRanges: Array<{
      sourceKey: string;
      start: number;
      end: number;
      sourceOffset: number;
    }> = [];

    for (const slice of resolvedSlices) {
      const limit = Math.min(
        slice.copyCount,
        timelineAudio.length - slice.dstStartIdx
      );
      if (limit <= 0) continue;

      let sumSq = 0;
      let slicePeak = 0;
      for (let i = 0; i < limit; i++) {
        const sample = slice.samples[slice.srcStartIdx + i];
        const abs = sample < 0 ? -sample : sample;
        if (abs > slicePeak) slicePeak = abs;
        sumSq += sample * sample;

        const mixed = timelineAudio[slice.dstStartIdx + i] + sample;
        timelineAudio[slice.dstStartIdx + i] = Math.max(-1, Math.min(1, mixed));
      }

      const sliceRms = Math.sqrt(sumSq / limit);
      if (slicePeak > 0 && sliceRms >= 1e-5) {
        rawRanges.push({
          sourceKey: slice.sourceKey,
          start: Number(slice.timelineStart.toFixed(3)),
          end: Number((slice.timelineStart + limit / TARGET_SAMPLE_RATE).toFixed(3)),
          sourceOffset: slice.sourceOffset,
        });
      }
    }

    const { rms, peak } = computeRmsAndPeak(timelineAudio);
    if (peak === 0 || rms < 1e-5 || rawRanges.length === 0) {
      throw new Error(
        'The timeline video clips have a silent audio track with no detectable speech.'
      );
    }

    // Gently boost very quiet timeline audio without clipping loud transients
    if (peak > 0 && peak < 0.25) {
      const gain = Math.min(12, 0.7 / peak);
      for (let i = 0; i < timelineAudio.length; i++) {
        timelineAudio[i] = Math.max(-1, Math.min(1, timelineAudio[i] * gain));
      }
    }

    // Merge consecutive ranges only when they are contiguous in BOTH timeline & source time
    const activeRanges: TimelineAudioRange[] = [];
    for (const r of rawRanges) {
      const prev = activeRanges[activeRanges.length - 1];
      const prevRaw =
        rawRanges[rawRanges.indexOf(r) - 1];
      const isContiguous =
        prev &&
        prevRaw &&
        r.sourceKey === prevRaw.sourceKey &&
        Math.abs(r.start - prev.end) <= 0.05 &&
        Math.abs(
          r.sourceOffset - (prevRaw.sourceOffset + (prevRaw.end - prevRaw.start))
        ) <= 0.05;

      if (isContiguous) {
        prev.end = Math.max(prev.end, r.end);
      } else {
        activeRanges.push({
          start: Number(r.start.toFixed(2)),
          end: Number(r.end.toFixed(2)),
        });
      }
    }

    return {
      audio: timelineAudio,
      durationSeconds: Number((timelineAudio.length / TARGET_SAMPLE_RATE).toFixed(2)),
      activeRanges,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

/**
 * Reads a selected video File (or blob URL fallback), decodes its audio stream
 * at 16 kHz via AudioContext, downmixes to mono Float32Array, normalizes quiet
 * audio if needed, and closes the AudioContext immediately afterward.
 */
export async function extractMono16kAudio(source: {
  file?: File;
  url?: string;
}): Promise<ExtractedAudioResult> {
  const result = await extractTimelineMono16kAudio([
    {
      file: source.file,
      url: source.url,
      start: 0,
      sourceOffset: 0,
    },
  ]);
  return {
    audio: result.audio,
    durationSeconds: result.durationSeconds,
  };
}
