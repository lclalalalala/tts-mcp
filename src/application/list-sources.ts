import type { AudioFormat } from "../domain/audio.js";
import type { TtsCatalogPort } from "./ports.js";
import type { SourceType } from "../domain/types.js";

export interface ModelSummary {
  id: string;
  label?: string;
  formats: AudioFormat[];
  defaultFormat?: AudioFormat;
  defaultVoice?: string;
  voiceCount: number;
}

export interface SourceSummary {
  id: string;
  type: SourceType;
  label?: string;
  isDefault: boolean;
  defaultModel?: string;
  defaultVoice?: string;
  defaultFormat?: AudioFormat;
  formats: AudioFormat[];
  voiceCount: number;
  models: ModelSummary[];
}

export interface SourceListResult {
  defaultSource?: string;
  sources: SourceSummary[];
}

export class ListSources {
  constructor(private readonly catalog: TtsCatalogPort) {}

  async execute(): Promise<SourceListResult> {
    const catalog = await this.catalog.load();

    const result: SourceListResult = {
      sources: catalog.sources.map((source) => {
        const formats =
          source.formats.length > 0
            ? [...source.formats]
            : [...new Set(source.models.flatMap((model) => model.formats))];

        const models: ModelSummary[] = source.models.map((model) => {
          const effectiveFormats =
            model.formats.length > 0 ? [...model.formats] : formats;
          const voices = model.voices.length > 0 ? model.voices : source.voices;

          const summary: ModelSummary = {
            id: model.id,
            formats: effectiveFormats,
            voiceCount: voices.length,
          };
          if (model.label !== undefined) {
            summary.label = model.label;
          }
          if (model.defaultFormat !== undefined) {
            summary.defaultFormat = model.defaultFormat;
          }
          if (model.defaultVoice !== undefined) {
            summary.defaultVoice = model.defaultVoice;
          }
          return summary;
        });

        const summary: SourceSummary = {
          id: source.id,
          type: source.type,
          isDefault: source.id === catalog.defaultSource,
          formats,
          voiceCount: source.voices.length,
          models,
        };
        if (source.label !== undefined) {
          summary.label = source.label;
        }
        if (source.defaultModel !== undefined) {
          summary.defaultModel = source.defaultModel;
        }
        if (source.defaultVoice !== undefined) {
          summary.defaultVoice = source.defaultVoice;
        }
        if (source.defaultFormat !== undefined) {
          summary.defaultFormat = source.defaultFormat;
        }
        return summary;
      }),
    };

    if (catalog.defaultSource !== undefined) {
      result.defaultSource = catalog.defaultSource;
    }
    return result;
  }
}
