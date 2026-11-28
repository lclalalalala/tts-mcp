import type { AudioFormat } from "../domain/audio.js";
import {
  availableVoices,
  resolveModel,
  resolveSource,
  supportedFormats,
} from "../domain/catalog.js";
import { isTtsError, toTtsError } from "../domain/errors.js";
import type { SourceType, Voice } from "../domain/types.js";
import type { TtsCatalogPort, SpeechPort } from "./ports.js";
import type { SpeechAdapterRegistry } from "./registry.js";
import { withTimeout } from "./timeout.js";

export interface VoiceListInput {
  source?: string;
  model?: string;
}

export interface VoiceListResult {
  source: {
    id: string;
    type: SourceType;
    label?: string;
  };
  model: {
    id: string;
    label?: string;
  };
  voices: Voice[];
  defaultVoice?: string;
  formats: AudioFormat[];
  defaultFormat?: AudioFormat;
  warnings: string[];
}

export class ListVoices {
  constructor(
    private readonly catalog: TtsCatalogPort,
    private readonly registry: SpeechAdapterRegistry,
    private readonly timeoutMs = 60_000,
  ) {}

  async execute(input: VoiceListInput): Promise<VoiceListResult> {
    const catalog = await this.catalog.load();
    const source = resolveSource(catalog, input.source);
    const model = resolveModel(source, input.model);

    const staticVoices = availableVoices(source, model);
    const voices = [...staticVoices];
    const warnings: string[] = [];

    const adapter: SpeechPort | undefined = this.registry.find(source.type);
    const discover = adapter?.discoverVoices;
    if (adapter !== undefined && discover !== undefined) {
      try {
        const remote = await withTimeout(this.timeoutMs, (signal) =>
          discover.call(adapter, source, model, signal),
        );
        const seen = new Set(voices.map((voice) => voice.id));
        for (const voice of remote) {
          if (!seen.has(voice.id)) {
            seen.add(voice.id);
            voices.push(voice);
          }
        }
      } catch (error) {
        const code = isTtsError(error) ? error.code : toTtsError(error).code;
        warnings.push(`remote voice discovery failed (${code})`);
      }
    }

    const sourceView: VoiceListResult["source"] = {
      id: source.id,
      type: source.type,
    };
    if (source.label !== undefined) {
      sourceView.label = source.label;
    }

    const modelView: VoiceListResult["model"] = { id: model.id };
    if (model.label !== undefined) {
      modelView.label = model.label;
    }

    const result: VoiceListResult = {
      source: sourceView,
      model: modelView,
      voices,
      formats: supportedFormats(source, model),
      warnings,
    };

    const defaultVoice = model.defaultVoice ?? source.defaultVoice;
    if (defaultVoice !== undefined) {
      result.defaultVoice = defaultVoice;
    }
    const defaultFormat = model.defaultFormat ?? source.defaultFormat;
    if (defaultFormat !== undefined) {
      result.defaultFormat = defaultFormat;
    }
    return result;
  }
}
