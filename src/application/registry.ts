import { TtsError } from "../domain/errors.js";
import type { SourceType } from "../domain/types.js";
import type { SpeechPort } from "./ports.js";

export class SpeechAdapterRegistry {
  private readonly adapters = new Map<SourceType, SpeechPort>();

  constructor(adapters: SpeechPort[]) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.type, adapter);
    }
  }

  find(type: SourceType): SpeechPort | undefined {
    return this.adapters.get(type);
  }

  get(type: SourceType): SpeechPort {
    const adapter = this.find(type);
    if (adapter === undefined) {
      throw new TtsError(
        "ADAPTER_NOT_FOUND",
        `no speech adapter registered for source type ${type}`,
        { type },
      );
    }
    return adapter;
  }
}
