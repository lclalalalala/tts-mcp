# 真实服务测试记录

> 日期：2026-11-28
> 环境：macOS，Node.js 22，Magpie 运行在 `127.0.0.1:3425`

本轮通过真实 stdio MCP 客户端调用 `tts_synthesize`，并检查落盘文件。
测试用的是临时配置和临时输出目录，API Key 只通过环境变量传入，没有写入
仓库。

## 1. 火山引擎

接口：`POST https://openspeech.bytedance.com/api/v3/tts/create`

| 请求 | 结果 |
| --- | --- |
| `format=mp3`，默认音色 | 200，约 39 KB，ID3/MPEG layer III |
| `format=wav`，默认音色 | 200，约 430 KB，RIFF/WAVE PCM 16-bit 24 kHz |
| `format=opus`，默认音色 | 200，约 35 KB，Ogg 容器（实测为 Vorbis 48 kHz） |
| `format=mp3`，`zh_female_vv_uranus_bigtts` | 200，约 42 KB |

`ogg_opus` 的返回内容实际是 Ogg/Vorbis。适配器会探测容器内容并返回
`audio/ogg`；保存的文件扩展名仍由请求格式 `opus` 决定。

指定音色测试证明 `voice` → `references[0].speaker` 链路可用。

## 2. 资源授权

同一天更早的探测曾返回：

```json
{
  "code": 45000030,
  "message": "[resource_id=volc.service_type.10074] requested resource not granted"
}
```

后续使用同一 API Key 和资源 ID 的请求成功，说明该错误代表控制台侧的
资源开通状态，而不是请求格式错误。生产使用时仍需确认 API Key 已开通
对应语音合成资源。
