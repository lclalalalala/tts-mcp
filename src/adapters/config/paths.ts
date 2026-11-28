import path from "node:path";

import { TtsError } from "../../domain/errors.js";

export function expandEnvValue(
  value: string,
  env: NodeJS.ProcessEnv,
): string {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (_match, braced: string | undefined, bare: string | undefined) => {
      const name = braced ?? bare ?? "";
      const replacement = env[name];
      if (replacement === undefined) {
        throw new TtsError(
          "CONFIG_INVALID",
          `environment variable ${name} is not set`,
          { variable: name },
        );
      }
      return replacement;
    },
  );
}

export function expandHome(value: string, homeDir: string): string {
  if (value === "~") {
    return homeDir;
  }
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

export function expandPath(
  value: string,
  env: NodeJS.ProcessEnv,
  homeDir: string,
): string {
  return path.resolve(expandHome(expandEnvValue(value, env), homeDir));
}
