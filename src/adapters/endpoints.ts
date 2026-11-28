import { TtsError } from "../domain/errors.js";

export interface SourceEndpoint {
  baseUrl: string;
  apiKey?: string;
  apiKeyEnv?: string;
  headers?: Record<string, string>;
  discoverVoices?: boolean;
  resourceId?: string;
  sampleRate?: number;
}

export function joinUrl(baseUrl: string, suffix: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${suffix}`;
}

export function resolveApiKey(
  endpoint: SourceEndpoint,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (endpoint.apiKey !== undefined) {
    return endpoint.apiKey;
  }
  if (endpoint.apiKeyEnv === undefined) {
    return undefined;
  }

  const value = env[endpoint.apiKeyEnv];
  if (value === undefined || value === "") {
    throw new TtsError(
      "AUTH_MISSING",
      `API key environment variable ${endpoint.apiKeyEnv} is not set`,
      { variable: endpoint.apiKeyEnv },
    );
  }
  return value;
}
