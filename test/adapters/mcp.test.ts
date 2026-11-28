import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { ListSources } from "../../src/application/list-sources.js";
import { ListVoices } from "../../src/application/list-voices.js";
import { SpeechAdapterRegistry } from "../../src/application/registry.js";
import { SynthesizeSpeech } from "../../src/application/synthesize.js";
import { createMcpServer } from "../../src/adapters/mcp/server.js";
import type { TtsUseCases } from "../../src/adapters/mcp/server.js";
import {
  FakeSpeech,
  MemoryCatalog,
  RecordingStore,
  limits,
} from "../application/fixtures.js";

function createApp() {
  const speech = new FakeSpeech("magpie", async () => ({
    data: new Uint8Array([1, 2, 3]),
    mimeType: "audio/mpeg",
  }));
  const registry = new SpeechAdapterRegistry([speech]);
  return {
    listSources: new ListSources(new MemoryCatalog()),
    listVoices: new ListVoices(new MemoryCatalog(), registry),
    synthesize: new SynthesizeSpeech(
      new MemoryCatalog(),
      registry,
      new RecordingStore(),
      limits,
    ),
  };
}

interface ToolContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

interface ToolResult {
  content: ToolContent[];
  isError?: boolean;
}

function asToolResult(value: unknown): ToolResult {
  return value as ToolResult;
}

async function connect(app: TtsUseCases = createApp()) {
  const server = createMcpServer(app, { name: "test", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { client, server };
}

test("exposes exactly the three TTS tools", async () => {
  const { client, server } = await connect();
  try {
    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map((tool) => tool.name),
      ["tts_list_sources", "tts_list_voices", "tts_synthesize"],
    );
    assert.match(tools.tools[0]?.description ?? "", /TTS sources/);
    assert.equal(
      tools.tools[2]?.inputSchema.required?.includes("text"),
      true,
    );
  } finally {
    await client.close();
    await server.close();
  }
});

test("returns source and voice catalogs as JSON text", async () => {
  const { client, server } = await connect();
  try {
    const sources = asToolResult(
      await client.callTool({
        name: "tts_list_sources",
        arguments: {},
      }),
    );
    const sourceText = sources.content[0];
    assert.equal(sourceText?.type, "text");
    assert.equal(
      JSON.parse(sourceText?.text ?? "{}").defaultSource,
      "magpie",
    );

    const voices = asToolResult(
      await client.callTool({
        name: "tts_list_voices",
        arguments: { source: "magpie" },
      }),
    );
    const voiceText = voices.content[0];
    assert.equal(voiceText?.type, "text");
    const parsed = JSON.parse(voiceText?.text ?? "null");
    assert.deepEqual(
      parsed.voices.map((voice: { id: string }) => voice.id),
      ["alloy", "coral"],
    );
  } finally {
    await client.close();
    await server.close();
  }
});

test("returns synthesis metadata and native audio content", async () => {
  const { client, server } = await connect();
  try {
    const result = asToolResult(
      await client.callTool({
        name: "tts_synthesize",
        arguments: { text: "hello", save: false },
      }),
    );

    assert.equal(result.isError, undefined);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    const metadata = JSON.parse(text?.text ?? "null");
    assert.equal(metadata.voice, "alloy");
    assert.equal(metadata.format, "mp3");
    assert.equal(metadata.bytes, 3);

    const audioBlock = result.content.find((content) => content.type === "audio");
    assert.equal(audioBlock?.type, "audio");
    if (audioBlock?.type === "audio") {
      assert.equal(audioBlock.mimeType, "audio/mpeg");
      assert.deepEqual(
        [...new Uint8Array(Buffer.from(audioBlock.data ?? "", "base64"))],
        [1, 2, 3],
      );
    }
  } finally {
    await client.close();
    await server.close();
  }
});

test("returns structured domain errors without partial audio", async () => {
  const { client, server } = await connect();
  try {
    const result = asToolResult(
      await client.callTool({
        name: "tts_synthesize",
        arguments: { text: "hello", voice: "missing" },
      }),
    );

    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    assert.equal(JSON.parse(text?.text ?? "null").error.code, "VOICE_NOT_FOUND");
    assert.equal(
      result.content.some((content) => content.type === "audio"),
      false,
    );
  } finally {
    await client.close();
    await server.close();
  }
});

test("does not leak unexpected error messages", async () => {
  const app = {
    ...createApp(),
    listSources: {
      execute: async () => {
        throw new Error("super-secret-token leaked");
      },
    },
  };
  const { client, server } = await connect(app);
  try {
    const result = asToolResult(
      await client.callTool({
        name: "tts_list_sources",
        arguments: {},
      }),
    );
    assert.equal(result.isError, true);
    const text = result.content[0];
    assert.equal(text?.type, "text");
    assert.equal((text?.text ?? "").includes("super-secret-token"), false);
    assert.equal((text?.text ?? "").includes("UPSTREAM_ERROR"), true);
  } finally {
    await client.close();
    await server.close();
  }
});
