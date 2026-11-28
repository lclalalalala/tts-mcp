import type { RawAudio, SpeechPort } from "../../application/ports.js";
import { TtsError, toTtsError } from "../../domain/errors.js";
import type {
  SpeechInput,
  TtsModel,
  TtsSource,
  Voice,
} from "../../domain/types.js";
import {
  joinUrl,
  resolveApiKey,
  type SourceEndpoint,
} from "../endpoints.js";
import { postSpeech, type FetchLike } from "./http.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toVoice(value: unknown): Voice | undefined {
  if (typeof value === "string") {
    return value.trim() === "" ? undefined : { id: value };
  }
  if (!isRecord(value)) {
    return undefined;
  }

  const rawId =
    value.id ?? value.voice_id ?? value.voiceId ?? value.name;
  if (typeof rawId !== "string" || rawId.trim() === "") {
    return undefined;
  }

  const voice: Voice = { id: rawId };
  const rawLabel = value.label ?? value.name ?? value.display_name;
  if (typeof rawLabel === "string" && rawLabel !== "") {
    voice.label = rawLabel;
  }
  if (typeof value.language === "string" && value.language !== "") {
    voice.language = value.language;
  }
  if (typeof value.gender === "string" && value.gender !== "") {
    voice.gender = value.gender;
  }
  if (
    Array.isArray(value.tags) &&
    value.tags.every((tag) => typeof tag === "string")
  ) {
    voice.tags = value.tags;
  }
  return voice;
}

function parseVoices(payload: unknown): Voice[] {
  const items = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : isRecord(payload) && Array.isArray(payload.voices)
        ? payload.voices
        : undefined;

  if (items === undefined) {
    throw new TtsError(
      "UPSTREAM_ERROR",
      "voice discovery returned an unexpected payload",
    );
  }

  return items
    .map(toVoice)
    .filter((voice): voice is Voice => voice !== undefined);
}

export class OpenAICompatibleSpeechAdapter implements SpeechPort {
  readonly type = "openai-compatible" as const;

  constructor(
    private readonly endpoints: Map<string, SourceEndpoint>,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  private endpointFor(sourceId: string): SourceEndpoint {
    const endpoint = this.endpoints.get(sourceId);
    if (endpoint === undefined) {
      throw new TtsError(
        "SOURCE_NOT_FOUND",
        `no endpoint configured for source ${sourceId}`,
        { source: sourceId },
      );
    }
    return endpoint;
  }

  async synthesize(
    input: SpeechInput,
    signal?: AbortSignal,
  ): Promise<RawAudio> {
    const endpoint = this.endpointFor(input.sourceId);
    const options = {
      url: joinUrl(endpoint.baseUrl, "/audio/speech"),
      endpoint,
      input,
      fetchImpl: this.fetchImpl,
      env: this.env,
    };
    return signal === undefined
      ? postSpeech(options)
      : postSpeech({ ...options, signal });
  }

  async discoverVoices(
    source: TtsSource,
    _model: TtsModel,
    signal?: AbortSignal,
  ): Promise<Voice[]> {
    const endpoint = this.endpoints.get(source.id);
    if (endpoint === undefined || endpoint.discoverVoices !== true) {
      return [];
    }

    const headers = new Headers();
    if (endpoint.headers !== undefined) {
      for (const [key, value] of Object.entries(endpoint.headers)) {
        headers.set(key, value);
      }
    }
    if (!headers.has("accept")) {
      headers.set("Accept", "application/json");
    }
    const apiKey = resolveApiKey(endpoint, this.env);
    if (apiKey !== undefined && !headers.has("authorization")) {
      headers.set("Authorization", `Bearer ${apiKey}`);
    }

    const init: RequestInit = { method: "GET", headers };
    if (signal !== undefined) {
      init.signal = signal;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(
        joinUrl(endpoint.baseUrl, "/audio/voices"),
        init,
      );
    } catch (error) {
      throw toTtsError(error);
    }

    if (!response.ok) {
      throw new TtsError(
        "UPSTREAM_ERROR",
        `voice discovery returned HTTP ${response.status}`,
        { status: response.status },
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new TtsError(
        "UPSTREAM_ERROR",
        "voice discovery returned invalid JSON",
      );
    }
    return parseVoices(payload);
  }
}
