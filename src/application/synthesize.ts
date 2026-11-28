import {
  normalizeAudioResponse,
  buildSynthesisPlan,
  type ValidatedAudio,
} from "../domain/synthesis.js";
import { isTtsError, TtsError, toTtsError } from "../domain/errors.js";
import type {
  SpeechInput,
  SynthesisPlan,
  SynthesisRequest,
  SynthesisResult,
} from "../domain/types.js";
import type { AudioStorePort, RawAudio, TtsCatalogPort, TtsLimits } from "./ports.js";
import type { SpeechAdapterRegistry } from "./registry.js";
import { withTimeout } from "./timeout.js";

function toSpeechInput(plan: SynthesisPlan): SpeechInput {
  const input: SpeechInput = {
    text: plan.text,
    sourceId: plan.source.id,
    modelId: plan.model.id,
    voiceId: plan.voice.id,
    format: plan.format,
  };
  if (plan.speed !== undefined) {
    input.speed = plan.speed;
  }
  if (plan.instructions !== undefined) {
    input.instructions = plan.instructions;
  }
  return input;
}

export class SynthesizeSpeech {
  constructor(
    private readonly catalog: TtsCatalogPort,
    private readonly registry: SpeechAdapterRegistry,
    private readonly store: AudioStorePort,
    private readonly limits: TtsLimits,
  ) {}

  async execute(request: SynthesisRequest): Promise<SynthesisResult> {
    const catalog = await this.catalog.load();
    const plan = buildSynthesisPlan(catalog, request, {
      maxTextChars: this.limits.maxTextChars,
    });
    const adapter = this.registry.get(plan.source.type);

    let raw: RawAudio;
    try {
      raw = await withTimeout(this.limits.timeoutMs, (signal) =>
        adapter.synthesize(toSpeechInput(plan), signal),
      );
    } catch (error) {
      throw toTtsError(error);
    }

    const validated: ValidatedAudio = normalizeAudioResponse(
      raw.data,
      raw.mimeType,
      plan.format,
      this.limits.maxAudioBytes,
    );

    const result: SynthesisResult = {
      audio: validated.audio,
      mimeType: validated.mimeType,
      format: plan.format,
      sourceId: plan.source.id,
      modelId: plan.model.id,
      voiceId: plan.voice.id,
      bytes: validated.bytes,
    };

    const shouldSave = request.save ?? this.limits.defaultSave;
    if (shouldSave) {
      try {
        result.filePath = await this.store.save(result, request.path);
      } catch (error) {
        if (isTtsError(error)) {
          throw error;
        }
        throw new TtsError("STORAGE_FAILED", "failed to save synthesized audio");
      }
    }

    return result;
  }
}
