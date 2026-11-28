import { randomUUID } from "node:crypto";

import type { RawAudio, SpeechPort } from "../../application/ports.js";
import { mimeTypeForFormat, type AudioFormat } from "../../domain/audio.js";
import { TtsError, toTtsError } from "../../domain/errors.js";
import type { SpeechInput } from "../../domain/types.js";
import {
  joinUrl,
  resolveApiKey,
  type SourceEndpoint,
} from "../endpoints.js";
import type { FetchLike } from "./http.js";

const CREATE_PATH = "/api/v3/tts/create";
const MAX_TEXT_CHARS = 3000;
const DEFAULT_VOICE_ID = "default";
const VOLCENGINE_FORMATS: Partial<Record<AudioFormat, string>> = {
  mp3: "mp3",
  wav: "wav",
  pcm: "pcm",
  opus: "ogg_opus",
};
const DEFAULT_SAMPLE_RATES: Partial<Record<AudioFormat, number>> = {
  mp3: 44100,
  wav: 40000,
  pcm: 40000,
  opus: 48000,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function speechRate(speed: number | undefined): number | undefined {
  if (speed === undefined) {
    return undefined;
  }
  return clamp(Math.round((speed - 1) * 100), -50, 100);
}

function buildBody(
  input: SpeechInput,
  endpoint: SourceEndpoint,
): Record<string, unknown> {
  const upstreamFormat = VOLCENGINE_FORMATS[input.format];
  if (upstreamFormat === undefined) {
    throw new TtsError(
      "FORMAT_NOT_SUPPORTED",
      `Volcengine does not support ${input.format}`,
      { format: input.format },
    );
  }

  const audioConfig: Record<string, unknown> = {
    format: upstreamFormat,
    sample_rate:
      input.format === "opus"
        ? 48000
        : endpoint.sampleRate ?? DEFAULT_SAMPLE_RATES[input.format],
  };
  const rate = speechRate(input.speed);
  if (rate !== undefined) {
    audioConfig.speech_rate = rate;
  }

  const body: Record<string, unknown> = {
    model: input.modelId,
    text_prompt: input.text,
    audio_config: audioConfig,
  };
  const voiceId = input.voiceId.trim();
  if (voiceId !== DEFAULT_VOICE_ID) {
    body.references = [{ speaker: voiceId }];
  }
  return body;
}

function buildHeaders(
  endpoint: SourceEndpoint,
  env: NodeJS.ProcessEnv,
): Headers {
  const headers = new Headers(endpoint.headers);
  if (!headers.has("content-type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("accept")) {
    headers.set("Accept", "application/json");
  }

  const apiKey = resolveApiKey(endpoint, env);
  if (apiKey === undefined) {
    throw new TtsError(
      "AUTH_MISSING",
      "Volcengine requires an API key",
    );
  }
  if (!headers.has("x-api-key")) {
    headers.set("X-Api-Key", apiKey);
  }
  if (endpoint.resourceId !== undefined && !headers.has("x-api-resource-id")) {
    headers.set("X-Api-Resource-Id", endpoint.resourceId);
  }
  headers.set("X-Api-Request-Id", randomUUID());
  return headers;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new TtsError(
      "UPSTREAM_ERROR",
      "Volcengine returned invalid JSON",
      { body: text.slice(0, 500) },
    );
  }
}

function decodeAudio(payload: Record<string, unknown>): Uint8Array {
  const audio = payload.audio;
  if (typeof audio !== "string" || audio.trim() === "") {
    throw new TtsError(
      "UPSTREAM_ERROR",
      "Volcengine response did not include audio",
      {
        code: payload.code ?? null,
        message: payload.message ?? null,
      },
    );
  }

  const data = new Uint8Array(Buffer.from(audio, "base64"));
  if (data.length === 0) {
    throw new TtsError(
      "UPSTREAM_ERROR",
      "Volcengine returned empty audio",
    );
  }
  return data;
}

function mimeTypeForVolcengine(
  data: Uint8Array,
  format: AudioFormat,
): string {
  if (format === "opus" && data.length >= 4) {
    const header = Buffer.from(data.subarray(0, 64)).toString("ascii");
    if (data[0] === 0x4f && data[1] === 0x67 && data[2] === 0x67 &&
        data[3] === 0x53 && header.includes("vorbis")) {
      return "audio/ogg";
    }
  }
  return mimeTypeForFormat(format);
}

export class VolcengineSpeechAdapter implements SpeechPort {
  readonly type = "volcengine" as const;

  constructor(
    private readonly endpoints: Map<string, SourceEndpoint>,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  async synthesize(
    input: SpeechInput,
    signal?: AbortSignal,
  ): Promise<RawAudio> {
    const endpoint = this.endpoints.get(input.sourceId);
    if (endpoint === undefined) {
      throw new TtsError(
        "SOURCE_NOT_FOUND",
        `no Volcengine endpoint configured for source ${input.sourceId}`,
        { source: input.sourceId },
      );
    }
    if ([...input.text].length > MAX_TEXT_CHARS) {
      throw new TtsError(
        "TEXT_TOO_LONG",
        `Volcengine text exceeds ${MAX_TEXT_CHARS} characters`,
        { length: [...input.text].length, limit: MAX_TEXT_CHARS },
      );
    }

    const init: RequestInit = {
      method: "POST",
      headers: buildHeaders(endpoint, this.env),
      body: JSON.stringify(buildBody(input, endpoint)),
    };
    if (signal !== undefined) {
      init.signal = signal;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(
        joinUrl(endpoint.baseUrl, CREATE_PATH),
        init,
      );
    } catch (error) {
      throw toTtsError(error);
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
      throw new TtsError(
        "UPSTREAM_ERROR",
        `Volcengine returned HTTP ${response.status}`,
        { status: response.status, body: text.slice(0, 500) },
      );
    }

    const payload = parseJson(text);
    if (!isRecord(payload)) {
      throw new TtsError(
        "UPSTREAM_ERROR",
        "Volcengine returned an unexpected payload",
        { body: text.slice(0, 500) },
      );
    }

    const code = payload.code;
    if (typeof code === "number" && code !== 0) {
      throw new TtsError(
        "UPSTREAM_ERROR",
        `Volcengine error ${code}: ${String(payload.message ?? "unknown error")}`,
        { code, message: payload.message ?? null },
      );
    }

    const data = decodeAudio(payload);
    return {
      data,
      mimeType: mimeTypeForVolcengine(data, input.format),
    };
  }
}
