import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import type { VoiceListInput, VoiceListResult } from "../../application/list-voices.js";
import type { SourceListResult } from "../../application/list-sources.js";
import { isTtsError, TtsError } from "../../domain/errors.js";
import type { SynthesisRequest, SynthesisResult } from "../../domain/types.js";

export interface TtsUseCases {
  listSources: {
    execute(): Promise<SourceListResult>;
  };
  listVoices: {
    execute(input: VoiceListInput): Promise<VoiceListResult>;
  };
  synthesize: {
    execute(request: SynthesisRequest): Promise<SynthesisResult>;
  };
}

export interface McpServerOptions {
  name?: string;
  version?: string;
}

const formatSchema = z.enum(["mp3", "wav", "opus", "aac", "flac", "pcm"]);

function jsonResult(value: unknown) {
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(value, null, 2) },
    ],
  };
}

function errorResult(error: unknown) {
  const safe = isTtsError(error)
    ? error
    : new TtsError("UPSTREAM_ERROR", "unexpected TTS failure");
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: safe.toJSON() }, null, 2),
      },
    ],
    isError: true,
  };
}

function synthesisResult(result: SynthesisResult) {
  const metadata: Record<string, unknown> = {
    source: result.sourceId,
    model: result.modelId,
    voice: result.voiceId,
    format: result.format,
    mimeType: result.mimeType,
    bytes: result.bytes,
  };
  if (result.filePath !== undefined) {
    metadata.filePath = result.filePath;
  }

  return {
    content: [
      { type: "text" as const, text: JSON.stringify(metadata, null, 2) },
      {
        type: "audio" as const,
        data: Buffer.from(result.audio).toString("base64"),
        mimeType: result.mimeType,
      },
    ],
  };
}

export function createMcpServer(
  useCases: TtsUseCases,
  options: McpServerOptions = {},
): McpServer {
  const server = new McpServer({
    name: options.name ?? "magpie-tts-mcp",
    version: options.version ?? "0.1.0",
  });

  server.registerTool(
    "tts_list_sources",
    {
      title: "List TTS sources",
      description:
        "List configured TTS sources, models, voices and audio formats. " +
        "Use this before choosing a source, model or voice.",
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      try {
        return jsonResult(await useCases.listSources.execute());
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "tts_list_voices",
    {
      title: "List TTS voices",
      description:
        "List voices available for a TTS source and model, including voice ids, " +
        "labels, languages and defaults. Omit source or model to use defaults.",
      inputSchema: {
        source: z
          .string()
          .optional()
          .describe("TTS source id; omit to use the default source"),
        model: z
          .string()
          .optional()
          .describe("TTS model id; omit to use the source default model"),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async ({ source, model }) => {
      try {
        const input: VoiceListInput = {};
        if (source !== undefined) {
          input.source = source;
        }
        if (model !== undefined) {
          input.model = model;
        }
        return jsonResult(await useCases.listVoices.execute(input));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "tts_synthesize",
    {
      title: "Synthesize speech",
      description:
        "Synthesize text to speech with a configured TTS source. Returns an MCP " +
        "audio content block and metadata. By default the audio is also saved to disk.",
      inputSchema: {
        text: z.string().min(1).describe("Text to synthesize"),
        source: z
          .string()
          .optional()
          .describe("TTS source id; omit to use the default source"),
        model: z
          .string()
          .optional()
          .describe("TTS model id; omit to use the source default model"),
        voice: z
          .string()
          .optional()
          .describe("Voice id; omit to use the configured default voice"),
        format: formatSchema
          .optional()
          .describe("Audio format; omit to use the configured default format"),
        speed: z
          .number()
          .positive()
          .optional()
          .describe("Speech speed, usually 0.25 to 4"),
        instructions: z
          .string()
          .optional()
          .describe("Optional voice style or delivery instructions"),
        save: z
          .boolean()
          .optional()
          .describe("Save audio to disk; defaults to true"),
        path: z
          .string()
          .optional()
          .describe("Optional output file or directory path"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const request: SynthesisRequest = { text: args.text };
        if (args.source !== undefined) {
          request.source = args.source;
        }
        if (args.model !== undefined) {
          request.model = args.model;
        }
        if (args.voice !== undefined) {
          request.voice = args.voice;
        }
        if (args.format !== undefined) {
          request.format = args.format;
        }
        if (args.speed !== undefined) {
          request.speed = args.speed;
        }
        if (args.instructions !== undefined) {
          request.instructions = args.instructions;
        }
        if (args.save !== undefined) {
          request.save = args.save;
        }
        if (args.path !== undefined) {
          request.path = args.path;
        }
        return synthesisResult(await useCases.synthesize.execute(request));
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}
