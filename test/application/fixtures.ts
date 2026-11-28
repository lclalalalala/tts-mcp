import type {
  AudioStorePort,
  RawAudio,
  SpeechPort,
  TtsCatalogPort,
  TtsLimits,
} from "../../src/application/ports.js";
import type {
  SpeechInput,
  SynthesisResult,
  TtsCatalog,
  TtsSource,
  SourceType,
  Voice,
} from "../../src/domain/types.js";

export const catalog: TtsCatalog = {
  defaultSource: "magpie",
  sources: [
    {
      id: "magpie",
      type: "magpie",
      label: "Magpie TTS",
      models: [
        {
          id: "openai/gpt-4o-mini-tts",
          label: "OpenAI TTS",
          voices: [
            { id: "alloy", label: "Alloy" },
            { id: "coral", label: "Coral" },
          ],
          formats: ["mp3", "wav"],
          defaultVoice: "alloy",
          defaultFormat: "mp3",
        },
      ],
      voices: [{ id: "source-voice", label: "Source voice" }],
      formats: ["mp3", "wav", "opus"],
      defaultModel: "openai/gpt-4o-mini-tts",
      defaultVoice: "alloy",
      defaultFormat: "mp3",
    },
    {
      id: "doubao",
      type: "openai-compatible",
      label: "Doubao TTS",
      models: [
        {
          id: "doubao-tts",
          label: "Doubao",
          voices: [{ id: "zh_female_1", label: "Female 1" }],
          formats: ["wav"],
          defaultVoice: "zh_female_1",
          defaultFormat: "wav",
        },
      ],
      voices: [],
      formats: ["wav"],
      defaultModel: "doubao-tts",
      defaultVoice: "zh_female_1",
      defaultFormat: "wav",
    },
  ],
};

export const limits: TtsLimits = {
  maxTextChars: 1000,
  maxAudioBytes: 1_000_000,
  timeoutMs: 1000,
  defaultSave: true,
};

export function audio(
  data: Uint8Array = new Uint8Array([1, 2, 3]),
  mimeType?: string,
): RawAudio {
  return mimeType === undefined ? { data } : { data, mimeType };
}

export class MemoryCatalog implements TtsCatalogPort {
  constructor(private readonly value: TtsCatalog = catalog) {}

  async load(): Promise<TtsCatalog> {
    return this.value;
  }
}

export class FakeSpeech implements SpeechPort {
  readonly calls: SpeechInput[] = [];

  constructor(
    readonly type: SourceType,
    private readonly handler: (
      input: SpeechInput,
      signal?: AbortSignal,
    ) => Promise<RawAudio> = async () => audio(),
    readonly discoverVoices?: (
      source: TtsSource,
      model: TtsSource["models"][number],
      signal?: AbortSignal,
    ) => Promise<Voice[]>,
  ) {}

  async synthesize(
    input: SpeechInput,
    signal?: AbortSignal,
  ): Promise<RawAudio> {
    this.calls.push(input);
    return this.handler(input, signal);
  }
}

export interface SavedAudio {
  result: SynthesisResult;
  path?: string;
}

export class RecordingStore implements AudioStorePort {
  readonly saved: SavedAudio[] = [];
  failWith: Error | undefined;
  returnedPath = "/tmp/magpie-tts/default.mp3";

  async save(result: SynthesisResult, path?: string): Promise<string> {
    if (this.failWith !== undefined) {
      throw this.failWith;
    }
    this.saved.push(path === undefined ? { result } : { result, path });
    return path ?? this.returnedPath;
  }
}
