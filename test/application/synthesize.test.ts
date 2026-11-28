import assert from "node:assert/strict";
import test from "node:test";

import { SpeechAdapterRegistry } from "../../src/application/registry.js";
import { SynthesizeSpeech } from "../../src/application/synthesize.js";
import { TtsError } from "../../src/domain/errors.js";
import {
  FakeSpeech,
  MemoryCatalog,
  RecordingStore,
  audio,
  limits,
} from "./fixtures.js";

function useCase(
  speech: FakeSpeech,
  store = new RecordingStore(),
  options = limits,
) {
  return {
    store,
    run: new SynthesizeSpeech(
      new MemoryCatalog(),
      new SpeechAdapterRegistry([speech]),
      store,
      options,
    ),
  };
}

test("synthesizes with defaults and saves by default", async () => {
  const speech = new FakeSpeech("magpie", async () =>
    audio(new Uint8Array([9, 9]), "audio/mpeg"),
  );
  const { run, store } = useCase(speech);

  const result = await run.execute({ text: "hello" });

  assert.equal(result.sourceId, "magpie");
  assert.equal(result.modelId, "openai/gpt-4o-mini-tts");
  assert.equal(result.voiceId, "alloy");
  assert.equal(result.format, "mp3");
  assert.equal(result.mimeType, "audio/mpeg");
  assert.equal(result.bytes, 2);
  assert.equal(result.filePath, store.returnedPath);
  assert.deepEqual(store.saved[0]?.path, undefined);
  assert.deepEqual(speech.calls, [
    {
      text: "hello",
      sourceId: "magpie",
      modelId: "openai/gpt-4o-mini-tts",
      voiceId: "alloy",
      format: "mp3",
    },
  ]);
});

test("passes explicit selections and speech controls to the adapter", async () => {
  const speech = new FakeSpeech("openai-compatible", async () =>
    audio(new Uint8Array([7]), "audio/wav"),
  );
  const { run, store } = useCase(speech);

  const result = await run.execute({
    text: "ni hao",
    source: "doubao",
    model: "doubao-tts",
    voice: "zh_female_1",
    format: "wav",
    speed: 1.25,
    instructions: "calm",
  });

  assert.equal(result.format, "wav");
  assert.equal(result.mimeType, "audio/wav");
  assert.deepEqual(speech.calls[0], {
    text: "ni hao",
    sourceId: "doubao",
    modelId: "doubao-tts",
    voiceId: "zh_female_1",
    format: "wav",
    speed: 1.25,
    instructions: "calm",
  });
  assert.equal(store.saved.length, 1);
});

test("skips storage when save is false", async () => {
  const { run, store } = useCase(new FakeSpeech("magpie"));

  const result = await run.execute({ text: "hello", save: false });

  assert.equal(result.filePath, undefined);
  assert.equal(store.saved.length, 0);
});

test("forwards a custom output path to the store", async () => {
  const store = new RecordingStore();
  store.returnedPath = "/tmp/custom/voice.wav";
  const { run } = useCase(new FakeSpeech("magpie"), store);

  const result = await run.execute({
    text: "hello",
    path: "/tmp/custom/voice.wav",
  });

  assert.equal(store.saved[0]?.path, "/tmp/custom/voice.wav");
  assert.equal(result.filePath, "/tmp/custom/voice.wav");
});

test("rejects empty upstream audio", async () => {
  const { run } = useCase(
    new FakeSpeech("magpie", async () => audio(new Uint8Array([]))),
  );

  await assert.rejects(run.execute({ text: "hello" }), (error: unknown) => {
    return error instanceof TtsError && error.code === "AUDIO_EMPTY";
  });
});

test("rejects audio above the configured limit", async () => {
  const { run } = useCase(
    new FakeSpeech("magpie", async () =>
      audio(new Uint8Array(11), "audio/mpeg"),
    ),
    new RecordingStore(),
    { ...limits, maxAudioBytes: 10 },
  );

  await assert.rejects(run.execute({ text: "hello" }), (error: unknown) => {
    return error instanceof TtsError && error.code === "AUDIO_TOO_LARGE";
  });
});

test("fails when no adapter handles the source type", async () => {
  const run = new SynthesizeSpeech(
    new MemoryCatalog({
      sources: [
        {
          id: "unknown",
          type: "magpie",
          models: [
            {
              id: "only-model",
              voices: [{ id: "only-voice" }],
              formats: ["mp3"],
              defaultVoice: "only-voice",
              defaultFormat: "mp3",
            },
          ],
          voices: [{ id: "only-voice" }],
          formats: ["mp3"],
        },
      ],
    }),
    new SpeechAdapterRegistry([]),
    new RecordingStore(),
    limits,
  );

  await assert.rejects(run.execute({ text: "hello" }), (error: unknown) => {
    return error instanceof TtsError && error.code === "ADAPTER_NOT_FOUND";
  });
});

test("propagates upstream domain errors", async () => {
  const upstream = new TtsError("UPSTREAM_ERROR", "upstream rejected");
  const { run } = useCase(
    new FakeSpeech("magpie", async () => {
      throw upstream;
    }),
  );

  await assert.rejects(run.execute({ text: "hello" }), upstream);
});

test("maps storage failures to STORAGE_FAILED", async () => {
  const store = new RecordingStore();
  store.failWith = new Error("disk full");
  const { run } = useCase(new FakeSpeech("magpie"), store);

  await assert.rejects(run.execute({ text: "hello" }), (error: unknown) => {
    return error instanceof TtsError && error.code === "STORAGE_FAILED";
  });
});

test("maps aborted adapters to TIMEOUT", async () => {
  const speech = new FakeSpeech(
    "magpie",
    async (_input, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted", "AbortError"));
        });
      }),
  );
  const { run } = useCase(speech, new RecordingStore(), {
    ...limits,
    timeoutMs: 20,
  });

  await assert.rejects(run.execute({ text: "hello" }), (error: unknown) => {
    return error instanceof TtsError && error.code === "TIMEOUT";
  });
});
