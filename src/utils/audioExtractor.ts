export interface ExtractedAudioResult {
  audio: Float32Array;
  durationSeconds: number;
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

/**
 * Reads a selected video File (or blob URL fallback), decodes its audio stream
 * at 16 kHz via AudioContext, downmixes to mono Float32Array, normalizes quiet
 * audio if needed, and closes the AudioContext immediately afterward.
 */
export async function extractMono16kAudio(source: {
  file?: File;
  url?: string;
}): Promise<ExtractedAudioResult> {
  if (!source.file && !source.url) {
    throw new Error('No video selected. Import and select a video clip first.');
  }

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

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const audioCtx = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE });
  try {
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

    const { rms, peak } = computeRmsAndPeak(monoAudio);
    if (peak === 0 || rms < 1e-5) {
      throw new Error('This video has a silent audio track with no detectable speech.');
    }

    // Gently boost very quiet audio tracks without clipping loud transients
    if (peak > 0 && peak < 0.25) {
      const gain = Math.min(12, 0.7 / peak);
      for (let i = 0; i < monoAudio.length; i++) {
        monoAudio[i] = Math.max(-1, Math.min(1, monoAudio[i] * gain));
      }
    }

    return {
      audio: monoAudio,
      durationSeconds: monoAudio.length / TARGET_SAMPLE_RATE,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}
