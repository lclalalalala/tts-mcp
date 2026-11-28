import assert from "node:assert/strict";
import test from "node:test";

import { TtsError } from "../../src/domain/errors.js";
import {
  buildSynthesisPlan,
  normalizeAudioResponse,
} from "../../src/domain/synthesis.js";
import type { TtsCatalog } from "../../src/domain/types.js";

const catalog: TtsCatalog = {
  defaultSource: "magpie",
  sources: [
    {
      id: "magpie",
      type: "magpie",
      models: [
        {
          id: "tts-1",
          voices: [{ id: "alloy" }, { id: "coral" }],
          formats: ["mp3", "wav"],
          defaultVoice: "coral",
        },
      ],
      voices: [],
      formats: ["mp3"],
      defaultModel: "tts-1",
      defaultFormat: "mp3",
    },
  ],
};

test("builds a plan from source, model, voice and format defaults", () => {
  const plan = buildSynthesisPlan(
    catalog,
    { text: "hello" },
    { maxTextChars: 100 },
  );

  assert.equal(plan.source.id, "magpie");
  assert.equal(plan.model.id, "tts-1");
  assert.equal(plan.voice.id, "coral");
  assert.equal(plan.format, "mp3");
  assert.equal(plan.text, "hello");
});

test("keeps explicit selections and optional speech controls", () => {
  const plan = buildSynthesisPlan(
    catalog,
    {
      text: "hello",
      source: "magpie",
      model: "tts-1",
      voice: "alloy",
      format: "wav",
      speed: 1.2,
      instructions: "calm",
    },
    { maxTextChars: 100 },
  );

  assert.equal(plan.voice.id, "alloy");
  assert.equal(plan.format, "wav");
  assert.equal(plan.speed, 1.2);
  assert.equal(plan.instructions, "calm");
});

test("rejects empty text", () => {
  assert.throws(
    () => buildSynthesisPlan(catalog, { text: "   " }, { maxTextChars: 100 }),
    (error: unknown) =>
      error instanceof TtsError && error.code === "INVALID_REQUEST",
  );
});

test("rejects text above the configured limit", () => {
  assert.throws(
    () => buildSynthesisPlan(catalog, { text: "abcd" }, { maxTextChars: 3 }),
    (error: unknown) =>
      error instanceof TtsError && error.code === "TEXT_TOO_LONG",
  );
});

test("rejects a non-positive speed", () => {
  assert.throws(
    () =>
      buildSynthesisPlan(
        catalog,
        { text: "hello", speed: 0 },
        { maxTextChars: 100 },
      ),
    (error: unknown) =>
      error instanceof TtsError && error.code === "INVALID_REQUEST",
  );
});

test("normalizes audio bytes and infers the MIME type", () => {
  const audio = new Uint8Array([1, 2, 3]);
  const normalized = normalizeAudioResponse(audio, undefined, "mp3", 10);

  assert.equal(normalized.bytes, 3);
  assert.equal(normalized.mimeType, "audio/mpeg");
  assert.deepEqual(normalized.audio, audio);
});

test("rejects empty audio", () => {
  assert.throws(
    () =>
      normalizeAudioResponse(new Uint8Array(), "audio/mpeg", "mp3", 10),
    (error: unknown) =>
      error instanceof TtsError && error.code === "AUDIO_EMPTY",
  );
});

test("rejects audio above the configured limit", () => {
  assert.throws(
    () =>
      normalizeAudioResponse(
        new Uint8Array([1, 2, 3]),
        "audio/mpeg",
        "mp3",
        2,
      ),
    (error: unknown) =>
      error instanceof TtsError && error.code === "AUDIO_TOO_LARGE",
  );
});
