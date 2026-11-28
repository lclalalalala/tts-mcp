import type { TtsUseCases } from "./adapters/mcp/server.js";
import { createMcpServer } from "./adapters/mcp/server.js";
import type { LoadedConfig } from "./adapters/config/load-config.js";
import { FileAudioStore } from "./adapters/storage/file-audio-store.js";
import { MagpieSpeechAdapter } from "./adapters/tts/magpie.js";
import { OpenAICompatibleSpeechAdapter } from "./adapters/tts/openai-compatible.js";
import { VolcengineSpeechAdapter } from "./adapters/tts/volcengine.js";
import { ListSources } from "./application/list-sources.js";
import { ListVoices } from "./application/list-voices.js";
import { SpeechAdapterRegistry } from "./application/registry.js";
import { SynthesizeSpeech } from "./application/synthesize.js";

export interface TtsApplication {
  useCases: TtsUseCases;
  config: LoadedConfig;
}

export function createApplication(config: LoadedConfig): TtsApplication {
  const catalog = { load: async () => config.catalog };
  const registry = new SpeechAdapterRegistry([
    new MagpieSpeechAdapter(config.endpoints),
    new OpenAICompatibleSpeechAdapter(config.endpoints),
    new VolcengineSpeechAdapter(config.endpoints),
  ]);
  const store = new FileAudioStore(config.outputDir);

  return {
    config,
    useCases: {
      listSources: new ListSources(catalog),
      listVoices: new ListVoices(catalog, registry, config.limits.timeoutMs),
      synthesize: new SynthesizeSpeech(
        catalog,
        registry,
        store,
        config.limits,
      ),
    },
  };
}

export function createApplicationServer(
  application: TtsApplication,
  version: string,
): ReturnType<typeof createMcpServer> {
  return createMcpServer(application.useCases, {
    name: "magpie-tts-mcp",
    version,
  });
}
