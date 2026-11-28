import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { AudioStorePort } from "../../application/ports.js";
import { extensionForFormat } from "../../domain/audio.js";
import { TtsError } from "../../domain/errors.js";
import type { SynthesisResult } from "../../domain/types.js";

function expandHome(value: string, homeDir: string): string {
  if (value === "~") {
    return homeDir;
  }
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return path.join(homeDir, value.slice(2));
  }
  return value;
}

function safeSourceId(sourceId: string): string {
  const sanitized = sourceId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
  return sanitized === "" ? "source" : sanitized;
}

function shortHash(audio: Uint8Array): string {
  return createHash("sha256").update(audio).digest("hex").slice(0, 8);
}

function timestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export class FileAudioStore implements AudioStorePort {
  private readonly outputDir: string;

  constructor(
    outputDir: string,
    private readonly homeDir: string = os.homedir(),
    private readonly now: () => Date = () => new Date(),
  ) {
    this.outputDir = path.resolve(expandHome(outputDir, this.homeDir));
  }

  private generatedName(result: SynthesisResult): string {
    return [
      timestamp(this.now()),
      safeSourceId(result.sourceId),
      shortHash(result.audio),
    ].join("-") + `.${extensionForFormat(result.format)}`;
  }

  private async targetPath(
    result: SynthesisResult,
    requestedPath: string | undefined,
  ): Promise<string> {
    const generatedName = this.generatedName(result);
    if (requestedPath === undefined) {
      return path.join(this.outputDir, generatedName);
    }

    const resolved = path.resolve(expandHome(requestedPath, this.homeDir));
    try {
      if ((await stat(resolved)).isDirectory()) {
        return path.join(resolved, generatedName);
      }
    } catch {
      return resolved;
    }
    return resolved;
  }

  async save(result: SynthesisResult, requestedPath?: string): Promise<string> {
    const target = await this.targetPath(result, requestedPath);
    try {
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, result.audio);
      return target;
    } catch {
      throw new TtsError(
        "STORAGE_FAILED",
        "failed to save synthesized audio",
        { path: target },
      );
    }
  }
}
