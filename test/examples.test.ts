import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

import { loadConfig } from "../src/adapters/config/load-config.js";

test("example configs validate", async () => {
  for (const name of ["config.json", "config.minimal.json"]) {
    const loaded = await loadConfig({
      configPath: path.resolve("examples", name),
      env: {},
      homeDir: "/home/tester",
    });
    assert.equal(loaded.catalog.sources.length > 0, true);
    assert.equal(loaded.catalog.defaultSource, "magpie");
    assert.equal(loaded.outputDir.startsWith("/home/tester"), true);
  }
});

test("Claude plugin manifest points at the MCP bundle", async () => {
  const plugin = JSON.parse(
    await readFile(
      path.resolve(".claude-plugin", "plugin.json"),
      "utf8",
    ),
  ) as { name?: string; mcpServers?: string };
  const mcp = JSON.parse(
    await readFile(path.resolve(".mcp.json"), "utf8"),
  ) as {
    mcpServers?: Record<string, { command?: string; args?: string[] }>;
  };

  assert.equal(plugin.name, "magpie-tts");
  assert.equal(plugin.mcpServers, "./.mcp.json");
  assert.equal(mcp.mcpServers?.["magpie-tts"]?.command, "node");
  assert.deepEqual(mcp.mcpServers?.["magpie-tts"]?.args, [
    "${CLAUDE_PLUGIN_ROOT}/dist/cli.js",
  ]);
});
