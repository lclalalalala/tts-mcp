import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../../src/adapters/config/load-config.js";
import { TtsError } from "../../src/domain/errors.js";

const rawConfig = {
  magpie: {
    baseUrl: "http://127.0.0.1:3425",
    apiKeyEnv: "MAGPIE_KEY",
  },
  outputDir: "~/tts-output",
  limits: {
    maxTextChars: 100,
    maxAudioBytes: 2000,
    timeoutMs: 3000,
    defaultSave: false,
  },
  defaultSource: "magpie",
  sources: [
    {
      id: "magpie",
      type: "magpie",
      label: "Magpie",
      defaultModel: "openai/tts",
      models: [
        {
          id: "openai/tts",
          label: "OpenAI TTS",
          voices: ["alloy", { id: "coral", label: "Coral" }],
          formats: ["mp3", "wav"],
          defaultVoice: "alloy",
          defaultFormat: "mp3",
        },
      ],
    },
    {
      id: "doubao",
      type: "openai-compatible",
      label: "Doubao",
      baseUrl: "https://tts.example/v1",
      apiKeyEnv: "DOUBAO_KEY",
      voiceDiscovery: true,
      headers: { "X-Client": "magpie-tts" },
      defaultModel: "doubao-tts",
      models: [
        {
          id: "doubao-tts",
          voices: ["zh_female_1"],
          formats: ["wav"],
          defaultVoice: "zh_female_1",
          defaultFormat: "wav",
        },
      ],
    },
  ],
};

const env = {
  HOME: "/home/tester",
  MAGPIE_TTS_CONFIG: "/env/config.json",
  MAGPIE_KEY: "magpie-secret",
  DOUBAO_KEY: "doubao-secret",
};

async function load(raw: unknown = rawConfig, options = {}) {
  return loadConfig({
    configPath: "/workspace/config.json",
    env,
    homeDir: "/home/tester",
    readFile: async () => JSON.stringify(raw),
    ...options,
  });
}

test("builds a catalog, limits and source endpoints from config", async () => {
  const loaded = await load();

  assert.equal(loaded.catalog.defaultSource, "magpie");
  assert.deepEqual(
    loaded.catalog.sources.map((source) => source.id),
    ["magpie", "doubao"],
  );

  const magpie = loaded.catalog.sources[0];
  assert.equal(magpie?.models[0]?.voices[0]?.id, "alloy");
  assert.equal(magpie?.models[0]?.voices[1]?.label, "Coral");

  assert.equal(loaded.outputDir, "/home/tester/tts-output");
  assert.deepEqual(loaded.limits, {
    maxTextChars: 100,
    maxAudioBytes: 2000,
    timeoutMs: 3000,
    defaultSave: false,
  });

  const magpieEndpoint = loaded.endpoints.get("magpie");
  assert.equal(magpieEndpoint?.baseUrl, "http://127.0.0.1:3425");
  assert.equal(magpieEndpoint?.apiKeyEnv, "MAGPIE_KEY");

  const doubaoEndpoint = loaded.endpoints.get("doubao");
  assert.equal(doubaoEndpoint?.baseUrl, "https://tts.example/v1");
  assert.equal(doubaoEndpoint?.apiKeyEnv, "DOUBAO_KEY");
  assert.equal(doubaoEndpoint?.discoverVoices, true);
  assert.deepEqual(doubaoEndpoint?.headers, { "X-Client": "magpie-tts" });
});

test("applies defaults for a minimal Magpie config", async () => {
  const loaded = await load({
    sources: [
      {
        id: "magpie",
        type: "magpie",
        models: [
          {
            id: "tts-model",
            voices: ["alloy"],
            formats: ["mp3"],
            defaultVoice: "alloy",
          },
        ],
        defaultModel: "tts-model",
      },
    ],
  });

  assert.equal(loaded.catalog.defaultSource, "magpie");
  assert.equal(loaded.outputDir, "/home/tester/.cache/magpie-tts/audio");
  assert.deepEqual(loaded.limits, {
    maxTextChars: 16000,
    maxAudioBytes: 33554432,
    timeoutMs: 60000,
    defaultSave: true,
  });
  assert.equal(
    loaded.endpoints.get("magpie")?.baseUrl,
    "http://127.0.0.1:3425",
  );
});

test("uses explicit, env and default config lookup in order", async () => {
  const loads: string[] = [];
  const readFile = async (filePath: string) => {
    loads.push(filePath);
    return JSON.stringify(rawConfig);
  };

  await loadConfig({
    configPath: "~/explicit.json",
    env,
    homeDir: "/home/tester",
    readFile,
  });
  assert.equal(loads[0], "/home/tester/explicit.json");

  await loadConfig({ env, homeDir: "/home/tester", readFile });
  assert.equal(loads[1], "/env/config.json");

  await loadConfig({
    env: { HOME: "/home/tester" },
    homeDir: "/home/tester",
    readFile,
  });
  assert.equal(
    loads[2],
    "/home/tester/.config/magpie-tts/config.json",
  );
});

test("expands environment variables in paths and headers", async () => {
  const loaded = await load(
    {
      outputDir: "${TTS_ROOT}/audio",
      sources: [
        {
          id: "proxy",
          type: "openai-compatible",
          baseUrl: "${TTS_BASE}/v1",
          headers: { "X-Token": "${PROXY_TOKEN}" },
          models: [
            {
              id: "m",
              voices: ["v"],
              formats: ["mp3"],
              defaultVoice: "v",
            },
          ],
          defaultModel: "m",
        },
      ],
    },
    {
      env: {
        TTS_ROOT: "/var/tts",
        TTS_BASE: "https://proxy.example",
        PROXY_TOKEN: "token-123",
      },
    },
  );

  assert.equal(loaded.outputDir, "/var/tts/audio");
  assert.equal(
    loaded.endpoints.get("proxy")?.baseUrl,
    "https://proxy.example/v1",
  );
  assert.deepEqual(loaded.endpoints.get("proxy")?.headers, {
    "X-Token": "token-123",
  });
});

test("reports a missing config file", async () => {
  const readFile = async () => {
    const error = new Error("no such file") as NodeJS.ErrnoException;
    error.code = "ENOENT";
    throw error;
  };

  await assert.rejects(
    loadConfig({ env: {}, homeDir: "/home/tester", readFile }),
    (error: unknown) =>
      error instanceof TtsError && error.code === "CONFIG_NOT_FOUND",
  );
});

test("rejects malformed JSON", async () => {
  await assert.rejects(
    loadConfig({
      env,
      homeDir: "/home/tester",
      readFile: async () => "{not json",
    }),
    (error: unknown) =>
      error instanceof TtsError && error.code === "CONFIG_INVALID",
  );
});

test("rejects invalid source and default references", async () => {
  const cases: Array<[unknown, string]> = [
    [{ sources: [] }, "sources"],
    [
      {
        defaultSource: "missing",
        sources: [
          {
            id: "a",
            type: "magpie",
            models: [{ id: "m", voices: ["v"], formats: ["mp3"] }],
          },
        ],
      },
      "defaultSource",
    ],
    [
      {
        sources: [
          {
            id: "a",
            type: "magpie",
            defaultModel: "missing",
            models: [{ id: "m", voices: ["v"], formats: ["mp3"] }],
          },
        ],
      },
      "defaultModel",
    ],
    [
      {
        sources: [
          {
            id: "a",
            type: "openai-compatible",
            models: [{ id: "m", voices: ["v"], formats: ["mp3"] }],
          },
        ],
      },
      "baseUrl",
    ],
    [
      {
        sources: [
          {
            id: "a",
            type: "magpie",
            models: [{ id: "m", voices: ["v"], formats: ["ogg"] }],
          },
        ],
      },
      "formats.0",
    ],
  ];

  for (const [raw, expectedPath] of cases) {
    await assert.rejects(
      load(raw),
      (error: unknown) => {
        if (!(error instanceof TtsError) || error.code !== "CONFIG_INVALID") {
          return false;
        }
        return JSON.stringify(error.details).includes(expectedPath);
      },
    );
  }
});

test("rejects unset environment variables used in config values", async () => {
  await assert.rejects(
    load(
      {
        outputDir: "${MISSING_ROOT}/audio",
        sources: [
          {
            id: "a",
            type: "magpie",
            models: [{ id: "m", voices: ["v"], formats: ["mp3"] }],
          },
        ],
      },
      { env: {} },
    ),
    (error: unknown) =>
      error instanceof TtsError &&
      error.code === "CONFIG_INVALID" &&
      JSON.stringify(error.details).includes("MISSING_ROOT"),
  );
});

test("builds a Volcengine source endpoint with defaults", async () => {
  const loaded = await load({
    sources: [
      {
        id: "volcengine",
        type: "volcengine",
        apiKeyEnv: "VOLCENGINE_TTS_API_KEY",
        resourceId: "volc.service_type.10074",
        sampleRate: 24000,
        defaultModel: "seed-audio-1.0",
        models: [
          {
            id: "seed-audio-1.0",
            voices: ["default", "zh_female_wanqudashu_moon_bigtts"],
            formats: ["mp3", "wav", "pcm", "opus"],
            defaultVoice: "default",
            defaultFormat: "mp3",
          },
        ],
      },
    ],
  });

  const endpoint = loaded.endpoints.get("volcengine");
  assert.equal(
    endpoint?.baseUrl,
    "https://openspeech.bytedance.com",
  );
  assert.equal(endpoint?.apiKeyEnv, "VOLCENGINE_TTS_API_KEY");
  assert.equal(endpoint?.resourceId, "volc.service_type.10074");
  assert.equal(endpoint?.sampleRate, 24000);
});

test("validates Volcengine credentials and formats", async () => {
  const baseSource = {
    id: "volcengine",
    type: "volcengine",
    models: [
      {
        id: "seed-audio-1.0",
        voices: ["default"],
        formats: ["mp3"],
        defaultVoice: "default",
      },
    ],
    defaultModel: "seed-audio-1.0",
  };

  await assert.rejects(
    load({ sources: [baseSource] }),
    (error: unknown) =>
      error instanceof TtsError &&
      error.code === "CONFIG_INVALID" &&
      JSON.stringify(error.details).includes("apiKey"),
  );

  await assert.rejects(
    load({
      sources: [
        {
          ...baseSource,
          apiKeyEnv: "VOLCENGINE_TTS_API_KEY",
          models: [
            {
              id: "seed-audio-1.0",
              voices: ["default"],
              formats: ["flac"],
              defaultVoice: "default",
            },
          ],
        },
      ],
    }),
    (error: unknown) =>
      error instanceof TtsError &&
      error.code === "CONFIG_INVALID" &&
      JSON.stringify(error.details).includes("formats.0"),
  );
});
