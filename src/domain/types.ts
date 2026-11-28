import type { AudioFormat } from "./audio.js";

export type SourceType = "magpie" | "openai-compatible" | "volcengine";

export interface Voice {
  id: string;
  label?: string;
  language?: string;
  gender?: string;
  tags?: string[];
}

export interface TtsModel {
  id: string;
  label?: string;
  voices: Voice[];
  formats: AudioFormat[];
  defaultVoice?: string;
  defaultFormat?: AudioFormat;
}

export interface TtsSource {
  id: string;
  type: SourceType;
  label?: string;
  models: TtsModel[];
  voices: Voice[];
  formats: AudioFormat[];
  defaultModel?: string;
  defaultVoice?: string;
  defaultFormat?: AudioFormat;
}

export interface TtsCatalog {
  sources: TtsSource[];
  defaultSource?: string;
}

export interface SynthesisRequest {
  text: string;
  source?: string;
  model?: string;
  voice?: string;
  format?: AudioFormat;
  speed?: number;
  instructions?: string;
  save?: boolean;
  path?: string;
}

export interface SynthesisPlan {
  text: string;
  source: TtsSource;
  model: TtsModel;
  voice: Voice;
  format: AudioFormat;
  speed?: number;
  instructions?: string;
}

export interface SpeechInput {
  text: string;
  sourceId: string;
  modelId: string;
  voiceId: string;
  format: AudioFormat;
  speed?: number;
  instructions?: string;
}

export interface SynthesisResult {
  audio: Uint8Array;
  mimeType: string;
  format: AudioFormat;
  sourceId: string;
  modelId: string;
  voiceId: string;
  bytes: number;
  filePath?: string;
}
