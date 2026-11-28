# magpie-tts-mcp 架构设计

> 状态：v0.2 架构基线
> 设计模型：领域（domain）→ 应用（application）→ 适配器（adapters）

## 1. 设计原则

1. **领域层不依赖 I/O**：不 import HTTP、文件系统、MCP SDK。
2. **应用层只依赖端口**：定义用例和接口，不知道 Magpie、OpenAI 或 MCP。
3. **适配器实现端口**：所有外部系统都在适配器层替换。
4. **配置是 TTS 能力的权威来源**：模型、音色、格式由配置声明。
5. **stdio 优先**：不引入常驻 HTTP 服务。
6. **错误可控**：外部错误转换为领域错误，MCP 层只负责协议映射。

## 2. 目录与依赖方向

```text
src/
  domain/          # 实体、值对象、规则、错误；纯 TypeScript
  application/     # 用例、端口、选择策略
  adapters/
    config/        # JSON 配置读取与校验
    tts/           # Magpie、OpenAI-compatible、Volcengine 等出站适配器
    storage/       # 音频落盘
    mcp/           # stdio MCP 入站适配器
  cli.ts           # 组合根
test/
  domain/
  application/
  adapters/
```

```mermaid
flowchart LR
  Agent[Agent / Magpie MCP router]
  MCP[MCP stdio adapter]
  UseCase[Application use cases]
  Domain[Domain model]
  Magpie[Magpie HTTP adapter]
  OpenAI[OpenAI-compatible adapter]
  Volc[Volcengine adapter]
  Files[File audio adapter]

  Agent --> MCP
  MCP --> UseCase
  UseCase --> Domain
  UseCase --> Magpie
  UseCase --> OpenAI
  UseCase --> Volc
  UseCase --> Files
```

依赖规则：

```text
adapters -> application -> domain
adapters -> domain
application -/-> adapters
domain -/-> application/adapters
```

## 3. 领域层

### 3.1 实体与值对象

| 类型 | 职责 |
| --- | --- |
| `AudioFormat` | 格式、MIME、扩展名的合法映射 |
| `Voice` | 音色 id、显示名、语言、性别、标签 |
| `TtsModel` | 模型 id、显示名、音色集合、格式集合 |
| `TtsSource` | source id、类型、模型、默认模型/音色、默认格式 |
| `SynthesisRequest` | 文本、source/model/voice/format、speed、instructions、保存选项 |
| `SynthesisResult` | 音频字节、MIME、格式、元数据、可选文件路径 |
| `TtsError` | 错误码、消息、details |

### 3.2 领域规则

- 文本必须非空，长度不超过配置上限。
- 格式必须在模型或 source 的支持集合内。
- voice 必须属于所选模型或 source。
- source/model/voice 有明确默认值；无法确定时返回错误。
- 不允许把空音频、非音频 MIME 或超大音频交给上层。
- source 列表和错误信息不得包含 secret。

### 3.3 为什么配置驱动

Magpie 的 `/v1/models` 虽然会为部分对话模型返回 `modalities`，但当前
TTS 模型的该字段为 `null`，且没有统一的音色目录。因此领域层不尝试
“猜测所有 TTS 模型”，而是把配置作为权威目录；Magpie adapter 的模型
发现仅作为可选补充。

## 4. 应用层

### 4.1 端口

```ts
interface SourceCatalogPort {
  list(): Promise<TtsSource[]>
  get(id: string): Promise<TtsSource | undefined>
}

interface SpeechPort {
  readonly type: TtsSource["type"]
  synthesize(input: SpeechInput, signal?: AbortSignal): Promise<RawAudio>
  discoverVoices?(source: TtsSource, model: TtsModel, signal?: AbortSignal): Promise<Voice[]>
}

interface AudioStorePort {
  save(result: SynthesisResult, path?: string): Promise<string>
}
```

端口只使用领域类型。`SpeechPort` 由 adapter registry 按 `source.type`
选择。

### 4.2 用例

| 用例 | 输入 | 输出 |
| --- | --- | --- |
| `ListSources` | 无 | 脱敏 source 摘要 |
| `ListVoices` | source/model 可选 | 音色列表 + warning |
| `SynthesizeSpeech` | 请求 | `SynthesisResult` |

### 4.3 选择策略

```mermaid
flowchart TD
  A[请求 source] -->|有| B[取指定 source]
  A -->|无| C[取 defaultSource]
  B --> D[请求 model 或 source defaultModel]
  C --> D
  D --> E[请求 voice 或 model/source defaultVoice]
  E --> F[请求 format 或 model/source defaultFormat]
  F --> G[校验 text 与限制]
  G --> H[按 source.type 选 adapter]
  H --> I[调用 adapter]
  I --> J[校验音频 MIME/大小]
  J --> K{save?}
  K -->|是| L[AudioStore 落盘]
  K -->|否| M[仅返回 bytes]
```

## 5. 适配器层

### 5.1 入站：MCP stdio

- 使用 `@modelcontextprotocol/sdk` 的 `McpServer` + `StdioServerTransport`。
- 只注册三个工具：
  - `tts_list_sources`
  - `tts_list_voices`
  - `tts_synthesize`
- 工具返回：
  - 文本元数据 content；
  - 需要时附加 `{ type: "audio", data: base64, mimeType }`。
- 任何异常都转成 `isError: true` 的 MCP 结果，消息中只含安全信息。
- 不在 stdout 输出日志。

### 5.2 出站：Magpie

- 复用 Magpie 的集中 provider 管理。
- 请求 `POST /v1/audio/speech`，body 与 OpenAI speech API 一致。
- base URL 默认 `http://127.0.0.1:3425`。
- 可选 `GET /v1/models` 发现模型，再按配置 pattern 过滤。
- 认证：`Authorization: Bearer <gateway key>`；key 来自环境变量或配置引用。

### 5.3 出站：OpenAI-compatible

- 支持自定义 base URL、Bearer key、额外 headers。
- 支持可选 `/v1/audio/voices` 探测。
- 适配器只处理协议差异，不决定模型/音色默认值。

### 5.4 出站：Volcengine

- 输入：已解析的 `SpeechInput`、source endpoint、环境变量。
- 调用 `POST /api/v3/tts/create`，鉴权头为 `X-Api-Key`。
- 请求映射：
  - `text` → `text_prompt`；
  - `voiceId` 非 `default` → `references[0].speaker`；
  - `format` → `audio_config.format`（`opus` → `ogg_opus`）；
  - `speed` → `speech_rate`，范围 `[-50, 100]`；
  - `sampleRate` → `audio_config.sample_rate`。
- 响应是 JSON，`audio` 字段为 Base64；解码后才交给应用层。
- `opus` 映射到 `ogg_opus`，采样率固定 48000；按 Ogg 头部探测实际
  codec，Vorbis 返回 `audio/ogg`。
- 非 2xx、非零 `code`、缺少 `audio`、空音频都转为 `UPSTREAM_ERROR`。
- 火山限制的 3000 字符在适配器层先校验，失败为 `TEXT_TOO_LONG`。
- 音色目录来自配置；该协议没有稳定的公开音色列表接口，因此不做远端发现。

### 5.5 出站：文件存储

- 默认 `~/.cache/magpie-tts/audio`。
- 文件名：`<timestamp>-<source>-<hash>.<ext>`。
- 使用 `fs/promises`，测试时注入临时目录。
- 路径必须规范化，拒绝空路径。

### 5.6 适配器注册表

```ts
const registry = new SpeechAdapterRegistry([
  new MagpieSpeechAdapter(...),
  new OpenAICompatibleSpeechAdapter(...),
  new VolcengineSpeechAdapter(...),
]);
```

新增 AK/SK 厂商只需要：

1. 实现 `SpeechPort`；
2. 在组合根注册；
3. 在配置中使用新的 `type`。

领域层和应用层无需修改。

## 6. 配置与组合根

`cli.ts` 负责：

1. 解析 `--config` / 环境变量；
2. 读取并校验 JSON；
3. 创建 catalog、adapter registry、audio store、use cases；
4. 启动 MCP stdio server。

配置读取是 adapter，不进入领域层。领域层只接收已校验的 `AppConfig`。

## 7. 合成时序

```mermaid
sequenceDiagram
  participant A as Agent
  participant M as MCP adapter
  participant U as SynthesizeSpeech
  participant D as Domain
  participant T as Speech adapter
  participant F as Audio store

  A->>M: tts_synthesize
  M->>U: execute(request)
  U->>D: resolve defaults + validate
  D-->>U: normalized request
  U->>T: synthesize(input)
  T-->>U: audio bytes + mime
  U->>D: validate audio
  U->>F: save (optional)
  F-->>U: path
  U-->>M: SynthesisResult
  M-->>A: text metadata + audio content
```

## 8. 生命周期

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Starting: agent/tool call
  Starting --> Running: stdio connected
  Running --> Running: tool calls
  Running --> Stopped: idle timeout / session end
  Stopped --> [*]
```

- 直接给 agent：agent 启动 `npx -y magpie-tts-mcp` 子进程。
- 通过 Magpie：`magpie library mcp add` 注册为 command server；
  router 共享一份，空闲 `idle=` 秒后停止。
- 不在启动时预加载模型、音色或网络资源。

## 9. 错误映射

| 来源 | 领域错误 |
| --- | --- |
| 配置 JSON/schema | `CONFIG_INVALID` / `CONFIG_NOT_FOUND` |
| 找不到 source/model/voice | `SOURCE_NOT_FOUND` / `MODEL_NOT_FOUND` / `VOICE_NOT_FOUND` |
| 格式不在支持集合 | `FORMAT_NOT_SUPPORTED` |
| 缺少 key | `AUTH_MISSING` |
| 上游 4xx/5xx | `UPSTREAM_ERROR` |
| Abort/timeout | `TIMEOUT` |
| 空响应 | `AUDIO_EMPTY` |
| 超过大小限制 | `AUDIO_TOO_LARGE` |
| 文件写入失败 | `STORAGE_FAILED` |

MCP 层把领域错误序列化为：

```json
{
  "code": "VOICE_NOT_FOUND",
  "message": "voice zh_female_1 is not available for model doubao-tts",
  "details": { "source": "doubao", "model": "doubao-tts" }
}
```

## 10. 安全

- 配置中的 secret 只允许 `apiKeyEnv` 或 `apiKey`（本地文件）。
- 默认推荐环境变量。
- `tts_list_sources` 永不输出 key、headers、AK/SK。
- 日志只写 stderr，且对 header、query、token 做脱敏。
- 文件输出限制在配置目录或显式绝对路径。

## 11. 测试策略

| 层 | 测试 |
| --- | --- |
| domain | 纯单元测试，覆盖格式、默认值、校验、错误 |
| application | 用 fake ports 测试编排和选择策略 |
| adapters | 注入 mock `fetch` 和临时目录，测试请求/响应/错误 |
| MCP | 用 SDK client 或直接调用 handler 测工具 schema 与返回 |
| e2e | 启动 stdio 子进程，完成 initialize + tools/list + 一次合成 |

不使用真实 API key，不访问真实 provider。

## 12. 演进

- 新 TTS 协议：新增 `SpeechPort` adapter。
- HTTP transport：新增入站 adapter，不改用例。
- Magpie community Tools 插件：新增入站适配器或薄包装，复用用例。
- 音色缓存：新增 `VoiceCachePort` 实现。
