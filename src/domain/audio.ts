import { TtsError } from "./errors.js";

export const AUDIO_FORMATS = {
  mp3: { mimeType: "audio/mpeg", extension: "mp3" },
  wav: { mimeType: "audio/wav", extension: "wav" },
  opus: { mimeType: "audio/opus", extension: "opus" },
  aac: { mimeType: "audio/aac", extension: "aac" },
  flac: { mimeType: "audio/flac", extension: "flac" },
  pcm: { mimeType: "audio/pcm", extension: "pcm" },
} as const;

export type AudioFormat = keyof typeof AUDIO_FORMATS;

export function isAudioFormat(value: string): value is AudioFormat {
  return Object.hasOwn(AUDIO_FORMATS, value);
}

export function normalizeAudioFormat(raw: string): AudioFormat | undefined {
  const normalized = raw.trim().toLowerCase().replace(/^\./, "");
  return isAudioFormat(normalized) ? normalized : undefined;
}

export function mimeTypeForFormat(format: AudioFormat): string {
  return AUDIO_FORMATS[format].mimeType;
}

export function extensionForFormat(format: AudioFormat): string {
  return AUDIO_FORMATS[format].extension;
}

export function mimeTypeFromResponse(
  responseMime: string | undefined,
  format: AudioFormat,
): string {
  const mime = responseMime?.split(";")[0]?.trim().toLowerCase();

  if (mime !== undefined && mime.startsWith("audio/")) {
    return mime;
  }

  if (mime === undefined || mime === "" || mime === "application/octet-stream") {
    return mimeTypeForFormat(format);
  }

  throw new TtsError(
    "UPSTREAM_ERROR",
    `upstream returned ${mime}, not audio`,
    { mimeType: mime },
  );
}
