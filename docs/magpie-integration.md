# 与 Magpie 集成

## 1. 三种入口

| 方式 | 适用 | 生命周期 |
| --- | --- | --- |
| Agent 直接配置 stdio | 单个 agent、本地开发 | agent 拉起，agent 关闭 |
| `magpie library mcp add` | 所有 agent 共用 | Magpie router 按需启动 |
| Claude plugin bundle | Library 的插件页面 | 随插件交给 agent |

## 2. 通过 Library 注册 MCP

```sh
magpie library mcp add tts-mcp idle=600 -- \
  node "$PWD/dist/cli.js" --config "$HOME/.config/tts-mcp/config.json"
```

`idle=600` 放在 `--` 之前，属于 Magpie 的 MCP 设置；`--` 之后的内容原样
传给 MCP 进程。

确认：

```sh
magpie library mcp show tts-mcp
magpie library mcp router on
```

router 开启后，Magpie 自己运行命令型 MCP，多 agent 共用一份。一次调用
把进程唤醒，空闲达到 `idle` 秒后停止。

## 3. 通过 Claude plugin 导入

```sh
npm run build
magpie library plugin import "$PWD"
```

`.mcp.json` 使用 `${CLAUDE_PLUGIN_ROOT}/dist/cli.js`，因此打包或从 Git
导入时必须包含 `dist/`。发布到 npm 时 `prepack` 会自动构建。

## 4. 工具命名差异

Magpie 自己的 `tools-*` 插件运行在 Magpie 进程里，工具聚合到
`/mcp/magpie/tools`，名称是 `<plugin>_<tool>`。

本项目是独立 MCP，工具名保持稳定的 `tts_*`：

- `tts_list_sources`
- `tts_list_voices`
- `tts_synthesize`

这样不依赖 Magpie 的 TTS 模型筛选，也能在 Magpie 之外单独使用。

## 5. 与上游 issue #8056 的关系

上游 issue 请求 Magpie 原生提供 TTS MCP。如果上游合并：

- 已接入 Magpie 的 provider 可以迁移到原生入口；
- 本项目的 `openai-compatible` 和后续 AK/SK adapter 仍适用于 Magpie
  未管理的服务；
- 领域层的 source/model/voice/format 选择和 MCP 工具契约可以保留。

## 6. Provider 模型清单

不同 provider 暴露的模型和音色不同，模型 id 使用 Magpie 的
`<provider>/<model>` 形式。请以本机 `/v1/models` 和实际订阅为准，把真实
清单保存在本地配置中，不要提交到公开仓库。
