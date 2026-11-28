import { readFile as defaultReadFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { TtsLimits } from "../../application/ports.js";
import { TtsError } from "../../domain/errors.js";
import type {
  TtsCatalog,
  TtsModel,
  TtsSource,
  Voice,
} from "../../domain/types.js";
import type { SourceEndpoint } from "../endpoints.js";
import { expandEnvValue, expandPath } from "./paths.js";
import {
  configSchema,
  type ParsedConfig,
  type ParsedModel,
  type ParsedSource,
  type ParsedVoice,
} from "./schema.js";

const DEFAULT_MAGPIE_BASE_URL = "http://127.0.0.1:3425";
const DEFAULT_VOLCENGINE_BASE_URL = "https://openspeech.bytedance.com";
const VOLCENGINE_FORMATS = new Set(["mp3", "wav", "pcm", "opus"]);
const DEFAULT_OUTPUT_DIR = "~/.cache/magpie-tts/audio";
const DEFAULT_LIMITS: TtsLimits = {
  maxTextChars: 16000,
  maxAudioBytes: 33554432,
  timeoutMs: 60000,
  defaultSave: true,
};

export interface LoadedConfig {
  configPath: string;
  catalog: TtsCatalog;
  outputDir: string;
  limits: TtsLimits;
  endpoints: Map<string, SourceEndpoint>;
}

export interface LoadConfigOptions {
  configPath?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  readFile?: (filePath: string) => Promise<string>;
}

interface ConfigIssue {
  path: string;
  message: string;
}

function configInvalid(message: string, issues: ConfigIssue[]): TtsError {
  return new TtsError("CONFIG_INVALID", message, { issues });
}

function normalizeVoice(input: ParsedVoice | string): Voice {
  if (typeof input === "string") {
    return { id: input };
  }

  const voice: Voice = { id: input.id };
  if (input.label !== undefined) {
    voice.label = input.label;
  }
  if (input.language !== undefined) {
    voice.language = input.language;
  }
  if (input.gender !== undefined) {
    voice.gender = input.gender;
  }
  if (input.tags !== undefined) {
    voice.tags = [...input.tags];
  }
  return voice;
}

function normalizeModel(model: ParsedModel): TtsModel {
  const normalized: TtsModel = {
    id: model.id,
    voices: model.voices?.map(normalizeVoice) ?? [],
    formats: model.formats === undefined ? [] : [...model.formats],
  };
  if (model.label !== undefined) {
    normalized.label = model.label;
  }
  if (model.defaultVoice !== undefined) {
    normalized.defaultVoice = model.defaultVoice;
  }
  if (model.defaultFormat !== undefined) {
    normalized.defaultFormat = model.defaultFormat;
  }
  return normalized;
}

function normalizeSource(source: ParsedSource): TtsSource {
  const normalized: TtsSource = {
    id: source.id,
    type: source.type,
    models: source.models.map(normalizeModel),
    voices: source.voices?.map(normalizeVoice) ?? [],
    formats: source.formats === undefined ? [] : [...source.formats],
  };
  if (source.label !== undefined) {
    normalized.label = source.label;
  }
  if (source.defaultModel !== undefined) {
    normalized.defaultModel = source.defaultModel;
  }
  if (source.defaultVoice !== undefined) {
    normalized.defaultVoice = source.defaultVoice;
  }
  if (source.defaultFormat !== undefined) {
    normalized.defaultFormat = source.defaultFormat;
  }
  return normalized;
}

function validateUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateCatalog(
  parsed: ParsedConfig,
  sources: TtsSource[],
): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const sourceIds = new Set<string>();

  sources.forEach((source, sourceIndex) => {
    if (sourceIds.has(source.id)) {
      issues.push({
        path: `sources.${sourceIndex}.id`,
        message: `duplicate source id ${source.id}`,
      });
    }
    sourceIds.add(source.id);

    const modelIds = new Set<string>();
    source.models.forEach((model, modelIndex) => {
      if (modelIds.has(model.id)) {
        issues.push({
          path: `sources.${sourceIndex}.models.${modelIndex}.id`,
          message: `duplicate model id ${model.id}`,
        });
      }
      modelIds.add(model.id);
    });

    if (source.defaultModel !== undefined && !modelIds.has(source.defaultModel)) {
      issues.push({
        path: `sources.${sourceIndex}.defaultModel`,
        message: `model ${source.defaultModel} not found`,
      });
    }

    const parsedSource = parsed.sources[sourceIndex];
    if (
      source.type === "openai-compatible" &&
      parsedSource?.baseUrl === undefined
    ) {
      issues.push({
        path: `sources.${sourceIndex}.baseUrl`,
        message: "openai-compatible sources require a baseUrl",
      });
    }
    if (
      source.type === "volcengine" &&
      parsedSource?.apiKey === undefined &&
      parsedSource?.apiKeyEnv === undefined
    ) {
      issues.push({
        path: `sources.${sourceIndex}.apiKey`,
        message: "volcengine sources require an apiKey or apiKeyEnv",
      });
    }

    source.models.forEach((model, modelIndex) => {
      const effectiveVoices =
        model.voices.length > 0 ? model.voices : source.voices;
      const effectiveFormats =
        model.formats.length > 0 ? model.formats : source.formats;

      if (effectiveVoices.length === 0) {
        issues.push({
          path: `sources.${sourceIndex}.models.${modelIndex}.voices`,
          message: "at least one voice is required",
        });
      }
      if (effectiveFormats.length === 0) {
        issues.push({
          path: `sources.${sourceIndex}.models.${modelIndex}.formats`,
          message: "at least one audio format is required",
        });
      }
      if (source.type === "volcengine") {
        effectiveFormats.forEach((format, formatIndex) => {
          if (!VOLCENGINE_FORMATS.has(format)) {
            const path =
              model.formats.length > 0
                ? `sources.${sourceIndex}.models.${modelIndex}.formats.${formatIndex}`
                : `sources.${sourceIndex}.formats.${formatIndex}`;
            issues.push({
              path,
              message: `volcengine does not support ${format}`,
            });
          }
        });
      }

      const defaultVoice =
        model.defaultVoice ?? source.defaultVoice;
      if (
        defaultVoice !== undefined &&
        !effectiveVoices.some((voice) => voice.id === defaultVoice)
      ) {
        issues.push({
          path:
            model.defaultVoice !== undefined
              ? `sources.${sourceIndex}.models.${modelIndex}.defaultVoice`
              : `sources.${sourceIndex}.defaultVoice`,
          message: `voice ${defaultVoice} is not available`,
        });
      }

      const defaultFormat =
        model.defaultFormat ?? source.defaultFormat;
      if (
        defaultFormat !== undefined &&
        !effectiveFormats.includes(defaultFormat)
      ) {
        issues.push({
          path:
            model.defaultFormat !== undefined
              ? `sources.${sourceIndex}.models.${modelIndex}.defaultFormat`
              : `sources.${sourceIndex}.defaultFormat`,
          message: `format ${defaultFormat} is not supported`,
        });
      }
    });
  });

  if (
    parsed.defaultSource !== undefined &&
    !sourceIds.has(parsed.defaultSource)
  ) {
    issues.push({
      path: "defaultSource",
      message: `source ${parsed.defaultSource} not found`,
    });
  }

  return issues;
}

function mergeHeaders(
  env: NodeJS.ProcessEnv,
  ...sources: Array<Record<string, string> | undefined>
): Record<string, string> | undefined {
  const merged: Record<string, string> = {};
  for (const source of sources) {
    if (source === undefined) {
      continue;
    }
    for (const [key, value] of Object.entries(source)) {
      merged[key] = expandEnvValue(value, env);
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function buildEndpoint(
  parsed: ParsedConfig,
  source: ParsedSource,
  sourceIndex: number,
  env: NodeJS.ProcessEnv,
): SourceEndpoint {
  const magpie = parsed.magpie;
  let rawBaseUrl = source.baseUrl;
  if (rawBaseUrl === undefined && source.type === "magpie") {
    rawBaseUrl = magpie?.baseUrl ?? DEFAULT_MAGPIE_BASE_URL;
  }
  if (rawBaseUrl === undefined && source.type === "volcengine") {
    rawBaseUrl = DEFAULT_VOLCENGINE_BASE_URL;
  }

  if (rawBaseUrl === undefined) {
    throw configInvalid("source endpoint is incomplete", [
      {
        path: `sources.${sourceIndex}.baseUrl`,
        message: "baseUrl is required",
      },
    ]);
  }

  const baseUrl = expandEnvValue(rawBaseUrl, env);
  if (!validateUrl(baseUrl)) {
    throw configInvalid("source endpoint is invalid", [
      {
        path: `sources.${sourceIndex}.baseUrl`,
        message: `${baseUrl} is not an http(s) URL`,
      },
    ]);
  }

  const endpoint: SourceEndpoint = { baseUrl };
  const apiKey = source.apiKey ?? (source.type === "magpie" ? magpie?.apiKey : undefined);
  if (apiKey !== undefined) {
    endpoint.apiKey = apiKey;
  }
  const apiKeyEnv =
    source.apiKeyEnv ??
    (source.type === "magpie" ? magpie?.apiKeyEnv : undefined);
  if (apiKeyEnv !== undefined) {
    endpoint.apiKeyEnv = apiKeyEnv;
  }
  const headers = mergeHeaders(
    env,
    source.type === "magpie" ? magpie?.headers : undefined,
    source.headers,
  );
  if (headers !== undefined) {
    endpoint.headers = headers;
  }
  if (source.voiceDiscovery === true) {
    endpoint.discoverVoices = true;
  }
  if (source.resourceId !== undefined) {
    endpoint.resourceId = source.resourceId;
  }
  if (source.sampleRate !== undefined) {
    endpoint.sampleRate = source.sampleRate;
  }
  return endpoint;
}

export async function loadConfig(
  options: LoadConfigOptions = {},
): Promise<LoadedConfig> {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? os.homedir();
  const readFile = options.readFile ?? ((filePath) => defaultReadFile(filePath, "utf8"));

  const requestedPath =
    options.configPath ??
    env.MAGPIE_TTS_CONFIG ??
    path.join(homeDir, ".config", "magpie-tts", "config.json");
  const configPath = expandPath(requestedPath, env, homeDir);

  let text: string;
  try {
    text = await readFile(configPath);
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined;
    if (code === "ENOENT") {
      throw new TtsError(
        "CONFIG_NOT_FOUND",
        `TTS config not found at ${configPath}`,
        { path: configPath },
      );
    }
    throw new TtsError(
      "CONFIG_INVALID",
      `failed to read TTS config at ${configPath}`,
      { path: configPath },
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TtsError(
      "CONFIG_INVALID",
      `TTS config at ${configPath} is not valid JSON`,
      { path: configPath },
    );
  }

  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw configInvalid(
      `TTS config at ${configPath} is invalid`,
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  const data = parsed.data;
  const sources = data.sources.map(normalizeSource);
  const issues = validateCatalog(data, sources);
  if (issues.length > 0) {
    throw configInvalid(
      `TTS config at ${configPath} has invalid references`,
      issues,
    );
  }

  const catalog: TtsCatalog = { sources };
  if (data.defaultSource !== undefined) {
    catalog.defaultSource = data.defaultSource;
  } else if (sources.length === 1 && sources[0] !== undefined) {
    catalog.defaultSource = sources[0].id;
  }

  const endpoints = new Map<string, SourceEndpoint>();
  data.sources.forEach((source, index) => {
    endpoints.set(source.id, buildEndpoint(data, source, index, env));
  });

  return {
    configPath,
    catalog,
    outputDir: expandPath(data.outputDir ?? DEFAULT_OUTPUT_DIR, env, homeDir),
    limits: {
      maxTextChars:
        data.limits?.maxTextChars ?? DEFAULT_LIMITS.maxTextChars,
      maxAudioBytes:
        data.limits?.maxAudioBytes ?? DEFAULT_LIMITS.maxAudioBytes,
      timeoutMs: data.limits?.timeoutMs ?? DEFAULT_LIMITS.timeoutMs,
      defaultSave: data.limits?.defaultSave ?? DEFAULT_LIMITS.defaultSave,
    },
    endpoints,
  };
}
