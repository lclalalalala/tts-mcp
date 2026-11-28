# magpie-tts-mcp 需求文档

> 状态：v0.2 需求基线
> 日期：2026-11-28

## 1. 背景

Magpie 已经把多家模型 provider 集中到一个本地网关，并提供了
`POST /v1/audio/speech`。但它目前没有：

- 面向 agent 的 TTS MCP 服务器；
- 可筛选的 TTS 模型目录；
- 统一的音色目录；
- 对 Magpie 尚未接入的 TTS 服务（尤其是 AK/SK 鉴权服务）的扩展入口。

因此本项目提供一个独立的、按需启动的 MCP 服务器，把 Magpie 已管理的
TTS 能力和外部 TTS 服务统一成一组稳定工具，供所有 agent 使用。

## 2. 产品目标

1. 一个 MCP 入口调用所有已配置的 TTS 能力。
2. Magpie 已接入的 provider 直接复用 Magpie 网关，不重复保存模型密钥。
3. Magpie 未接入的服务可通过直连 adapter 接入，支持 API Key、AK/SK
   等不同鉴权方式。
4. 由配置文件明确声明哪些模型是 TTS 模型、有哪些音色、支持哪些格式，
   不依赖 Magpie 当前对 TTS 不可靠的模型模态筛选。
5. 不常驻后台。使用 stdio transport，由 agent 或 Magpie MCP router
   按需启动，空闲后退出。

## 3. 非目标

当前版本不包含：

- 图形化配置界面；
- HTTP/SSE/Streamable HTTP transport；
- 声音克隆、声音训练和音色资产管理；
- 多用户、远程鉴权和服务端配额；
- 自动发现所有 provider 的 TTS 模型；
- 对所有厂商 API 一次性完成适配。

以上能力可以后续通过 adapter 或独立入口增加，不改变核心领域模型。

## 4. 用户与使用场景

### 4.1 主要用户

- 使用 Magpie 管理模型 provider 的开发者；
- 使用 Claude Code、Codex、OpenCode 等 agent 的本地用户；
- 需要把自建 TTS API 暴露给 agent 的团队。

### 4.2 典型场景

1. 用户说“把这段文字用豆包女声读出来”，agent 选择 `doubao` source
   和对应 voice，生成 mp3 文件。
2. 用户说“列出当前可用的 TTS 模型”，agent 获取 Magpie 和直连服务的
   模型、音色、格式。
3. 用户指定“用 OpenAI 兼容接口生成 wav”，agent 直接调用配置好的
   第三方 TTS 服务。
4. 用户把本 MCP 注册到 Magpie Library，所有 agent 通过 MCP router
   共用同一份按需启动的服务。

## 5. 范围与能力

### 5.1 支持的 source 类型

| 类型 | 说明 | 鉴权 |
| --- | --- | --- |
| `magpie` | 通过本地 Magpie 网关的 `/v1/audio/speech` 调用 | Magpie gateway key 或 loopback |
| `openai-compatible` | 任意 OpenAI 兼容 `/v1/audio/speech` 服务 | Bearer API key |
| `volcengine` | 火山引擎新版音频生成 HTTP API | `X-Api-Key` |

### 5.2 后续 adapter

- `volcengine-aksk`：火山引擎旧版 `X-Api-App-Id` + `X-Api-Access-Key`；
- `dashscope`：阿里云 DashScope；
- `azure-speech`；
- `elevenlabs`；
- 其他厂商自有协议。

adapter 接口必须允许这些实现无侵入加入。

### 5.3 模型与音色

- 配置中的 `models` 是 TTS 模型的权威来源。
- 每个模型可以声明自己的音色和格式集合；未声明时继承 source 级配置。
- `voices` 支持静态配置；adapter 可以在运行时补充远端音色。
- 选择优先级：
  1. 请求显式指定的 source/model/voice；
  2. source 的默认 model/voice；
  3. 全局默认 source；
  4. 无法确定时返回结构化错误，不猜测。

### 5.4 音频格式

至少支持：

| 格式 | MIME |
| --- | --- |
| `mp3` | `audio/mpeg` |
| `wav` | `audio/wav` |
| `opus` | `audio/opus` |
| `aac` | `audio/aac` |
| `flac` | `audio/flac` |
| `pcm` | `audio/pcm` |

- 请求的格式必须在 source/model 支持集合内。
- adapter 返回未知或缺失 Content-Type 时，按请求格式推断。
- 返回 MCP 原生 `audio` content，同时可落盘。
- 火山引擎只支持 `mp3`、`wav`、`pcm`、`opus`；配置校验阶段拒绝其他格式。

### 5.5 生命周期

- 只提供 `stdio` transport。
- 不在启动时访问网络；只读取配置和本地文件。
- 支持被 agent 直接拉起，也支持通过 Magpie MCP router 托管：
  - router 内只运行一份；
  - 空闲后停止；
  - 下次调用自动重启。
- stdout 只用于 MCP JSON-RPC；日志写 stderr。

## 6. 功能需求

### FR-1 配置加载

- 支持 `--config <path>`。
- 支持环境变量 `MAGPIE_TTS_CONFIG`。
- 默认查找 `~/.config/magpie-tts/config.json`。
- 支持 `~` 和环境变量展开。
- 配置缺失时给出明确错误和示例路径。
- 配置文件格式错误时给出字段路径和原因。

### FR-2 source 目录

- `tts_list_sources` 返回：
  - source id、类型、显示名、是否默认；
  - 模型列表、默认模型；
  - 支持格式；
  - 音色数量或音色列表摘要；
  - 不返回 API key、AK/SK 或 header 明文。

### FR-3 音色目录

- `tts_list_voices` 接受可选 `source`、`model`。
- 返回 voice id、显示名、语言、性别、标签。
- 支持 source 级和 model 级音色覆盖。
- 远端音色探测失败时，回退到静态配置并返回 warning，不阻断列表。

### FR-4 语音合成

- `tts_synthesize` 接受：
  - `text`：必填；
  - `source`：可选；
  - `model`：可选；
  - `voice`：可选；
  - `format`：可选，默认 source 默认格式；
  - `speed`：可选；
  - `instructions`：可选；
  - `save`：可选，默认 `true`；
  - `path`：可选，自定义输出路径。
- 返回：
  - MCP `audio` content；
  - 文本元数据：source/model/voice/format/mimeType/bytes/filePath；
  - 失败时返回结构化错误，不返回半截音频。

### FR-5 Magpie adapter

- 从配置读取 Magpie base URL，默认 `http://127.0.0.1:3425`。
- 从配置或环境变量读取 gateway key。
- 调用 `POST /v1/audio/speech`。
- 请求体使用 OpenAI speech 格式。
- 二进制响应按 Content-Type 返回。
- 非 2xx 响应读取错误正文并转换为领域错误。
- 支持可选模型发现：调用 `GET /v1/models` 后按配置 pattern 过滤；
  失败时保留静态模型列表。

### FR-6 OpenAI-compatible adapter

- 支持自定义 base URL、API key、额外 header。
- 调用 `POST /v1/audio/speech`。
- 支持配置 `/v1/audio/voices` 探测；探测失败不影响合成。
- 允许同一服务配置多个模型和音色。

### FR-7 火山引擎 adapter

- 调用 `POST /api/v3/tts/create`。
- 使用 `X-Api-Key` 单头鉴权，密钥只从环境变量或本地配置读取。
- 请求体使用 `model`、`text_prompt`、`audio_config`、可选 `references`。
- `default` voice 不发送 `references`；其他 voice id 作为
  `references[0].speaker`。
- `opus` 映射为 `ogg_opus`；默认采样率按格式取
  `mp3=44100`、`wav/pcm=40000`、`opus=48000`。
- `opus` 实际返回 Ogg 容器；若内容为 Vorbis，MIME 返回 `audio/ogg`。
- `speed` 按 `(speed - 1) * 100` 映射到 `speech_rate`，限制在 `[-50, 100]`。
- 文本上限 3000 字符。
- 响应中的 Base64 `audio` 解码为二进制；HTTP 非 2xx 或非零 `code`
  转为 `UPSTREAM_ERROR`。
- `resourceId` 作为可选 `X-Api-Resource-Id`；资源未开通时保留上游
  `status` 和错误正文供排查。

### FR-8 文件存储

- 默认目录：`~/.cache/magpie-tts/audio`。
- 文件名包含时间、source、短哈希，扩展名由格式决定。
- 目录不存在时自动创建。
- 只允许写入配置指定目录或用户显式传入的路径。
- 返回绝对路径。

### FR-9 MCP 工具

暴露三个工具：

1. `tts_list_sources`
2. `tts_list_voices`
3. `tts_synthesize`

工具名和参数必须有稳定 JSON Schema；描述面向模型，简洁说明何时使用。

### FR-10 CLI

- `magpie-tts-mcp` 默认启动 stdio MCP。
- `--config <path>` 指定配置。
- `--validate-config` 验证配置并输出摘要，不启动 MCP。
- `--version` 输出版本。

## 7. 配置文件草案

```json
{
  "magpie": {
    "baseUrl": "http://127.0.0.1:3425",
    "apiKeyEnv": "MAGPIE_API_KEY"
  },
  "outputDir": "~/.cache/magpie-tts/audio",
  "limits": {
    "maxTextChars": 16000,
    "maxAudioBytes": 33554432,
    "timeoutMs": 60000
  },
  "defaultSource": "magpie",
  "sources": [
    {
      "id": "magpie",
      "type": "magpie",
      "label": "Magpie 已接入的 TTS",
      "defaultModel": "openai/gpt-4o-mini-tts",
      "models": [
        {
          "id": "openai/gpt-4o-mini-tts",
          "label": "OpenAI TTS",
          "voices": ["alloy", "coral", "sage"],
          "formats": ["mp3", "opus", "aac", "flac", "wav", "pcm"]
        }
      ]
    },
    {
      "id": "doubao",
      "type": "openai-compatible",
      "label": "豆包 TTS",
      "baseUrl": "https://example.invalid/v1",
      "apiKeyEnv": "DOUBAO_TTS_API_KEY",
      "defaultModel": "doubao-tts",
      "models": [
        {
          "id": "doubao-tts",
          "voices": ["zh_female_1", "zh_male_1"],
          "formats": ["mp3", "wav"]
        }
      ]
    },
    {
      "id": "volcengine",
      "type": "volcengine",
      "apiKeyEnv": "VOLCENGINE_TTS_API_KEY",
      "resourceId": "volc.service_type.10074",
      "sampleRate": 24000,
      "defaultModel": "seed-audio-1.0",
      "models": [
        {
          "id": "seed-audio-1.0",
          "voices": ["default", "zh_female_vv_uranus_bigtts"],
          "formats": ["mp3", "wav", "pcm", "opus"],
          "defaultVoice": "default",
          "defaultFormat": "mp3"
        }
      ]
    }
  ]
}
```

## 8. 错误模型

领域错误至少包含：

- `CONFIG_INVALID`
- `CONFIG_NOT_FOUND`
- `SOURCE_NOT_FOUND`
- `MODEL_NOT_FOUND`
- `VOICE_NOT_FOUND`
- `FORMAT_NOT_SUPPORTED`
- `TEXT_TOO_LONG`
- `AUTH_MISSING`
- `UPSTREAM_ERROR`
- `TIMEOUT`
- `AUDIO_TOO_LARGE`
- `AUDIO_EMPTY`
- `STORAGE_FAILED`

每个错误包含 `code`、`message`、可选 `details`；不得包含密钥。

## 9. 非功能需求

- **启动**：冷启动不访问网络，目标 < 1 秒（不含 node 启动）。
- **安全**：配置可引用环境变量；日志和 MCP 返回不泄露 secret。
- **可测试性**：adapter 通过注入 `fetch` 和文件系统接口测试，不打真实 API。
- **跨平台**：macOS、Linux、Windows；路径处理使用 Node API。
- **依赖**：运行时依赖保持最少，优先 Node 内置能力。
- **可观测性**：stderr 结构化日志；stdout 保留给 MCP。

## 10. 验收标准

1. `npm test` 全部通过。
2. `npm run typecheck` 通过。
3. `npm run build` 产出可执行的 `dist/cli.js`。
4. MCP 客户端能列出三个工具。
5. 模拟 Magpie 服务能成功返回 mp3 音频。
6. 模拟 OpenAI-compatible 服务能成功返回 wav 音频。
7. 配置错误、缺少音色、上游 4xx/5xx、超时、超大音频均有测试。
8. `tts_list_sources` 不泄露配置中的 secret。
9. 文档包含 Magpie Library 注册和按需启动说明。
10. 火山引擎 adapter 的请求映射、Base64 解码、错误码和缺少密钥均有测试。
11. 使用真实火山 API Key 时，能够区分鉴权/资源未开通和参数错误。

## 11. 后续迭代

- v0.2：火山引擎 v3 单头鉴权 adapter（已完成）、更多厂商协议、HTTP transport；
- v0.3：Magpie community Tools 插件包装；
- v0.4：音色缓存、并发控制、批量合成；
- v1.0：稳定配置 schema 和迁移工具。
