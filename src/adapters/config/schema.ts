import { z } from "zod";

export const audioFormatSchema = z.enum([
  "mp3",
  "wav",
  "opus",
  "aac",
  "flac",
  "pcm",
]);

export const voiceSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  language: z.string().min(1).optional(),
  gender: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)).optional(),
});

export const voiceRefSchema = z.union([
  z.string().min(1),
  voiceSchema,
]);

export const modelSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  voices: z.array(voiceRefSchema).optional(),
  formats: z.array(audioFormatSchema).optional(),
  defaultVoice: z.string().min(1).optional(),
  defaultFormat: audioFormatSchema.optional(),
});

export const sourceSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["magpie", "openai-compatible", "volcengine"]),
  label: z.string().min(1).optional(),
  baseUrl: z.string().min(1).optional(),
  apiKey: z.string().min(1).optional(),
  apiKeyEnv: z.string().min(1).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  voiceDiscovery: z.boolean().optional(),
  resourceId: z.string().min(1).optional(),
  sampleRate: z.number().int().positive().max(48000).optional(),
  models: z.array(modelSchema).min(1),
  voices: z.array(voiceRefSchema).optional(),
  formats: z.array(audioFormatSchema).optional(),
  defaultModel: z.string().min(1).optional(),
  defaultVoice: z.string().min(1).optional(),
  defaultFormat: audioFormatSchema.optional(),
});

export const limitsSchema = z.object({
  maxTextChars: z.number().int().positive().optional(),
  maxAudioBytes: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().optional(),
  defaultSave: z.boolean().optional(),
});

export const configSchema = z.object({
  magpie: z
    .object({
      baseUrl: z.string().min(1).optional(),
      apiKey: z.string().min(1).optional(),
      apiKeyEnv: z.string().min(1).optional(),
      headers: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
  outputDir: z.string().min(1).optional(),
  limits: limitsSchema.optional(),
  defaultSource: z.string().min(1).optional(),
  sources: z.array(sourceSchema).min(1),
});

export type ParsedConfig = z.infer<typeof configSchema>;
export type ParsedSource = z.infer<typeof sourceSchema>;
export type ParsedModel = z.infer<typeof modelSchema>;
export type ParsedVoice = z.infer<typeof voiceSchema>;
