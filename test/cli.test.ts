import assert from "node:assert/strict";
import test from "node:test";

import { runCli } from "../src/cli/run.js";
import { VERSION } from "../src/version.js";

function capture() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    io: {
      stdout: (text: string) => stdout.push(text),
      stderr: (text: string) => stderr.push(text),
    },
  };
}

const rawConfig = {
  magpie: {
    baseUrl: "http://127.0.0.1:3425",
    apiKey: "must-not-appear",
  },
  defaultSource: "magpie",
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
          defaultFormat: "mp3",
        },
      ],
      defaultModel: "tts-model",
    },
  ],
};

test("prints the package version without loading config", async () => {
  const { io, stdout } = capture();
  let reads = 0;

  const code = await runCli(["--version"], {
    io,
    readFile: async () => {
      reads += 1;
      return JSON.stringify(rawConfig);
    },
  });

  assert.equal(code, 0);
  assert.deepEqual(stdout, [`${VERSION}\n`]);
  assert.equal(reads, 0);
});

test("validates config and prints a secret-free summary", async () => {
  const { io, stdout } = capture();

  const code = await runCli(
    ["--config", "/workspace/config.json", "--validate-config"],
    {
      io,
      homeDir: "/home/tester",
      env: { HOME: "/home/tester" },
      readFile: async () => JSON.stringify(rawConfig),
    },
  );

  assert.equal(code, 0);
  const summary = JSON.parse(stdout.join(""));
  assert.equal(summary.defaultSource, "magpie");
  assert.equal(summary.sources[0].id, "magpie");
  assert.equal(stdout.join("").includes("must-not-appear"), false);
});

test("prints usage for help and unknown options", async () => {
  const help = capture();
  assert.equal(await runCli(["--help"], { io: help.io }), 0);
  assert.match(help.stdout.join(""), /Usage:/);

  const bad = capture();
  assert.equal(await runCli(["--nope"], { io: bad.io }), 1);
  assert.match(bad.stderr.join(""), /INVALID_REQUEST/);
});

test("maps startup failures to a JSON error on stderr", async () => {
  const { io, stderr } = capture();

  const code = await runCli([], {
    io,
    env: {},
    homeDir: "/home/tester",
    readFile: async () => {
      const error = new Error("missing") as NodeJS.ErrnoException;
      error.code = "ENOENT";
      throw error;
    },
  });

  assert.equal(code, 1);
  assert.equal(JSON.parse(stderr.join("")).error.code, "CONFIG_NOT_FOUND");
});

test("starts the stdio server by default", async () => {
  const { io, stdout } = capture();
  let started = false;

  const code = await runCli(["--config", "/workspace/config.json"], {
    io,
    env: {},
    homeDir: "/home/tester",
    readFile: async () => JSON.stringify(rawConfig),
    startServer: async () => {
      started = true;
    },
  });

  assert.equal(code, 0);
  assert.equal(started, true);
  assert.deepEqual(stdout, []);
});
