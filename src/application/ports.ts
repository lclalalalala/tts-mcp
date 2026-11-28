import type {
  SourceType,
  SpeechInput,
  SynthesisResult,
  TtsCatalog,
  TtsModel,
  TtsSource,
  Voice,
} from "../domain/types.js";

export interface RawAudio {
  data: Uint8Array;
  mimeType?: string;
}

export interface TtsCatalogPort {
  load(): Promise<TtsCatalog>;
}

export interface SpeechPort {
  readonly type: SourceType;
  synthesize(input: SpeechInput, signal?: AbortSignal): Promise<RawAudio>;
  discoverVoices?:
    | ((source: TtsSource, model: TtsModel, signal?: AbortSignal) => Promise<Voice[]>)
    | undefined;
}

export interface AudioStorePort {
  save(result: SynthesisResult, path?: string): Promise<string>;
}

export interface TtsLimits {
  maxTextChars: number;
  maxAudioBytes: number;
  timeoutMs: number;
  defaultSave: boolean;
}
