# tts-mcp

[![Release](https://img.shields.io/github/v/release/lclalalalala/tts-mcp?display_name=tag&sort=semver)](https://github.com/lclalalalala/tts-mcp/releases)

一个按需启动的 stdio MCP 服务器，把 Magpie、OpenAI-compatible 和
火山引擎等 TTS provider 统一给所有 agent 使用。

它解决四件事：

- Magpie 等网关缺少面向 agent 的统一 TTS MCP；
- 模型列表不能可靠筛选 TTS 模型；
- 不是所有 TTS 服务都由 Magpie 管理，尤其是自有 API Key 的服务；
- agent 需要一个稳定的音色目录、默认选择和多种音频格式。

配置是模型、音色和格式的权威来源，不依赖上游的模型模态推断。

> 本项目的 GitHub 仓库名是 `tts-mcp`。npm registry 上的 `tts-mcp`
> 是另一个项目；本仓库未发布到 npm，`package.json` 已设为 `private`。

## 能力

- `tts_list_sources`：列出 source、模型、音色数量、格式和默认项；
- `tts_list_voices`：列出指定 source/model 的音色，支持远端音色探测；
- `tts_synthesize`：合成语音，返回 MCP 原生 `audio` content 和元数据；
- 支持 `mp3`、`wav`、`opus`、`aac`、`flac`、`pcm`；
- 支持火山引擎新版语音合成 HTTP API（`X-Api-Key` 单头鉴权）；
- 默认把音频写入 `~/.cache/tts-mcp/audio`，也可指定路径或关闭落盘；
- 启动时不访问网络；stdout 只用于 MCP JSON-RPC，日志走 stderr。

## 快速开始

要求 Node.js >= 22。

```sh
git clone https://github.com/lclalalalala/tts-mcp.git
cd tts-mcp
npm install
npm run build
cp examples/config.json ~/.config/tts-mcp/config.json
node dist/cli.js --validate-config
node dist/cli.js
```

### 从 GitHub Release 安装

推送 `v*` tag 会触发 GitHub Actions：运行测试、类型检查和构建，生成
`tts-mcp-<version>.tgz` 与 `SHA256SUMS`，并创建 GitHub Release。

```sh
npm install -g \
  https://github.com/lclalalalala/tts-mcp/releases/download/v0.2.0/tts-mcp-0.2.0.tgz
tts-mcp --version
```

MCP 配置中可以直接使用 `tts-mcp` 作为 command。

发布新版本：

```sh
npm version patch
git push --follow-tags
```

`npm version` 会更新 `package.json`、创建提交和 tag；tag 必须是
`v<package.json version>`，否则工作流会失败。

配置文件按以下顺序查找：

1. `--config <path>`
2. 环境变量 `TTS_MCP_CONFIG`
3. `~/.config/tts-mcp/config.json`

配置中的路径支持 `~` 和 `${ENV_NAME}`。密钥建议只写 `apiKeyEnv`，不要写进
配置文件。

完整示例见 [examples/config.json](examples/config.json)，最小示例见
[examples/config.minimal.json](examples/config.minimal.json)。

## 配置

```json
{
  "magpie": {
    "baseUrl": "http://127.0.0.1:3425",
    "apiKeyEnv": "MAGPIE_API_KEY"
  },
  "outputDir": "~/.cache/tts-mcp/audio",
  "defaultSource": "magpie",
  "sources": [
    {
      "id": "magpie",
      "type": "magpie",
      "defaultModel": "openai/gpt-4o-mini-tts",
      "models": [
        {
          "id": "openai/gpt-4o-mini-tts",
          "voices": ["alloy", "coral", { "id": "sage", "label": "Sage" }],
          "formats": ["mp3", "wav"],
          "defaultVoice": "alloy",
          "defaultFormat": "mp3"
        }
      ]
    },
    {
      "id": "doubao",
      "type": "openai-compatible",
      "baseUrl": "https://tts.example.com/v1",
      "apiKeyEnv": "DOUBAO_TTS_API_KEY",
      "voiceDiscovery": true,
      "models": [
        {
          "id": "doubao-tts",
          "voices": ["zh_female_1"],
          "formats": ["mp3", "wav"],
          "defaultVoice": "zh_female_1",
          "defaultFormat": "wav"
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
          "voices": [
            { "id": "default", "label": "Service default voice" },
            { "id": "zh_female_vv_uranus_bigtts", "label": "Vivi 2.0" }
          ],
          "formats": ["mp3", "wav", "pcm", "opus"],
          "defaultVoice": "default",
          "defaultFormat": "mp3"
        }
      ]
    }
  ],
  "limits": {
    "maxTextChars": 16000,
    "maxAudioBytes": 33554432,
    "timeoutMs": 60000,
    "defaultSave": true
  }
}
```

字段说明：

| 字段 | 说明 |
| --- | --- |
| `magpie.baseUrl` | Magpie 网关地址，默认 `http://127.0.0.1:3425` |
| `magpie.apiKey` / `apiKeyEnv` | Magpie gateway key；loopback 通常不需要 |
| `outputDir` | 默认输出目录，默认 `~/.cache/tts-mcp/audio` |
| `limits` | 文本长度、音频大小、超时、默认是否落盘 |
| `defaultSource` | 未指定 source 时使用；只有一个 source 时自动选中 |
| `sources[].type` | `magpie`、`openai-compatible` 或 `volcengine` |
| `sources[].baseUrl` | `openai-compatible` 必填；`volcengine` 默认 `https://openspeech.bytedance.com` |
| `sources[].headers` | 额外请求头，值支持 `${ENV}` |
| `sources[].voiceDiscovery` | `openai-compatible` 是否探测 `/audio/voices` |
| `sources[].resourceId` | 火山 `X-Api-Resource-Id`，可选；按控制台开通的资源填写 |
| `sources[].sampleRate` | 火山输出采样率，可选；默认按格式取 44100/40000/48000 |
| `models[].voices` | 字符串或对象；对象支持 `label`、`language`、`gender`、`tags` |
| `models[].formats` | 该模型支持的格式；为空时继承 source |
| `defaultModel` / `defaultVoice` / `defaultFormat` | source 和 model 都可声明，model 优先 |

选择顺序：请求显式参数 → model 默认 → source 默认 → 唯一候选 →
无法确定时返回结构化错误，不猜测。

### 火山引擎

`volcengine` source 调用 `POST https://openspeech.bytedance.com/api/v3/tts/create`：

- 鉴权使用 `X-Api-Key`，密钥通过 `apiKeyEnv` 提供，不写进配置文件；
- 支持 `mp3`、`wav`、`pcm`、`opus`；`opus` 在请求中映射为 `ogg_opus`；
- `voices` 中的 `default` 表示不指定 speaker，使用服务的默认音色；
- 其他 voice id 会作为 `references[0].speaker` 发送；
- voice id 使用火山官方音色列表中的 Speaker ID，例如
  `zh_female_vv_uranus_bigtts`；
- `speed` 按 `(speed - 1) * 100` 映射到 API 的 `speech_rate`，范围
  `[-50, 100]`；
- 单次 `text` 最多 3000 字符，超出时返回 `TEXT_TOO_LONG`。
- `opus` 请求会映射为 `ogg_opus`；实测服务返回 Ogg/Vorbis 容器，因此
  MIME 会按内容探测为 `audio/ogg`，而不是 `audio/opus`。

如果返回 HTTP 403 或 `requested resource not granted`，说明 API Key
尚未开通对应资源。需要先在火山控制台开通语音合成服务，并确认
`resourceId` 与控制台资源一致。

真实服务测试结果见
[docs/real-service-tests.md](docs/real-service-tests.md)。

## MCP 工具

### `tts_list_sources`

无参数。返回 source、类型、是否默认、模型、格式和音色数量。不会返回
URL 里的密钥、API Key 或 header 明文。

### `tts_list_voices`

参数：

- `source`：可选；
- `model`：可选。

返回 voice id、label、语言、性别、标签、默认音色、格式和 warning。
远端音色探测失败时保留静态配置，并把 warning 放在结果里，不阻断列表。

### `tts_synthesize`

参数：

- `text`：必填；
- `source` / `model` / `voice` / `format`：可选；
- `speed` / `instructions`：可选；
- `save`：可选，默认 `true`；
- `path`：可选，输出文件或目录。

返回一个文本元数据 content 和一个 MCP `audio` content。失败时返回
`isError: true` 和结构化错误，不返回半截音频。

## 接入 Agent

普通 MCP 客户端使用 stdio：

```json
{
  "mcpServers": {
    "tts-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/tts-mcp/dist/cli.js"]
    }
  }
}
```

通过 Magpie Library 托管，让 router 按需启动并在空闲后回收：

```sh
magpie library mcp add tts-mcp idle=600 -- \
  node "$PWD/dist/cli.js" --config "$HOME/.config/tts-mcp/config.json"
magpie library mcp show tts-mcp
```

`idle=600` 表示 10 分钟无调用后停止；下次调用自动重启。也可以设为
`never` 保持常驻。

## 插件与 Magpie Library

本仓库同时是一个 Claude plugin bundle：

- `.claude-plugin/plugin.json`：插件清单；
- `.mcp.json`：声明 `tts-mcp` MCP server；
- `dist/cli.js`：插件启动的 MCP 入口。

先在仓库内构建，再导入 Magpie Library：

```sh
npm run build
magpie library plugin import "$PWD"
```

Magpie 的 `tools-*` 插件会被聚合到 `/mcp/magpie/tools`；本项目选择独立
MCP，是为了绕开 Magpie 当前缺少 TTS 模型筛选的问题，并让 AK/SK 直连
adapter 后续可以独立扩展。两者对 agent 的调用方式是等价的。

更多说明见 [docs/magpie-integration.md](docs/magpie-integration.md)。

## 生命周期

- 只有 stdio transport，不监听端口；
- 冷启动只读配置和本地文件，不访问网络；
- 由 agent 直接拉起，进程随 agent 关闭；
- 由 Magpie MCP router 托管时，多 agent 共用一份，空闲后停止；
- 音频落盘是可选副作用，`save: false` 时完全不写文件。

## 开发

```sh
npm test          # 领域、应用、适配器、协议和 e2e
npm run typecheck
npm run build
```

分层结构：

```text
src/domain/        纯领域规则
src/application/   用例、端口、选择策略
src/adapters/      config、tts、storage、mcp
src/cli.ts         组合根
```

详见 [docs/architecture.md](docs/architecture.md)。

## 当前限制

- 火山引擎 adapter 目前只支持新版控制台的 `X-Api-Key` 单头鉴权；
  旧版 `X-Api-App-Id` + `X-Api-Access-Key` 双头鉴权尚未实现；
- 火山音色目录来自配置，不做远端音色发现；
- DashScope 等厂商自有 AK/SK 签名协议通过新增 `SpeechPort` adapter
  接入，领域层和应用层不需要改动；
- 上游 Magpie 的原生 TTS MCP 仍可关注
  [issue #8056](https://github.com/yetone/magpie/issues/8056)。

## License

[MIT](LICENSE)
