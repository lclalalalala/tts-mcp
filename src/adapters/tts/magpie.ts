import type { RawAudio, SpeechPort } from "../../application/ports.js";
import { TtsError } from "../../domain/errors.js";
import type { SpeechInput } from "../../domain/types.js";
import { joinUrl, type SourceEndpoint } from "../endpoints.js";
import { postSpeech, type FetchLike } from "./http.js";

export class MagpieSpeechAdapter implements SpeechPort {
  readonly type = "magpie" as const;

  constructor(
    private readonly endpoints: Map<string, SourceEndpoint>,
    private readonly fetchImpl: FetchLike = globalThis.fetch,
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  async synthesize(
    input: SpeechInput,
    signal?: AbortSignal,
  ): Promise<RawAudio> {
    const endpoint = this.endpoints.get(input.sourceId);
    if (endpoint === undefined) {
      throw new TtsError(
        "SOURCE_NOT_FOUND",
        `no Magpie endpoint configured for source ${input.sourceId}`,
        { source: input.sourceId },
      );
    }

    const options = {
      url: joinUrl(endpoint.baseUrl, "/v1/audio/speech"),
      endpoint,
      input,
      fetchImpl: this.fetchImpl,
      env: this.env,
    };
    return signal === undefined
      ? postSpeech(options)
      : postSpeech({ ...options, signal });
  }
}
