export type TtsErrorCode =
  | "CONFIG_INVALID"
  | "CONFIG_NOT_FOUND"
  | "INVALID_REQUEST"
  | "TEXT_TOO_LONG"
  | "SOURCE_NOT_FOUND"
  | "MODEL_NOT_FOUND"
  | "VOICE_NOT_FOUND"
  | "FORMAT_NOT_SUPPORTED"
  | "ADAPTER_NOT_FOUND"
  | "AUTH_MISSING"
  | "UPSTREAM_ERROR"
  | "TIMEOUT"
  | "AUDIO_EMPTY"
  | "AUDIO_TOO_LARGE"
  | "STORAGE_FAILED";

export type TtsErrorDetails = Record<string, unknown>;

export interface SerializedTtsError {
  code: TtsErrorCode;
  message: string;
  details?: TtsErrorDetails;
}

export class TtsError extends Error {
  readonly code: TtsErrorCode;
  readonly details?: TtsErrorDetails;

  constructor(
    code: TtsErrorCode,
    message: string,
    details?: TtsErrorDetails,
  ) {
    super(message);
    this.name = "TtsError";
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }

  toJSON(): SerializedTtsError {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }
}

export function isTtsError(error: unknown): error is TtsError {
  return error instanceof TtsError;
}

export function toTtsError(error: unknown): TtsError {
  if (isTtsError(error)) {
    return error;
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  ) {
    return new TtsError("TIMEOUT", "the TTS request was aborted");
  }

  const message = error instanceof Error ? error.message : String(error);
  return new TtsError("UPSTREAM_ERROR", message);
}
