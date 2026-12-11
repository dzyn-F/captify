import { CaptionStyleConfig, TranscriptSegment } from '../types/editor';

export interface WorkerVideoSource {
  key: string;
  url: string;
  file?: File;
}

export interface WorkerVideoClip {
  sourceKey: string;
  start: number;
  end: number;
  sourceOffset: number;
}

export interface WorkerAudioPayload {
  sampleRate: number;
  numberOfFrames: number;
  ch0: Float32Array;
  ch1: Float32Array;
}

export interface ExportWorkerJob {
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  burnCaptions: boolean;
  segments: TranscriptSegment[];
  styleConfig: CaptionStyleConfig;
  videoSources: WorkerVideoSource[];
  videoClips: WorkerVideoClip[];
  audio: WorkerAudioPayload | null;
}

export type ExportWorkerIncomingMessage =
  | { type: 'start'; job: ExportWorkerJob }
  | { type: 'cancel' };

export type ExportWorkerOutgoingMessage =
  | { type: 'progress'; progress: number; status: string }
  | {
      type: 'done';
      buffer: ArrayBuffer;
      codecLabel: string;
      hasAudio: boolean;
    }
  | { type: 'cancelled' }
  | { type: 'error'; message: string };
