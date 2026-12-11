export type TopMode = 'editor' | 'source' | 'export';

export type WhisperModelVariant = 'tiny' | 'base' | 'small';

export interface SourceTrimRange {
  start: number;
  end: number;
}

export interface SourceCutClip {
  id: string;
  mediaId: string;
  label: string;
  start: number;
  end: number;
}

export type RailTab =
  | 'media'
  | 'transcripts'
  | 'style'
  | 'animations'
  | 'presets'
  | 'audio';

export type CaptionAlignment = 'left' | 'center' | 'right';

export type AspectRatioOption = '9:16' | '16:9' | '4:5' | '1:1';

export type CaptionAnimationType =
  | 'word-bounce'
  | 'karaoke-sweep'
  | 'pop-scale'
  | 'fade-slide';

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  speaker: string;
  text: string;
  highlightWords: string[];
  emoji?: string;
}

export type CaptionBackdropStyle = 'none' | 'dark' | 'frost' | 'accent';

export interface CaptionStyleConfig {
  presetId: string;
  fontFamily: string;
  fontSize: number;
  uppercase: boolean;
  underline: boolean;
  alignment: CaptionAlignment;
  letterSpacing: number;
  positionX: number;
  positionY: number;
  wordsPerCaption: number;
  linesPerCaption: 1 | 2 | 3;
  lineHeight: number;
  backdropStyle: CaptionBackdropStyle;
  fillColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowEnabled: boolean;
  highlightColor: string;
  animationType: CaptionAnimationType;
  autoEmojis: boolean;
  soundFx: boolean;
}

export interface CaptionPreset {
  id: string;
  name: string;
  tagline: string;
  previewBg: string;
  previewAccent: string;
  config: Partial<CaptionStyleConfig>;
}

export interface MediaAssetItem {
  id: string;
  title: string;
  duration: string;
  durationSeconds?: number;
  resolution: string;
  fileSizeLabel?: string;
  videoUrl?: string;
  file?: File;
  sceneTheme: 'studio' | 'podcast' | 'desk';
}

export interface AudioTrackItem {
  id: string;
  title: string;
  category: string;
  bpm: number;
  duration: string;
  durationSeconds?: number;
  fileSizeLabel?: string;
  audioUrl?: string;
  file?: File;
  active?: boolean;
}

export interface TimelineVideoClip {
  id: string;
  mediaId: string;
  title: string;
  videoUrl: string;
  start: number;
  end: number;
  sourceOffset?: number;
}

export interface TimelineAudioClip {
  id: string;
  audioId: string;
  title: string;
  audioUrl: string;
  start: number;
  end: number;
  sourceOffset?: number;
}
