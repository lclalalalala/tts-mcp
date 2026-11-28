import {
  mimeTypeFromResponse,
  type AudioFormat,
} from "./audio.js";
import {
  resolveFormat,
  resolveModel,
  resolveSource,
  resolveVoice,
} from "./catalog.js";
import { TtsError } from "./errors.js";
import type {
  SynthesisPlan,
  SynthesisRequest,
  TtsCatalog,
} from "./types.js";

export interface TextLimits {
  maxTextChars: number;
}

export interface ValidatedAudio {
  audio: Uint8Array;
  mimeType: string;
  bytes: number;
}

export function buildSynthesisPlan(
  catalog: TtsCatalog,
  request: SynthesisRequest,
  limits: TextLimits,
): SynthesisPlan {
  const text = request.text;
  if (text.trim() === "") {
    throw new TtsError("INVALID_REQUEST", "text must not be empty");
  }
  if (text.length > limits.maxTextChars) {
    throw new TtsError(
      "TEXT_TOO_LONG",
      `text is ${text.length} characters, above the limit of ${limits.maxTextChars}`,
      { length: text.length, maxTextChars: limits.maxTextChars },
    );
  }

  if (
    request.speed !== undefined &&
    (!Number.isFinite(request.speed) || request.speed <= 0)
  ) {
    throw new TtsError("INVALID_REQUEST", "speed must be a positive number", {
      speed: request.speed,
    });
  }

  const source = resolveSource(catalog, request.source);
  const model = resolveModel(source, request.model);
  const voice = resolveVoice(source, model, request.voice);
  const format = resolveFormat(source, model, request.format);

  const plan: SynthesisPlan = { text, source, model, voice, format };
  if (request.speed !== undefined) {
    plan.speed = request.speed;
  }
  if (request.instructions !== undefined) {
    plan.instructions = request.instructions;
  }
  return plan;
}

export function normalizeAudioResponse(
  audio: Uint8Array,
  responseMime: string | undefined,
  format: AudioFormat,
  maxAudioBytes: number,
): ValidatedAudio {
  if (audio.byteLength === 0) {
    throw new TtsError("AUDIO_EMPTY", "upstream returned no audio");
  }

  if (audio.byteLength > maxAudioBytes) {
    throw new TtsError(
      "AUDIO_TOO_LARGE",
      `audio is ${audio.byteLength} bytes, above the limit of ${maxAudioBytes}`,
      { bytes: audio.byteLength, maxAudioBytes },
    );
  }

  return {
    audio,
    mimeType: mimeTypeFromResponse(responseMime, format),
    bytes: audio.byteLength,
  };
}
