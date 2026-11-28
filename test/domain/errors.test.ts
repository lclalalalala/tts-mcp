import assert from "node:assert/strict";
import test from "node:test";

import { TtsError, isTtsError, toTtsError } from "../../src/domain/errors.js";

test("serializes a domain error without a stack", () => {
  const error = new TtsError("VOICE_NOT_FOUND", "voice is not available", {
    source: "doubao",
    model: "doubao-tts",
  });

  assert.deepEqual(error.toJSON(), {
    code: "VOICE_NOT_FOUND",
    message: "voice is not available",
    details: { source: "doubao", model: "doubao-tts" },
  });
  assert.equal("stack" in error.toJSON(), false);
});

test("recognizes only TtsError instances", () => {
  assert.equal(isTtsError(new TtsError("INVALID_REQUEST", "bad input")), true);
  assert.equal(isTtsError(new Error("bad input")), false);
});

test("wraps unknown errors without leaking their details", () => {
  const error = toTtsError(new Error("socket closed"));
  assert.equal(error.code, "UPSTREAM_ERROR");
  assert.equal(error.message, "socket closed");
});
