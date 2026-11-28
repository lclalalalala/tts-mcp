import assert from "node:assert/strict";
import test from "node:test";

import {
  availableVoices,
  resolveFormat,
  resolveModel,
  resolveSource,
  resolveVoice,
  supportedFormats,
} from "../../src/domain/catalog.js";
import { TtsError } from "../../src/domain/errors.js";
import type { TtsCatalog, TtsModel, TtsSource } from "../../src/domain/types.js";

function omit<T extends object, K extends keyof T>(
  value: T,
  ...keys: K[]
): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}

const model: TtsModel = {
  id: "openai/gpt-4o-mini-tts",
  voices: [
    { id: "alloy", label: "Alloy" },
    { id: "coral", label: "Coral" },
  ],
  formats: ["mp3", "wav"],
  defaultVoice: "coral",
};

const source: TtsSource = {
  id: "magpie",
  type: "magpie",
  label: "Magpie",
  models: [model],
  voices: [
    { id: "source-only", label: "Source only" },
    { id: "coral", label: "Coral from source" },
  ],
  formats: ["mp3", "wav", "opus"],
  defaultModel: model.id,
  defaultVoice: "alloy",
  defaultFormat: "wav",
};

const catalog: TtsCatalog = {
  sources: [source],
  defaultSource: "magpie",
};

test("resolves the only configured source when no default is set", () => {
  assert.equal(resolveSource({ sources: [source] }, undefined).id, "magpie");
});

test("resolves an explicit source", () => {
  assert.equal(resolveSource(catalog, "magpie").label, "Magpie");
});

test("rejects an unknown source", () => {
  assert.throws(
    () => resolveSource(catalog, "missing"),
    (error: unknown) =>
      error instanceof TtsError && error.code === "SOURCE_NOT_FOUND",
  );
});

test("requires a default source when several are configured", () => {
  const second: TtsSource = { ...source, id: "doubao" };
  assert.throws(
    () => resolveSource({ sources: [source, second] }, undefined),
    (error: unknown) =>
      error instanceof TtsError && error.code === "SOURCE_NOT_FOUND",
  );
});

test("resolves model defaults and explicit overrides", () => {
  assert.equal(resolveModel(source, undefined).id, model.id);
  assert.equal(resolveModel(source, model.id).id, model.id);
});

test("rejects an unknown model", () => {
  assert.throws(
    () => resolveModel(source, "missing"),
    (error: unknown) =>
      error instanceof TtsError && error.code === "MODEL_NOT_FOUND",
  );
});

test("model voices override source voices", () => {
  assert.deepEqual(
    availableVoices(source, model).map((voice) => voice.id),
    ["alloy", "coral"],
  );
});

test("falls back to source voices when the model has none", () => {
  const noModelVoices = omit({ ...model, voices: [] }, "defaultVoice");
  assert.deepEqual(
    availableVoices(source, noModelVoices).map((voice) => voice.id),
    ["source-only", "coral"],
  );
});

test("resolves voice by explicit id, then model default, then source default", () => {
  assert.equal(resolveVoice(source, model, "alloy").id, "alloy");
  assert.equal(resolveVoice(source, model, undefined).id, "coral");

  const noModelDefault = omit(model, "defaultVoice");
  assert.equal(resolveVoice(source, noModelDefault, undefined).id, "alloy");
});

test("uses the only voice when no default is configured", () => {
  const oneVoice = omit(
    { ...model, voices: [{ id: "only" }] },
    "defaultVoice",
  );
  const oneVoiceSource = omit(source, "defaultVoice");
  assert.equal(resolveVoice(oneVoiceSource, oneVoice, undefined).id, "only");
});

test("rejects an unknown or ambiguous voice", () => {
  assert.throws(
    () => resolveVoice(source, model, "missing"),
    (error: unknown) =>
      error instanceof TtsError && error.code === "VOICE_NOT_FOUND",
  );

  const noDefaults = {
    ...omit(model, "defaultVoice"),
  };
  const sourceNoDefault = omit(source, "defaultVoice");
  assert.throws(
    () => resolveVoice(sourceNoDefault, noDefaults, undefined),
    (error: unknown) =>
      error instanceof TtsError && error.code === "VOICE_NOT_FOUND",
  );
});

test("formats come from the model, then the source", () => {
  assert.deepEqual(supportedFormats(source, model), ["mp3", "wav"]);
  const noModelFormats = { ...model, formats: [] };
  assert.deepEqual(supportedFormats(source, noModelFormats), [
    "mp3",
    "wav",
    "opus",
  ]);
});

test("resolves and validates the requested format", () => {
  assert.equal(resolveFormat(source, model, "mp3"), "mp3");
  assert.equal(resolveFormat(source, model, undefined), "wav");
  assert.equal(
    resolveFormat(omit(source, "defaultFormat"), model, undefined),
    "mp3",
  );
});

test("rejects an unsupported format", () => {
  assert.throws(
    () => resolveFormat(source, model, "flac"),
    (error: unknown) =>
      error instanceof TtsError && error.code === "FORMAT_NOT_SUPPORTED",
  );
});
