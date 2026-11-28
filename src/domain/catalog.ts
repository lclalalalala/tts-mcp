import type { AudioFormat } from "./audio.js";
import { TtsError } from "./errors.js";
import type { TtsCatalog, TtsModel, TtsSource, Voice } from "./types.js";

export function findSource(
  catalog: TtsCatalog,
  id: string,
): TtsSource | undefined {
  return catalog.sources.find((source) => source.id === id);
}

export function resolveSource(
  catalog: TtsCatalog,
  requested: string | undefined,
): TtsSource {
  if (requested !== undefined) {
    const source = findSource(catalog, requested);
    if (source === undefined) {
      throw new TtsError("SOURCE_NOT_FOUND", `source ${requested} not found`, {
        source: requested,
      });
    }
    return source;
  }

  if (catalog.defaultSource !== undefined) {
    const source = findSource(catalog, catalog.defaultSource);
    if (source === undefined) {
      throw new TtsError(
        "SOURCE_NOT_FOUND",
        `default source ${catalog.defaultSource} not found`,
        { source: catalog.defaultSource },
      );
    }
    return source;
  }

  const only = catalog.sources[0];
  if (catalog.sources.length === 1 && only !== undefined) {
    return only;
  }

  throw new TtsError(
    "SOURCE_NOT_FOUND",
    "no default TTS source configured",
    { sources: catalog.sources.map((source) => source.id) },
  );
}

export function resolveModel(
  source: TtsSource,
  requested: string | undefined,
): TtsModel {
  if (requested !== undefined) {
    const model = source.models.find((candidate) => candidate.id === requested);
    if (model === undefined) {
      throw new TtsError(
        "MODEL_NOT_FOUND",
        `model ${requested} not found in source ${source.id}`,
        { source: source.id, model: requested },
      );
    }
    return model;
  }

  if (source.defaultModel !== undefined) {
    const model = source.models.find(
      (candidate) => candidate.id === source.defaultModel,
    );
    if (model === undefined) {
      throw new TtsError(
        "MODEL_NOT_FOUND",
        `default model ${source.defaultModel} not found in source ${source.id}`,
        { source: source.id, model: source.defaultModel },
      );
    }
    return model;
  }

  const only = source.models[0];
  if (source.models.length === 1 && only !== undefined) {
    return only;
  }

  throw new TtsError(
    "MODEL_NOT_FOUND",
    `no default TTS model configured for source ${source.id}`,
    { source: source.id, models: source.models.map((model) => model.id) },
  );
}

export function availableVoices(
  source: TtsSource,
  model: TtsModel,
): Voice[] {
  return model.voices.length > 0 ? model.voices : source.voices;
}

export function resolveVoice(
  source: TtsSource,
  model: TtsModel,
  requested: string | undefined,
): Voice {
  const voices = availableVoices(source, model);

  if (requested !== undefined) {
    const voice = voices.find((candidate) => candidate.id === requested);
    if (voice === undefined) {
      throw new TtsError(
        "VOICE_NOT_FOUND",
        `voice ${requested} is not available for model ${model.id}`,
        { source: source.id, model: model.id, voice: requested },
      );
    }
    return voice;
  }

  if (model.defaultVoice !== undefined) {
    const voice = voices.find((candidate) => candidate.id === model.defaultVoice);
    if (voice === undefined) {
      throw new TtsError(
        "VOICE_NOT_FOUND",
        `default voice ${model.defaultVoice} is not available for model ${model.id}`,
        { source: source.id, model: model.id, voice: model.defaultVoice },
      );
    }
    return voice;
  }

  if (source.defaultVoice !== undefined) {
    const voice = voices.find((candidate) => candidate.id === source.defaultVoice);
    if (voice === undefined) {
      throw new TtsError(
        "VOICE_NOT_FOUND",
        `default voice ${source.defaultVoice} is not available for model ${model.id}`,
        { source: source.id, model: model.id, voice: source.defaultVoice },
      );
    }
    return voice;
  }

  const only = voices[0];
  if (voices.length === 1 && only !== undefined) {
    return only;
  }

  throw new TtsError(
    "VOICE_NOT_FOUND",
    `voice is required for model ${model.id}`,
    { source: source.id, model: model.id, voices: voices.map((voice) => voice.id) },
  );
}

export function supportedFormats(
  source: TtsSource,
  model: TtsModel,
): AudioFormat[] {
  return model.formats.length > 0 ? model.formats : source.formats;
}

export function resolveFormat(
  source: TtsSource,
  model: TtsModel,
  requested: AudioFormat | undefined,
): AudioFormat {
  const formats = supportedFormats(source, model);

  if (requested !== undefined) {
    if (!formats.includes(requested)) {
      throw new TtsError(
        "FORMAT_NOT_SUPPORTED",
        `format ${requested} is not supported by model ${model.id}`,
        { source: source.id, model: model.id, format: requested, formats },
      );
    }
    return requested;
  }

  if (model.defaultFormat !== undefined) {
    if (!formats.includes(model.defaultFormat)) {
      throw new TtsError(
        "FORMAT_NOT_SUPPORTED",
        `default format ${model.defaultFormat} is not supported by model ${model.id}`,
        { source: source.id, model: model.id, format: model.defaultFormat, formats },
      );
    }
    return model.defaultFormat;
  }

  if (source.defaultFormat !== undefined) {
    if (!formats.includes(source.defaultFormat)) {
      throw new TtsError(
        "FORMAT_NOT_SUPPORTED",
        `default format ${source.defaultFormat} is not supported by model ${model.id}`,
        { source: source.id, model: model.id, format: source.defaultFormat, formats },
      );
    }
    return source.defaultFormat;
  }

  const only = formats[0];
  if (only !== undefined) {
    return only;
  }

  throw new TtsError(
    "FORMAT_NOT_SUPPORTED",
    `no audio format configured for model ${model.id}`,
    { source: source.id, model: model.id },
  );
}
