export type BibleVersion = 'NVI' | 'ARA' | 'NVT';

export interface BibleVerse {
  book: string;
  chapter: number;
  verse: number;
  text: string;
  version: BibleVersion;
  reference?: string;
}

export interface SupportingScripture {
  reference: string;
  text: string;
}

export type SlideLayoutType = 'hero' | 'scripture' | 'points' | 'appeal';

export type SlideAspectRatio = '16:9' | '4:3' | '1:1' | '21:9' | '16:10' | '9:16';

export type SlideAspectPreset = '16:9' | '4:3' | '1:1' | 'custom';

export type SlideBackgroundMode = 'single' | 'per-topic';

export type SlideVisualStyle =
  | 'ai'
  | 'original'
  | 'cinematic'
  | 'airy'
  | 'dramatic'
  | 'documentary'
  | 'minimal_editorial';

export type ResolvedSlideVisualStyle = Exclude<SlideVisualStyle, 'ai'>;

export type SlideBackgroundPreset =
  | 'cinematic'
  | 'airy'
  | 'dramatic'
  | 'documentary'
  | 'minimal'
  | 'horizon';

export type VersesPerTelaoScreen = 1 | 2;

export interface SlideBackgroundAsset {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  createdAt: string;
  updatedAt: string;
}

export interface SermonSlide {
  topicId: string;
  layout: SlideLayoutType;
  theme: 'noir' | 'gold' | 'minimal' | 'warm';
  eyebrow?: string;
  headline: string;
  subtitle?: string;
  keyPoints: string[];
  scriptureReference?: string;
  scriptureText?: string;
  footerCallout?: string;
  visualStyle?: ResolvedSlideVisualStyle;
  backgroundPreset?: SlideBackgroundPreset;
  customBackgroundUrl?: string;
  fontScale?: number; // 0.75 to 3.0
  preserveOriginalVisual?: boolean;
}

export interface SermonTopic {
  id: string;
  order: number;
  title: string;
  scriptureReference?: string;
  scriptureText?: string;
  supportingScriptures?: SupportingScripture[];
  targetMinutes: number;
  notes: string[];
  slide?: SermonSlide;
  slideHeadline?: string;
  slideSubtitle?: string;
  slideKeyPoints?: string[];
  slideVerse?: string;
  slideLayout?: SlideLayoutType;
  slideTheme?: 'noir' | 'gold' | 'sky' | 'parchment';
  customBackgroundUrl?: string;
  fontScale?: number;
  completed?: boolean;
}

export interface OutlineImportAudit {
  fileName: string;
  fileFormat: 'pdf' | 'docx' | 'doc' | 'txt' | 'pptx';
  extractedCharacters: number;
  totalBibleVersesDetected: number;
  totalBibleVersesPreserved: number;
  reconciledCount: number;
  verses: SupportingScripture[];
}

export type AppUiTheme = 'light' | 'dark';

export interface QuickNote {
  id: string;
  title: string;
  content: string;
  updatedAt: string;
}

export interface SermonAudioTrack {
  id?: string;
  url: string;
  fileName: string;
  defaultVolume: number; // 0.0 to 1.0
  loop: boolean;
  driveFileId?: string;
}

export interface ProjectionAudioState {
  url: string;
  fileName: string;
  isPlaying: boolean;
  volume: number; // 0.0 to 1.0
  loop: boolean;
  commandSeq?: number;
}

export interface SermonPreachedRecord {
  id: string;
  date: string; // YYYY-MM-DD
  locationNotes?: string;
  createdAt?: string;
}

export interface Sermon {
  id: string;
  title: string;
  theme: string;
  mainPassage: string;
  targetTotalMinutes: number;
  createdAt: string;
  updatedAt: string;
  topics: SermonTopic[];
  speakerNotes?: string;
  tags?: string[];
  folder?: string;
  subFolder?: string;
  isFavorite?: boolean;
  importAudit?: OutlineImportAudit;
  presentationAspect?: SlideAspectRatio;
  presentationBackgroundMode?: SlideBackgroundMode;
  presentationVisualStyle?: SlideVisualStyle;
  audioTrack?: SermonAudioTrack;
  audioTracks?: SermonAudioTrack[];
  preachedRecords?: SermonPreachedRecord[];
}

export interface ScheduleEvent {
  id: string;
  title: string;
  churchOrLocation: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  durationMinutes: number;
  sermonId?: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  notes?: string;
}

export type SlideTheme = 'noir' | 'gold' | 'minimal' | 'warm';

export interface CustomVerseSlide {
  reference: string;
  text: string;
  version: string;
  fontScale?: number;
  backgroundColor?: string;
  backgroundImageUrl?: string;
  textMode?: 'light' | 'dark';
}

export interface ProjectionRoomSnapshot {
  code: string;
  sermonId: string;
  sermonTitle: string;
  mainPassage: string;
  topics: SermonTopic[];
  currentTopicIndex: number;
  isBlackout: boolean;
  slideTheme: SlideTheme;
  presentationAspect?: SlideAspectRatio;
  customVerseSlide: CustomVerseSlide | null;
  audioState?: ProjectionAudioState | null;
  connectedDisplays: number;
  controllerOnline: boolean;
  activeDeviceId?: string;
  waitingBackgroundUrl?: string | null;
  updatedAt: number;
  syncSeq?: number;
  topicsSignature?: string;
}

export interface ProjectorState {
  isConnected: boolean;
  pairingCode: string;
  activeSermonId: string;
  currentTopicIndex: number;
  blackout: boolean;
  theme: SlideTheme;
}
