export type BaseGeminiVoice = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export type LanguageCode = 'hi-IN' | 'pa-IN' | 'en-IN' | 'en-US' | 'en-GB' | 'auto';

export type EmotionCategory =
  | 'all'
  | 'everyday'
  | 'warm_family'
  | 'creator_ads'
  | 'story_drama'
  | 'fun_mood';

export type EmotionId =
  | 'neutral'
  | 'happy_joyful'
  | 'cheerful_friendly'
  | 'empathetic_comforting'
  | 'teacher_explainer'
  | 'warm_storyteller'
  | 'romantic_affectionate'
  | 'devotional_bhakti'
  | 'proud_celebrating'
  | 'nostalgic_bittersweet'
  | 'calm_documentary'
  | 'excited_hype'
  | 'sales_offer_promo'
  | 'motivational_bold'
  | 'urgent_breaking'
  | 'authoritative_news'
  | 'dramatic_cinema'
  | 'poetic_shayari'
  | 'suspense_thriller'
  | 'scared_shocked'
  | 'whisper_intimate'
  | 'sad_reflective'
  | 'crying_heartbroken'
  | 'angry_intense'
  | 'funny_playful'
  | 'sarcastic_teasing';

export type EmotionIntensity = 'subtle' | 'balanced' | 'expressive' | 'theatrical';

export type TtsPace = 'slow' | 'measured' | 'natural' | 'brisk' | 'energetic';

export type TtsModelId = 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts';

export type MasteringPreset = 'raw' | 'broadcast' | 'podcast' | 'cinema';

export type ExportFormat = 'wav-48-24' | 'wav-44-16' | 'wav-24-16' | 'mp3-320' | 'mp3-192';

export type StudioView = 'studio' | 'clone' | 'library' | 'history';

export interface AcousticFeatures {
  durationSec: number;
  trimmedDurationSec: number;
  medianPitchHz: number | null;
  pitchVariation: 'Steady' | 'Balanced' | 'Expressive' | 'Unknown';
  brightnessLabel: 'Warm / Deep' | 'Balanced' | 'Bright / Crisp';
  activeSpeechRatio: number;
  dynamicRangeDb: number;
  eqMatch?: {
    lowDb: number;
    midDb: number;
    highDb: number;
  };
}

export interface VoiceProfile {
  id: string;
  name: string;
  subtitle: string;
  languageLabel: string;
  primaryLanguages: Array<'Hindi' | 'Punjabi' | 'English' | 'Hinglish'>;
  gender: 'Male' | 'Female' | 'Neutral';
  age: number;
  ageGroup: 'Child' | 'Teen' | 'Young Adult' | 'Adult' | 'Mature' | 'Senior' | 'Elder';
  isPopular?: boolean;
  baseVoice: BaseGeminiVoice;
  stylePrompt: string;
  description: string;
  bestFor: string;
  accent: string;
  register: string;
  timbre: string;
  cadence: string;
  defaultSampleTextHi: string;
  defaultSampleTextPa?: string;
  defaultSampleTextEn: string;
  avatarUrl?: string;
  initials: string;
  isCloned?: boolean;
  createdAt?: number;
  sampleTranscript?: string;
  sampleDurationSec?: number;
  sampleMimeType?: string;
  waveformPeaks?: number[];
  hasReferenceSample?: boolean;
  acousticTarget?: AcousticFeatures;
}

export interface EmotionPreset {
  id: EmotionId;
  label: string;
  hindiCue: string;
  shortDesc: string;
  category: Exclude<EmotionCategory, 'all'>;
  directionPrompt: string;
}

export interface DialogueTurn {
  id: string;
  speakerName: string;
  voiceId: string;
  emotion: EmotionId;
  text: string;
}

export interface GeneratedTake {
  id: string;
  title: string;
  mode: 'single' | 'dialogue';
  text: string;
  language: LanguageCode;
  voiceId: string;
  voiceName: string;
  emotion: EmotionId;
  emotionLabel: string;
  intensity: EmotionIntensity;
  pace: TtsPace;
  styleNotes: string;
  model: TtsModelId;
  durationSec: number;
  sampleRate: number;
  sizeBytes: number;
  createdAt: number;
  dialogueTurns?: DialogueTurn[];
  hasAudioBlob: boolean;
}

export interface VoiceAnalysisResult {
  transcript: string;
  suggestedName: string;
  gender: 'Male' | 'Female' | 'Neutral';
  estimatedAge?: number;
  ageGroup?: VoiceProfile['ageGroup'];
  register: string;
  accent: string;
  timbre: string;
  cadence: string;
  recommendedBaseVoice: BaseGeminiVoice;
  primaryLanguages: Array<'Hindi' | 'Punjabi' | 'English' | 'Hinglish'>;
  stylePrompt: string;
  description: string;
  bestFor: string;
  acousticFeatures?: AcousticFeatures;
}

export type CloneJobStatus = 'preparing' | 'analyzing' | 'ready' | 'saved' | 'error';

export interface CloneJob {
  id: string;
  sampleName: string;
  sampleBlob: Blob;
  sampleDurationSec: number;
  samplePeaks: number[];
  status: CloneJobStatus;
  stageLabel: string;
  startedAt: number;
  finishedAt?: number;
  autoSaveName?: string;
  autoSaveEnabled: boolean;
  consentGiven: boolean;
  analysis?: VoiceAnalysisResult;
  savedVoiceId?: string;
  errorMsg?: string;
}
