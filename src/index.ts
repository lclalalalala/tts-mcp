export { createMcpServer } from "./adapters/mcp/server.js";
export type { McpServerOptions, TtsUseCases } from "./adapters/mcp/server.js";
export { loadConfig } from "./adapters/config/load-config.js";
export type { LoadConfigOptions, LoadedConfig } from "./adapters/config/load-config.js";
export { createApplication, createApplicationServer } from "./bootstrap.js";
export type { TtsApplication } from "./bootstrap.js";
export { runCli, parseCliArgs } from "./cli/run.js";
export type { CliIo, RunCliOptions } from "./cli/run.js";
export { VERSION } from "./version.js";
