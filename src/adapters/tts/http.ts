import { TtsError, toTtsError } from "../../domain/errors.js";
import type { SpeechInput } from "../../domain/types.js";
import type { RawAudio } from "../../application/ports.js";
import {
  resolveApiKey,
  type SourceEndpoint,
} from "../endpoints.js";

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface PostSpeechOptions {
  url: string;
  endpoint: SourceEndpoint;
  input: SpeechInput;
  fetchImpl: FetchLike;
  env: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

function buildHeaders(
  endpoint: SourceEndpoint,
  env: NodeJS.ProcessEnv,
): Headers {
  const headers = new Headers();
  if (endpoint.headers !== undefined) {
    for (const [key, value] of Object.entries(endpoint.headers)) {
      headers.set(key, value);
    }
  }
  if (!headers.has("content-type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("accept")) {
    headers.set("Accept", "audio/*");
  }

  const apiKey = resolveApiKey(endpoint, env);
  if (apiKey !== undefined && !headers.has("authorization")) {
    headers.set("Authorization", `Bearer ${apiKey}`);
  }
  return headers;
}

function speechBody(input: SpeechInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: input.modelId,
    input: input.text,
    voice: input.voiceId,
    response_format: input.format,
  };
  if (input.speed !== undefined) {
    body.speed = input.speed;
  }
  if (input.instructions !== undefined) {
    body.instructions = input.instructions;
  }
  return body;
}

export async function postSpeech(
  options: PostSpeechOptions,
): Promise<RawAudio> {
  const headers = buildHeaders(options.endpoint, options.env);
  const init: RequestInit = {
    method: "POST",
    headers,
    body: JSON.stringify(speechBody(options.input)),
  };
  if (options.signal !== undefined) {
    init.signal = options.signal;
  }

  let response: Response;
  try {
    response = await options.fetchImpl(options.url, init);
  } catch (error) {
    throw toTtsError(error);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new TtsError(
      "UPSTREAM_ERROR",
      `upstream returned HTTP ${response.status}`,
      { status: response.status, body: body.slice(0, 500) },
    );
  }

  let data: Uint8Array;
  try {
    data = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new TtsError("UPSTREAM_ERROR", "failed to read upstream audio");
  }

  const mimeType = response.headers.get("content-type");
  return mimeType === null || mimeType === ""
    ? { data }
    : { data, mimeType };
}
