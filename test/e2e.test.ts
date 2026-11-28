import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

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

test("serves TTS over a real stdio process and HTTP upstream", { timeout: 20000 }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "magpie-tts-e2e-"));
  let lastBody: Record<string, unknown> | undefined;

  const upstream = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      if (request.method === "POST" && request.url === "/v1/audio/speech") {
        lastBody = JSON.parse(
          Buffer.concat(chunks).toString("utf8"),
        ) as Record<string, unknown>;
        response.writeHead(200, {
          "Content-Type": "audio/mpeg",
          "Content-Length": "3",
        });
        response.end(Buffer.from([1, 2, 3]));
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });

  await new Promise<void>((resolve) => {
    upstream.listen(0, "127.0.0.1", resolve);
  });
  const port = (upstream.address() as AddressInfo).port;

  const configPath = path.join(dir, "config.json");
  await writeFile(
    configPath,
    JSON.stringify({
      magpie: { baseUrl: `http://127.0.0.1:${port}` },
      outputDir: path.join(dir, "audio"),
      defaultSource: "magpie",
      sources: [
        {
          id: "magpie",
          type: "magpie",
          defaultModel: "tts-model",
          models: [
            {
              id: "tts-model",
              voices: [
                { id: "alloy", label: "Alloy" },
                { id: "coral", label: "Coral" },
              ],
              formats: ["mp3", "wav"],
              defaultVoice: "alloy",
              defaultFormat: "mp3",
            },
          ],
        },
      ],
    }),
  );

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", "src/cli.ts", "--config", configPath],
    cwd: process.cwd(),
    env: process.env as Record<string, string>,
    stderr: "ignore",
  });
  const client = new Client({ name: "e2e-client", version: "1.0.0" });

  try {
    await client.connect(transport);

    const tools = await client.listTools();
    assert.deepEqual(
      tools.tools.map((tool) => tool.name),
      ["tts_list_sources", "tts_list_voices", "tts_synthesize"],
    );

    const result = asToolResult(
      await client.callTool({
        name: "tts_synthesize",
        arguments: { text: "hello", save: false },
      }),
    );
    assert.equal(result.isError, undefined);

    const metadata = JSON.parse(result.content[0]?.text ?? "null");
    assert.equal(metadata.source, "magpie");
    assert.equal(metadata.voice, "alloy");
    assert.equal(metadata.format, "mp3");
    assert.equal(metadata.bytes, 3);

    const audio = result.content.find((content) => content.type === "audio");
    assert.equal(audio?.mimeType, "audio/mpeg");
    assert.deepEqual(
      [...new Uint8Array(Buffer.from(audio?.data ?? "", "base64"))],
      [1, 2, 3],
    );

    assert.deepEqual(lastBody, {
      model: "tts-model",
      input: "hello",
      voice: "alloy",
      response_format: "mp3",
    });
  } finally {
    await client.close().catch(() => undefined);
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
