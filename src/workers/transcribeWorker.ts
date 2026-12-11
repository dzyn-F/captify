import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionOutput,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';

import type { WhisperModelVariant } from '../types/editor';

// Always fetch models from Hugging Face CDN rather than local /models/ paths
env.allowLocalModels = false;

const WHISPER_MODELS: Record<
  WhisperModelVariant,
  { id: string; label: string }
> = {
  tiny: { id: 'onnx-community/whisper-tiny_timestamped', label: 'Whisper Tiny' },
  base: { id: 'onnx-community/whisper-base_timestamped', label: 'Whisper Base' },
  small: { id: 'onnx-community/whisper-small_timestamped', label: 'Whisper Small' },
};

const SAMPLE_RATE = 16000;

type WorkerDevice = 'webgpu' | 'wasm';

interface WebGpuCapability {
  device: WorkerDevice;
  supportsFp16: boolean;
}

interface TimelineAudioRange {
  start: number;
  end: number;
}

interface TranscribeRequestMessage {
  type: 'transcribe';
  requestId: string;
  audio: Float32Array;
  language?: string;
  modelVariant?: WhisperModelVariant;
  activeRanges?: TimelineAudioRange[];
}

interface ProgressPayload {
  status?: string;
  file?: string;
  progress?: number;
}

interface AudioSegment {
  startSample: number;
  endSample: number;
  rangeStartSec: number;
  rangeEndSec: number;
}

const workerScope = globalThis as unknown as {
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<TranscribeRequestMessage>) => void
  ) => void;
};

let cachedDevice: WorkerDevice | null = null;
let cachedSupportsFp16 = false;
let cachedModelVariant: WhisperModelVariant | null = null;
let cachedPipelinePromise: Promise<AutomaticSpeechRecognitionPipeline> | null =
  null;

async function detectDevice(): Promise<WebGpuCapability> {
  try {
    const nav = navigator as Navigator & {
      gpu?: {
        requestAdapter?: () => Promise<{
          features?: { has?: (name: string) => boolean };
        } | null>;
      };
    };
    const adapter = await nav.gpu?.requestAdapter?.();
    if (!adapter) {
      return { device: 'wasm', supportsFp16: false };
    }
    const supportsFp16 = Boolean(adapter.features?.has?.('shader-f16'));
    return { device: 'webgpu', supportsFp16 };
  } catch {
    return { device: 'wasm', supportsFp16: false };
  }
}

async function getTranscriber(
  requestId: string,
  modelVariant: WhisperModelVariant = 'base',
  forcedDevice?: WorkerDevice
): Promise<{
  transcriber: AutomaticSpeechRecognitionPipeline;
  device: WorkerDevice;
  modelVariant: WhisperModelVariant;
}> {
  const modelMeta = WHISPER_MODELS[modelVariant] ?? WHISPER_MODELS.base;
  let targetDevice: WorkerDevice;
  let supportsFp16 = cachedSupportsFp16;

  if (forcedDevice) {
    targetDevice = forcedDevice;
    if (forcedDevice === 'wasm') supportsFp16 = false;
  } else if (cachedDevice) {
    targetDevice = cachedDevice;
  } else {
    const cap = await detectDevice();
    targetDevice = cap.device;
    supportsFp16 = cap.supportsFp16;
  }

  if (
    !cachedPipelinePromise ||
    cachedDevice !== targetDevice ||
    cachedModelVariant !== modelVariant
  ) {
    const prevPipeline = cachedPipelinePromise;
    if (prevPipeline) {
      prevPipeline
        .then((p) => {
          const disposable = p as unknown as { dispose?: () => Promise<void> | void };
          return disposable.dispose?.();
        })
        .catch(() => {});
    }

    cachedDevice = targetDevice;
    cachedSupportsFp16 = supportsFp16;
    cachedModelVariant = modelVariant;

    workerScope.postMessage({
      type: 'status',
      requestId,
      status: 'loading-model',
      progress: 0,
      message: `Loading ${modelMeta.label} (${targetDevice.toUpperCase()})...`,
    });

    // Avoid q4 decoder quantization on WebGPU because 4-bit weights frequently
    // collapse into phrase-repetition loops on noisy video audio.
    const dtype =
      targetDevice === 'webgpu'
        ? supportsFp16
          ? ({ encoder_model: 'fp32', decoder_model_merged: 'fp16' } as const)
          : ({ encoder_model: 'fp32', decoder_model_merged: 'fp32' } as const)
        : ('q8' as const);

    const loadPromise = pipeline(
      'automatic-speech-recognition',
      modelMeta.id,
      {
        device: targetDevice,
        dtype,
        progress_callback: (info: ProgressPayload) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            const pct = Math.min(100, Math.max(0, Math.round(info.progress)));
            workerScope.postMessage({
              type: 'progress',
              requestId,
              status: 'downloading',
              progress: pct,
              file: info.file,
              message: `Downloading ${modelMeta.label} (${pct}%)...`,
            });
          } else if (info.status === 'initiate') {
            workerScope.postMessage({
              type: 'status',
              requestId,
              status: 'downloading',
              message: info.file
                ? `Fetching ${info.file.split('/').pop()}...`
                : `Preparing ${modelMeta.label} files...`,
            });
          } else if (info.status === 'ready') {
            workerScope.postMessage({
              type: 'status',
              requestId,
              status: 'ready',
              progress: 100,
              message: `${modelMeta.label} ready (${targetDevice.toUpperCase()}).`,
            });
          }
        },
      }
    ) as unknown as Promise<AutomaticSpeechRecognitionPipeline>;

    cachedPipelinePromise = loadPromise.catch((err) => {
      if (cachedPipelinePromise === loadPromise) {
        cachedPipelinePromise = null;
        cachedDevice = null;
        cachedModelVariant = null;
      }
      throw err;
    });
  }

  const transcriber = await cachedPipelinePromise;
  return { transcriber, device: targetDevice, modelVariant };
}

function segmentSingleSpan(
  audio: Float32Array,
  spanStartSample: number,
  spanEndSample: number,
  rangeStartSec: number,
  rangeEndSec: number
): AudioSegment[] {
  const spanLength = Math.max(0, spanEndSample - spanStartSample);
  if (spanLength < SAMPLE_RATE * 0.2) return [];

  const maxSegmentSamples = 24 * SAMPLE_RATE;
  const minSplitSamples = 12 * SAMPLE_RATE;

  // Compute 100ms frame RMS energies inside this span
  const frameSize = Math.floor(SAMPLE_RATE * 0.1); // 1600 samples = 100ms
  const numFrames = Math.max(1, Math.ceil(spanLength / frameSize));
  const frameRms = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = spanStartSample + f * frameSize;
    const end = Math.min(spanEndSample, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const v = audio[i];
      sumSq += v * v;
    }
    frameRms[f] = Math.sqrt(sumSq / Math.max(1, end - start));
  }

  // Estimate noise floor from lower 15th percentile (capped so loud music doesn't hide speech)
  const sorted = Array.from(frameRms).sort((a, b) => a - b);
  const p15 = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
  const p85 = sorted[Math.floor(sorted.length * 0.85)] ?? 0;
  const silenceThreshold = Math.max(
    0.0015,
    Math.min(0.018, Math.max(p15 * 2.2, p85 * 0.06))
  );

  // Build active speech intervals, bridging pauses shorter than 1.4s and padding +/-0.3s
  const bridgeFrames = 14; // 1.4s
  const padFrames = 3; // 0.3s

  const rawWindows: Array<{ startFrame: number; endFrame: number }> = [];
  let inActive = false;
  let activeStart = 0;
  let silentCount = 0;

  for (let f = 0; f < numFrames; f++) {
    const isAudible = frameRms[f] >= silenceThreshold;
    if (isAudible) {
      if (!inActive) {
        inActive = true;
        activeStart = f;
      }
      silentCount = 0;
    } else if (inActive) {
      silentCount += 1;
      if (silentCount > bridgeFrames) {
        const endFrame = Math.max(activeStart + 1, f - silentCount + 1);
        rawWindows.push({ startFrame: activeStart, endFrame });
        inActive = false;
        silentCount = 0;
      }
    }
  }
  if (inActive) {
    const endFrame = Math.max(activeStart + 1, numFrames - silentCount);
    rawWindows.push({ startFrame: activeStart, endFrame });
  }

  // Fallback to entire span if continuous uniform audio fell below adaptive gate
  if (rawWindows.length === 0) {
    rawWindows.push({ startFrame: 0, endFrame: numFrames });
  }

  // Merge overlapping padded windows clamped to [spanStartSample, spanEndSample]
  const mergedWindows: Array<{ startSample: number; endSample: number }> = [];
  for (const w of rawWindows) {
    const startSample = Math.max(
      spanStartSample,
      spanStartSample + (w.startFrame - padFrames) * frameSize
    );
    const endSample = Math.min(
      spanEndSample,
      spanStartSample + (w.endFrame + padFrames) * frameSize
    );
    if (endSample - startSample < SAMPLE_RATE * 0.25) continue;

    const prev = mergedWindows[mergedWindows.length - 1];
    if (prev && startSample <= prev.endSample + SAMPLE_RATE * 0.6) {
      prev.endSample = Math.max(prev.endSample, endSample);
    } else {
      mergedWindows.push({ startSample, endSample });
    }
  }

  if (mergedWindows.length === 0) {
    mergedWindows.push({ startSample: spanStartSample, endSample: spanEndSample });
  }

  // Subdivide any window longer than 24s at the quietest local pause in [12s, 24s]
  const finalSegments: AudioSegment[] = [];
  for (const win of mergedWindows) {
    let cursor = win.startSample;
    while (win.endSample - cursor > maxSegmentSamples) {
      const searchStartSample = cursor + minSplitSamples;
      const searchEndSample = Math.min(win.endSample, cursor + maxSegmentSamples);

      const startFrameIdx = Math.max(
        0,
        Math.floor((searchStartSample - spanStartSample) / frameSize)
      );
      const endFrameIdx = Math.min(
        numFrames - 1,
        Math.floor((searchEndSample - spanStartSample) / frameSize)
      );

      let quietestFrame = endFrameIdx;
      let minEnergy = Number.POSITIVE_INFINITY;
      for (let f = startFrameIdx; f <= endFrameIdx; f++) {
        // 3-frame smoothed energy finds true pause dips rather than single zero-crossings
        const prevE = frameRms[Math.max(0, f - 1)];
        const currE = frameRms[f];
        const nextE = frameRms[Math.min(numFrames - 1, f + 1)];
        const smoothed = (prevE + currE + nextE) / 3;
        if (smoothed < minEnergy) {
          minEnergy = smoothed;
          quietestFrame = f;
        }
      }

      const splitSample = Math.min(
        win.endSample,
        Math.max(
          searchStartSample,
          spanStartSample + (quietestFrame + 1) * frameSize
        )
      );
      finalSegments.push({
        startSample: cursor,
        endSample: splitSample,
        rangeStartSec,
        rangeEndSec,
      });
      cursor = splitSample;
    }

    if (win.endSample - cursor >= SAMPLE_RATE * 0.25) {
      finalSegments.push({
        startSample: cursor,
        endSample: win.endSample,
        rangeStartSec,
        rangeEndSec,
      });
    }
  }

  return finalSegments;
}

/**
 * Splits long audio at natural quiet pauses into <= 24-second segments and skips
 * extended pure-silence regions so Whisper stays within its native 30s context
 * window without cross-chunk stride corruption or silence hallucinations.
 */
function segmentAudioForWhisper(
  audio: Float32Array,
  activeRanges?: TimelineAudioRange[]
): AudioSegment[] {
  if (!activeRanges || activeRanges.length === 0) {
    return segmentSingleSpan(
      audio,
      0,
      audio.length,
      0,
      audio.length / SAMPLE_RATE
    );
  }

  const allSegments: AudioSegment[] = [];
  for (const range of activeRanges) {
    const startSample = Math.max(
      0,
      Math.min(audio.length, Math.floor(range.start * SAMPLE_RATE))
    );
    const endSample = Math.max(
      startSample,
      Math.min(audio.length, Math.ceil(range.end * SAMPLE_RATE))
    );
    if (endSample - startSample < SAMPLE_RATE * 0.2) continue;

    const spanSegments = segmentSingleSpan(
      audio,
      startSample,
      endSample,
      range.start,
      range.end
    );
    allSegments.push(...spanSegments);
  }

  return allSegments;
}

async function runTranscription(
  transcriber: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
  language: string | undefined,
  requestId: string,
  activeRanges?: TimelineAudioRange[]
): Promise<{
  text: string;
  chunks: Array<{ text: string; timestamp: [number | null, number | null] }>;
}> {
  const segments = segmentAudioForWhisper(audio, activeRanges);
  const combinedChunks: Array<{
    text: string;
    timestamp: [number | null, number | null];
  }> = [];
  const combinedTexts: string[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segAudio = audio.subarray(seg.startSample, seg.endSample);
    const segOffsetSec = seg.startSample / SAMPLE_RATE;
    const segDurationSec = segAudio.length / SAMPLE_RATE;

    const pct = Math.round((i / segments.length) * 100);
    workerScope.postMessage({
      type: 'progress',
      requestId,
      status: 'transcribing',
      progress: pct,
      message:
        segments.length > 1
          ? `Transcribing clip ${i + 1} of ${segments.length}...`
          : 'Transcribing timeline speech...',
    });

    const result = (await transcriber(segAudio, {
      return_timestamps: 'word',
      chunk_length_s: 28,
      stride_length_s: 4,
      max_new_tokens: 256,
      condition_on_previous_text: false,
      repetition_penalty: 1.2,
      no_repeat_ngram_size: 3,
      do_sample: false,
      language: language || 'english',
      task: 'transcribe',
    } as Parameters<AutomaticSpeechRecognitionPipeline>[1])) as AutomaticSpeechRecognitionOutput;

    const rawText = (result.text ?? '').trim();
    if (rawText) {
      combinedTexts.push(rawText);
    }

    const rawChunks = result.chunks ?? [];
    if (rawChunks.length > 0) {
      for (const ch of rawChunks) {
        const cleanText = (ch.text ?? '').trim();
        if (!cleanText) continue;

        const [localStart, localEnd] = ch.timestamp ?? [null, null];
        // Drop timestamp chunks that fall completely outside this segment
        if (
          typeof localStart === 'number' &&
          Number.isFinite(localStart) &&
          localStart > segDurationSec + 0.5
        ) {
          continue;
        }

        const clampedStart =
          typeof localStart === 'number' && Number.isFinite(localStart)
            ? Math.max(0, Math.min(segDurationSec - 0.1, localStart))
            : 0;

        const clampedEnd =
          typeof localEnd === 'number' && Number.isFinite(localEnd)
            ? Math.max(clampedStart, Math.min(segDurationSec, localEnd))
            : null;

        const globalStart = Math.max(
          seg.rangeStartSec,
          Math.min(seg.rangeEndSec - 0.05, segOffsetSec + clampedStart)
        );
        const globalEnd =
          clampedEnd !== null
            ? Math.max(
                globalStart,
                Math.min(seg.rangeEndSec, segOffsetSec + clampedEnd)
              )
            : null;

        combinedChunks.push({
          text: cleanText,
          timestamp: [
            Number(globalStart.toFixed(2)),
            globalEnd !== null ? Number(globalEnd.toFixed(2)) : null,
          ],
        });
      }
    } else if (rawText) {
      combinedChunks.push({
        text: rawText,
        timestamp: [
          Number(Math.max(seg.rangeStartSec, segOffsetSec).toFixed(2)),
          Number(
            Math.min(seg.rangeEndSec, segOffsetSec + segDurationSec).toFixed(2)
          ),
        ],
      });
    }
  }

  return {
    text: combinedTexts.join(' ').trim(),
    chunks: combinedChunks,
  };
}

workerScope.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'transcribe') return;

  const { requestId, audio, language, modelVariant = 'base', activeRanges } = msg;
  const resolvedVariant: WhisperModelVariant =
    modelVariant === 'tiny' || modelVariant === 'small' ? modelVariant : 'base';

  try {
    let loaded: {
      transcriber: AutomaticSpeechRecognitionPipeline;
      device: WorkerDevice;
      modelVariant: WhisperModelVariant;
    };

    try {
      loaded = await getTranscriber(requestId, resolvedVariant);
    } catch (loadErr) {
      if (cachedDevice === 'webgpu') {
        cachedPipelinePromise = null;
        cachedDevice = null;
        cachedModelVariant = null;
        loaded = await getTranscriber(requestId, resolvedVariant, 'wasm');
      } else {
        throw loadErr;
      }
    }

    workerScope.postMessage({
      type: 'status',
      requestId,
      status: 'transcribing',
      progress: 0,
      message: `Transcribing speech (${WHISPER_MODELS[resolvedVariant].label} · ${loaded.device.toUpperCase()})...`,
    });

    let output: {
      text: string;
      chunks: Array<{ text: string; timestamp: [number | null, number | null] }>;
    };

    try {
      output = await runTranscription(
        loaded.transcriber,
        audio,
        language,
        requestId,
        activeRanges
      );
    } catch (inferErr) {
      // Fall back to WASM if WebGPU fails mid-inference
      if (loaded.device === 'webgpu') {
        cachedPipelinePromise = null;
        cachedDevice = null;
        cachedModelVariant = null;
        loaded = await getTranscriber(requestId, resolvedVariant, 'wasm');
        output = await runTranscription(
          loaded.transcriber,
          audio,
          language,
          requestId,
          activeRanges
        );
      } else {
        throw inferErr;
      }
    }

    workerScope.postMessage({
      type: 'result',
      requestId,
      device: loaded.device,
      modelVariant: loaded.modelVariant,
      text: output.text,
      chunks: output.chunks,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Transcription failed in worker.';
    workerScope.postMessage({
      type: 'error',
      requestId,
      message,
    });
  }
});
