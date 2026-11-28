import assert from "node:assert/strict";
import test from "node:test";

import { ListSources } from "../../src/application/list-sources.js";
import type { TtsSource } from "../../src/domain/types.js";
import { MemoryCatalog, catalog } from "./fixtures.js";

test("lists sources with defaults and effective model summaries", async () => {
  const result = await new ListSources(new MemoryCatalog()).execute();

  assert.equal(result.defaultSource, "magpie");
  assert.deepEqual(
    result.sources.map((source) => source.id),
    ["magpie", "doubao"],
  );

  const magpie = result.sources[0];
  assert.equal(magpie?.isDefault, true);
  assert.equal(magpie?.type, "magpie");
  assert.equal(magpie?.voiceCount, 1);
  assert.deepEqual(magpie?.formats, ["mp3", "wav", "opus"]);
  assert.equal(magpie?.models[0]?.voiceCount, 2);
  assert.deepEqual(magpie?.models[0]?.formats, ["mp3", "wav"]);
  assert.equal(magpie?.models[0]?.defaultVoice, "alloy");
});

test("does not expose connection or credential fields", async () => {
  const leaky = {
    ...catalog.sources[0],
    baseUrl: "https://secret.example/v1",
    apiKey: "sk-live-secret",
    apiKeyEnv: "SECRET_ENV",
    headers: { Authorization: "Bearer sk-header" },
  } as TtsSource;

  const result = await new ListSources(
    new MemoryCatalog({ sources: [leaky] }),
  ).execute();
  const serialized = JSON.stringify(result);

  assert.equal(serialized.includes("secret.example"), false);
  assert.equal(serialized.includes("sk-live-secret"), false);
  assert.equal(serialized.includes("SECRET_ENV"), false);
  assert.equal(serialized.includes("sk-header"), false);
});
