import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { FileAudioStore } from "../../src/adapters/storage/file-audio-store.js";
import { TtsError } from "../../src/domain/errors.js";
import type { SynthesisResult } from "../../src/domain/types.js";

function result(format: SynthesisResult["format"] = "mp3"): SynthesisResult {
  return {
    audio: new Uint8Array([1, 2, 3, 4]),
    mimeType: "audio/mpeg",
    format,
    sourceId: "magpie",
    modelId: "openai/tts",
    voiceId: "alloy",
    bytes: 4,
  };
}

async function tempDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "magpie-tts-store-"));
}

test("writes generated audio into the configured directory", async () => {
  const dir = await tempDir();
  try {
    const store = new FileAudioStore(dir);
    const filePath = await store.save(result());

    assert.equal(path.isAbsolute(filePath), true);
    assert.equal(path.dirname(filePath), dir);
    assert.match(
      path.basename(filePath),
      /^\d{8}T\d{6}Z-magpie-[0-9a-f]{8}\.mp3$/,
    );
    assert.deepEqual(
      [...new Uint8Array(await readFile(filePath))],
      [1, 2, 3, 4],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("creates parent directories for a custom path", async () => {
  const dir = await tempDir();
  try {
    const store = new FileAudioStore(dir);
    const target = path.join(dir, "nested", "deeper", "voice.wav");
    const filePath = await store.save(result("wav"), target);

    assert.equal(filePath, target);
    assert.equal(
      (await readFile(filePath)).byteLength,
      4,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("uses the requested format extension for generated names", async () => {
  const dir = await tempDir();
  try {
    const store = new FileAudioStore(dir);
    const filePath = await store.save(result("opus"));
    assert.equal(path.extname(filePath), ".opus");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("expands a home-relative custom path", async () => {
  const dir = await tempDir();
  try {
    const store = new FileAudioStore(path.join(dir, "output"), dir);
    const filePath = await store.save(result(), "~/voice.mp3");

    assert.equal(filePath, path.join(dir, "voice.mp3"));
    assert.deepEqual(
      [...new Uint8Array(await readFile(filePath))],
      [1, 2, 3, 4],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("maps filesystem failures to STORAGE_FAILED", async () => {
  const dir = await tempDir();
  try {
    const blocker = path.join(dir, "not-a-directory");
    await writeFile(blocker, "file");
    const store = new FileAudioStore(blocker);

    await assert.rejects(store.save(result()), (error: unknown) => {
      return error instanceof TtsError && error.code === "STORAGE_FAILED";
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
