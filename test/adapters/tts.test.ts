import assert from "node:assert/strict";
import test from "node:test";

import type { SourceEndpoint } from "../../src/adapters/endpoints.js";
import { MagpieSpeechAdapter } from "../../src/adapters/tts/magpie.js";
import { OpenAICompatibleSpeechAdapter } from "../../src/adapters/tts/openai-compatible.js";
import { TtsError } from "../../src/domain/errors.js";
import type { SpeechInput, TtsModel, TtsSource } from "../../src/domain/types.js";

type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

interface Call {
  url: string;
  init: RequestInit;
}

function recordingFetch(
  handler: (url: string, init: RequestInit) => Promise<Response>,
): { fetchImpl: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init });
    return handler(url, init);
  };
  return { fetchImpl, calls };
}

function bodyOf(init: RequestInit): Record<string, unknown> {
  return JSON.parse(String(init.body)) as Record<string, unknown>;
}

function headersOf(init: RequestInit): Headers {
  return new Headers(init.headers);
}

const input: SpeechInput = {
  text: "hello",
  sourceId: "magpie",
  modelId: "m",
  voiceId: "alloy",
  format: "mp3",
  speed: 1.2,
};

const source: TtsSource = {
  id: "doubao",
  type: "openai-compatible",
  models: [{ id: "m", voices: [{ id: "alloy" }], formats: ["mp3"] }],
  voices: [],
  formats: ["mp3"],
};

const model: TtsModel = {
  id: "m",
  voices: [{ id: "alloy" }],
  formats: ["mp3"],
};

test("Magpie adapter posts an OpenAI speech request", async () => {
  const { fetchImpl, calls } = recordingFetch(async () => {
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "audio/mpeg" },
    });
  });
  const endpoint: SourceEndpoint = {
    baseUrl: "http://127.0.0.1:3425/",
    apiKey: "gateway-key",
  };
  const adapter = new MagpieSpeechAdapter(
    new Map([["magpie", endpoint]]),
    fetchImpl,
    {},
  );

  const raw = await adapter.synthesize(input);

  assert.equal(calls[0]?.url, "http://127.0.0.1:3425/v1/audio/speech");
  assert.equal(calls[0]?.init.method, "POST");
  assert.equal(headersOf(calls[0]?.init ?? {}).get("authorization"), "Bearer gateway-key");
  assert.equal(headersOf(calls[0]?.init ?? {}).get("accept"), "audio/*");
  assert.deepEqual(bodyOf(calls[0]?.init ?? {}), {
    model: "m",
    input: "hello",
    voice: "alloy",
    response_format: "mp3",
    speed: 1.2,
  });
  assert.equal(raw.mimeType, "audio/mpeg");
  assert.deepEqual([...raw.data], [1, 2, 3]);
});

test("Magpie adapter resolves an environment API key", async () => {
  const { fetchImpl, calls } = recordingFetch(async () =>
    new Response(new Uint8Array([1]), { status: 200 }),
  );
  const adapter = new MagpieSpeechAdapter(
    new Map([
      ["magpie", { baseUrl: "http://127.0.0.1:3425", apiKeyEnv: "GATEWAY_KEY" }],
    ]),
    fetchImpl,
    { GATEWAY_KEY: "{{SECRET_8k5iajgh}}" },
  );

  await adapter.synthesize(input);

  assert.equal(headersOf(calls[0]?.init ?? {}).get("authorization"), "Bearer {{SECRET_8k5iajgh}}");
});

test("Magpie adapter reports a missing API key", async () => {
  const adapter = new MagpieSpeechAdapter(
    new Map([
      ["magpie", { baseUrl: "http://127.0.0.1:3425", apiKeyEnv: "MISSING_KEY" }],
    ]),
    async () => new Response(new Uint8Array([1])),
    {},
  );

  await assert.rejects(adapter.synthesize(input), (error: unknown) => {
    return error instanceof TtsError && error.code === "AUTH_MISSING";
  });
});

test("Magpie adapter converts non-2xx responses", async () => {
  const { fetchImpl } = recordingFetch(async () =>
    new Response("bad gateway", { status: 502 }),
  );
  const adapter = new MagpieSpeechAdapter(
    new Map([["magpie", { baseUrl: "http://127.0.0.1:3425" }]]),
    fetchImpl,
    {},
  );

  await assert.rejects(adapter.synthesize(input), (error: unknown) => {
    return (
      error instanceof TtsError &&
      error.code === "UPSTREAM_ERROR" &&
      error.details?.status === 502
    );
  });
});

test("Magpie adapter maps aborts to TIMEOUT", async () => {
  const { fetchImpl } = recordingFetch(async () => {
    throw new DOMException("aborted", "AbortError");
  });
  const adapter = new MagpieSpeechAdapter(
    new Map([["magpie", { baseUrl: "http://127.0.0.1:3425" }]]),
    fetchImpl,
    {},
  );

  await assert.rejects(adapter.synthesize(input), (error: unknown) => {
    return error instanceof TtsError && error.code === "TIMEOUT";
  });
});

test("OpenAI-compatible adapter uses its own base URL and headers", async () => {
  const { fetchImpl, calls } = recordingFetch(async () =>
    new Response(new Uint8Array([4, 5]), {
      status: 200,
      headers: { "Content-Type": "audio/wav" },
    }),
  );
  const endpoint: SourceEndpoint = {
    baseUrl: "https://tts.example/v1/",
    apiKeyEnv: "DOUBAO_KEY",
    headers: { "X-Client": "magpie-tts" },
  };
  const adapter = new OpenAICompatibleSpeechAdapter(
    new Map([["doubao", endpoint]]),
    fetchImpl,
    { DOUBAO_KEY: "doubao-secret" },
  );

  const raw = await adapter.synthesize({
    ...input,
    sourceId: "doubao",
    format: "wav",
  });

  assert.equal(calls[0]?.url, "https://tts.example/v1/audio/speech");
  const headers = headersOf(calls[0]?.init ?? {});
  assert.equal(headers.get("authorization"), "Bearer doubao-secret");
  assert.equal(headers.get("x-client"), "magpie-tts");
  assert.equal(bodyOf(calls[0]?.init ?? {}).response_format, "wav");
  assert.equal(raw.mimeType, "audio/wav");
});

test("OpenAI-compatible adapter discovers remote voices when enabled", async () => {
  const { fetchImpl, calls } = recordingFetch(async () =>
    new Response(
      JSON.stringify({
        data: [
          { id: "alloy", name: "Alloy" },
          { voice_id: "voice-2", label: "Voice 2", language: "zh" },
          "voice-3",
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
  const adapter = new OpenAICompatibleSpeechAdapter(
    new Map([
      [
        "doubao",
        {
          baseUrl: "https://tts.example/v1",
          apiKeyEnv: "DOUBAO_KEY",
          discoverVoices: true,
        },
      ],
    ]),
    fetchImpl,
    { DOUBAO_KEY: "doubao-secret" },
  );

  const voices = await adapter.discoverVoices?.(source, model);

  assert.equal(calls[0]?.url, "https://tts.example/v1/audio/voices");
  assert.equal(calls[0]?.init.method, "GET");
  assert.deepEqual(voices, [
    { id: "alloy", label: "Alloy" },
    { id: "voice-2", label: "Voice 2", language: "zh" },
    { id: "voice-3" },
  ]);
});

test("OpenAI-compatible adapter skips discovery when disabled", async () => {
  const { fetchImpl, calls } = recordingFetch(async () =>
    new Response("[]", { status: 200 }),
  );
  const adapter = new OpenAICompatibleSpeechAdapter(
    new Map([["doubao", { baseUrl: "https://tts.example/v1" }]]),
    fetchImpl,
    {},
  );

  const voices = await adapter.discoverVoices?.(source, model);

  assert.deepEqual(voices, []);
  assert.equal(calls.length, 0);
});
