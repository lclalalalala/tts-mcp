import assert from "node:assert/strict";
import test from "node:test";

import {
  AUDIO_FORMATS,
  extensionForFormat,
  isAudioFormat,
  mimeTypeForFormat,
  mimeTypeFromResponse,
  normalizeAudioFormat,
} from "../../src/domain/audio.js";
import { TtsError } from "../../src/domain/errors.js";

test("maps every supported format to a MIME type and extension", () => {
  assert.equal(mimeTypeForFormat("mp3"), "audio/mpeg");
  assert.equal(mimeTypeForFormat("wav"), "audio/wav");
  assert.equal(mimeTypeForFormat("opus"), "audio/opus");
  assert.equal(mimeTypeForFormat("aac"), "audio/aac");
  assert.equal(mimeTypeForFormat("flac"), "audio/flac");
  assert.equal(mimeTypeForFormat("pcm"), "audio/pcm");

  assert.equal(extensionForFormat("mp3"), "mp3");
  assert.equal(extensionForFormat("wav"), "wav");
  assert.equal(Object.keys(AUDIO_FORMATS).length, 6);
});

test("normalizes case and a leading dot", () => {
  assert.equal(normalizeAudioFormat(" MP3 "), "mp3");
  assert.equal(normalizeAudioFormat(".WAV"), "wav");
  assert.equal(normalizeAudioFormat("m4a"), undefined);
});

test("recognizes only supported formats", () => {
  assert.equal(isAudioFormat("opus"), true);
  assert.equal(isAudioFormat("ogg"), false);
});

test("keeps an audio response MIME type", () => {
  assert.equal(
    mimeTypeFromResponse("Audio/Wav; charset=binary", "mp3"),
    "audio/wav",
  );
});

test("infers the requested format when the response MIME type is missing", () => {
  assert.equal(mimeTypeFromResponse(undefined, "mp3"), "audio/mpeg");
  assert.equal(
    mimeTypeFromResponse("application/octet-stream", "flac"),
    "audio/flac",
  );
});

test("rejects a non-audio response MIME type", () => {
  assert.throws(
    () => mimeTypeFromResponse("application/json", "mp3"),
    (error: unknown) =>
      error instanceof TtsError &&
      error.code === "UPSTREAM_ERROR" &&
      error.details?.mimeType === "application/json",
  );
});
