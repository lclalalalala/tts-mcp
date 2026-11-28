import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { loadConfig } from "../adapters/config/load-config.js";
import type { LoadConfigOptions } from "../adapters/config/load-config.js";
import { createMcpServer } from "../adapters/mcp/server.js";
import type { TtsUseCases } from "../adapters/mcp/server.js";
import { createApplication } from "../bootstrap.js";
import { isTtsError, TtsError } from "../domain/errors.js";
import { VERSION } from "../version.js";

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
}

export interface RunCliOptions extends LoadConfigOptions {
  io?: CliIo;
  startServer?: (useCases: TtsUseCases) => Promise<void>;
}

interface ParsedArgs {
  configPath?: string;
  validateConfig: boolean;
  version: boolean;
  help: boolean;
}

const HELP = `Usage: magpie-tts-mcp [options]

Options:
  --config <path>      Use a specific TTS config file
  --validate-config    Validate config and print a summary
  --version            Print the version
  --help               Print this help

Environment:
  MAGPIE_TTS_CONFIG    Config path used when --config is omitted
`;

function usageError(message: string, details?: Record<string, unknown>): TtsError {
  return new TtsError("INVALID_REQUEST", message, details);
}

export function parseCliArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    validateConfig: false,
    version: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) {
      continue;
    }
    if (arg === "--config") {
      const value = argv[index + 1];
      if (value === undefined) {
        throw usageError("--config requires a path");
      }
      parsed.configPath = value;
      index += 1;
    } else if (arg.startsWith("--config=")) {
      const value = arg.slice("--config=".length);
      if (value === "") {
        throw usageError("--config requires a path");
      }
      parsed.configPath = value;
    } else if (arg === "--validate-config") {
      parsed.validateConfig = true;
    } else if (arg === "--version") {
      parsed.version = true;
    } else if (arg === "--help" || arg === "-h") {
      parsed.help = true;
    } else {
      throw usageError(`unknown option ${arg}`, { option: arg });
    }
  }

  return parsed;
}

async function startStdioServer(useCases: TtsUseCases): Promise<void> {
  const server = createMcpServer(useCases, {
    name: "magpie-tts-mcp",
    version: VERSION,
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function errorPayload(error: unknown): Record<string, unknown> {
  if (isTtsError(error)) {
    return { error: error.toJSON() };
  }
  return { error: { code: "INTERNAL_ERROR", message: "unexpected CLI failure" } };
}

export async function runCli(
  argv: string[],
  options: RunCliOptions = {},
): Promise<number> {
  const io =
    options.io ??
    {
      stdout: (text: string) => process.stdout.write(text),
      stderr: (text: string) => process.stderr.write(text),
    };

  try {
    const args = parseCliArgs(argv);
    if (args.help) {
      io.stdout(HELP);
      return 0;
    }
    if (args.version) {
      io.stdout(`${VERSION}\n`);
      return 0;
    }

    const config = await loadConfig({
      ...(args.configPath === undefined ? {} : { configPath: args.configPath }),
      ...(options.env === undefined ? {} : { env: options.env }),
      ...(options.homeDir === undefined ? {} : { homeDir: options.homeDir }),
      ...(options.readFile === undefined ? {} : { readFile: options.readFile }),
    });
    const application = createApplication(config);

    if (args.validateConfig) {
      const sources = await application.useCases.listSources.execute();
      const summary: Record<string, unknown> = {
        configPath: config.configPath,
        outputDir: config.outputDir,
        limits: config.limits,
        defaultSource: sources.defaultSource,
        sources: sources.sources,
      };
      io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
      return 0;
    }

    await (options.startServer ?? startStdioServer)(application.useCases);
    return 0;
  } catch (error) {
    io.stderr(`${JSON.stringify(errorPayload(error))}\n`);
    return 1;
  }
}
