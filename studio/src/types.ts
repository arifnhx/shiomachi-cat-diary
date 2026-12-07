export type ClipStage = 'scripted' | 'storyboarded' | 'generated' | 'editing' | 'done';

export interface MediaAsset {
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'image';
  source: string;
  relativePath: string;
  url: string;
  thumbnailUrl: string | null;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasVideo: boolean;
  hasAudio: boolean;
  size: number;
}

export interface ClipFilters {
  preset: 'none' | 'warm35mm' | 'vintage' | 'bw' | 'cool';
  brightness: number; // -0.5..0.5
  contrast: number;   // 0.5..2.0
  saturation: number; // 0..2.5
  vignette: boolean;
}

export interface ClipCrop {
  zoom: number; // 0.5..3.0 (1 = 100%, >1 crop in, <1 crop out)
  x: number;    // -50..50 (%)
  y: number;    // -50..50 (%)
}

export interface VideoClip {
  id: string;
  mediaId: string;
  name: string;
  thumbnailUrl?: string | null;
  sourceDuration: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
  volume: number;
  muted: boolean;
  hasAudio: boolean;
  filters: ClipFilters;
  crop?: ClipCrop;
}

export type TransitionType =
  | 'none'
  | 'fade'
  | 'fadeblack'
  | 'dissolve'
  | 'wipeleft'
  | 'wiperight'
  | 'slideleft'
  | 'slideup'
  | 'circleopen'
  | 'smoothleft'
  | 'zoomin';

export interface TransitionConfig {
  type: TransitionType;
  duration: number; // seconds
}

export type TitleTemplate =
  | 'jp_drama_corner'
  | 'jp_vertical'
  | 'editorial_chapter'
  | 'cinema_minimal'
  | 'broadcast_bar'
  | 'plain';

export interface OverlayItem {
  id: string;
  kind: 'text' | 'lower_third' | 'title_card' | 'image';
  template?: TitleTemplate;
  label: string;
  eyebrow?: string;
  text: string;
  subtext?: string;
  mediaId?: string;
  start: number;
  end: number;
  x: number; // percentage 0..100
  y: number; // percentage 0..100
  align?: 'left' | 'center' | 'right';
  scale: number; // percentage (for image)
  fontFamily?: string;
  fontSize: number;
  color: string;
  accentColor?: string;
  bgColor: string;
  bgOpacity: number;
  opacity: number;
  animation: 'none' | 'fade' | 'slideUp' | 'pop';
}

export interface CaptionItem {
  id: string;
  start: number;
  end: number;
  speaker?: string;
  clipId?: string;
  locked?: boolean;
  jpText?: string;
  enText?: string;
  text: string; // fallback / combined preview label
}

export type CaptionBoxStyle = 'none' | 'pill' | 'bar' | 'shadow';

export interface CaptionLangStyle {
  visible: boolean;
  fontFamily: string;
  fontSize: number;
  color: string;
  boxStyle: CaptionBoxStyle;
  bgColor: string;
  bgOpacity: number;
  outline: boolean;
  bold: boolean;
}

export interface CaptionStyle {
  position: 'bottom' | 'center' | 'top';
  gap: number; // px between primary & secondary boxes
  primary: CaptionLangStyle;   // Japanese
  secondary: CaptionLangStyle; // English
}

export interface AudioClip {
  id: string;
  mediaId: string;
  name: string;
  sourceDuration: number;
  start: number; // timeline start seconds
  trimStart: number;
  trimEnd: number;
  volume: number;
  muted: boolean;
}

export interface TimelineState {
  aspectRatio: '16:9' | '9:16' | '1:1';
  fps: number;
  videoClips: VideoClip[];
  transitions: Record<string, TransitionConfig>; // keyed by preceding videoClip.id
  overlays: OverlayItem[];
  captions: CaptionItem[];
  captionStyle: CaptionStyle;
  audioClips: AudioClip[];
}

export interface ExportRecord {
  id: string;
  fileName: string;
  url: string;
  resolution: string;
  duration: number;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  episodeCode: string;
  status: 'planning' | 'in_production' | 'editing' | 'exported';
  description: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  timeline: TimelineState;
  exports: ExportRecord[];
}

export interface ParsedClipScript {
  key: string;
  clipNumber: number;
  timeRange: string;
  title: string;
  storyboardPrompt: string;
  videoPrompt: string;
  dialogues: Array<{
    localStart?: number;
    localEnd?: number;
    start: number;
    end: number;
    speaker: string;
    jp: string;
    en: string;
  }>;
}

export interface ParsedSegment {
  segmentNumber: number;
  fileName: string;
  header: string;
  description: string;
  requiredRefs: string[];
  clips: ParsedClipScript[];
}

export interface ParsedEpisode {
  episodeCode: string;
  title: string;
  summary: string;
  segments: ParsedSegment[];
  clipFiles: Array<{ name: string; relativePath: string }>;
}

export interface WorkspacePayload {
  workspaceName: string;
  workspacePath: string;
  episodes: ParsedEpisode[];
  referenceImages: Array<{ name: string; url: string; size: number }>;
  seriesBibleExcerpt: string;
  clipStatuses: Record<string, ClipStage>;
  projects: Project[];
}

export interface RenderJob {
  id: string;
  projectId: string;
  status: 'rendering' | 'done' | 'error';
  progress: number;
  outputUrl: string | null;
  fileName: string;
  error: string | null;
  duration?: number;
}

export type SelectionTarget =
  | { type: 'video'; id: string }
  | { type: 'video_multi'; ids: string[] }
  | { type: 'transition'; afterClipId: string }
  | { type: 'overlay'; id: string }
  | { type: 'caption'; id: string }
  | { type: 'audio'; id: string }
  | null;
