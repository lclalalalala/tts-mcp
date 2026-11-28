import assert from "node:assert/strict";
import test from "node:test";

import { ListVoices } from "../../src/application/list-voices.js";
import { SpeechAdapterRegistry } from "../../src/application/registry.js";
import { FakeSpeech, MemoryCatalog } from "./fixtures.js";

test("lists voices for the default source and model", async () => {
  const result = await new ListVoices(
    new MemoryCatalog(),
    new SpeechAdapterRegistry([]),
  ).execute({});

  assert.equal(result.source.id, "magpie");
  assert.equal(result.model.id, "openai/gpt-4o-mini-tts");
  assert.deepEqual(
    result.voices.map((voice) => voice.id),
    ["alloy", "coral"],
  );
  assert.equal(result.defaultVoice, "alloy");
  assert.equal(result.defaultFormat, "mp3");
  assert.deepEqual(result.warnings, []);
});

test("lists voices for an explicitly selected source and model", async () => {
  const result = await new ListVoices(
    new MemoryCatalog(),
    new SpeechAdapterRegistry([]),
  ).execute({ source: "doubao", model: "doubao-tts" });

  assert.equal(result.source.id, "doubao");
  assert.deepEqual(
    result.voices.map((voice) => voice.id),
    ["zh_female_1"],
  );
  assert.deepEqual(result.formats, ["wav"]);
});

test("merges remote voices and deduplicates by id", async () => {
  const speech = new FakeSpeech(
    "magpie",
    async () => ({
      data: new Uint8Array([1]),
    }),
    async () => [
      { id: "alloy", label: "Remote Alloy" },
      { id: "sage", label: "Sage" },
    ],
  );

  const result = await new ListVoices(
    new MemoryCatalog(),
    new SpeechAdapterRegistry([speech]),
  ).execute({});

  assert.deepEqual(
    result.voices.map((voice) => voice.id),
    ["alloy", "coral", "sage"],
  );
  assert.equal(result.voices[0]?.label, "Alloy");
});

test("falls back to static voices with a warning when discovery fails", async () => {
  const speech = new FakeSpeech(
    "magpie",
    async () => ({
      data: new Uint8Array([1]),
    }),
    async () => {
      throw new Error("socket closed at https://secret.example");
    },
  );

  const result = await new ListVoices(
    new MemoryCatalog(),
    new SpeechAdapterRegistry([speech]),
  ).execute({});

  assert.deepEqual(
    result.voices.map((voice) => voice.id),
    ["alloy", "coral"],
  );
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0]?.includes("secret.example"), false);
  assert.equal(result.warnings[0]?.includes("UPSTREAM_ERROR"), true);
});
