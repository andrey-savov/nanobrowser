# Nanobrowser (Power-User Fork)

A privacy-first, power-user Chrome/Edge AI browser agent built for direct page modification, vision-guided coordinate clicking, cloud-synced local skills, and prompt-cache efficiency—with zero in-app nudges or telemetry in local builds.

## Core Capabilities

- **Chrome DevTools & External MCP Integration**:
  - **Built-in DevTools (`eval` & `devtools` CDP)**: Opt-in toggle under **Settings → Permissions** that exposes `Runtime.evaluate` and raw Chrome DevTools Protocol (`devtools`) commands to the agent so it can inspect and modify DOM, CSS, and page state directly on the active tab.
  - **External MCP Servers (Streamable HTTP)**: Connect any Streamable HTTP JSON-RPC 2.0 MCP server (such as a local `chrome-devtools-mcp` bridge) under **Settings → Permissions**. Supports one-click tool discovery (`initialize` + `tools/list`), enable/disable per server, and automatic `mcp__<server>__<tool>` registration in the agent loop.
- **Vision Coordinate Clicking (`{x, y}`)**:
  - Full coordinate-based clicking gated by the `vision` browser-control capability (enabled by default in agent sessions).
  - Uses CDP `DOM.getNodeForLocation` hit-testing before dispatching `Input.dispatchMouseEvent` at the exact requested `{x, y}` viewport coordinates, preserving all safety gates (secret fields, payment/grant handovers, and sensitive-action confirmations).
- **Local Skills Folder (OneDrive / Google Drive Compatible)**:
  - Pick any local folder under **Settings → Memory → Skills Folder** via the File System Access API (`showDirectoryPicker`), including cloud-synced folders like OneDrive or Google Drive.
  - Scans root `*.md` and nested `*/SKILL.md` files (with optional YAML frontmatter for `name` and `description`), persists the directory handle in IndexedDB, caches synced skills in `chrome.storage.local` for the background service worker, and injects their manifests into every session's system prompt inside `<skills>...</skills>`.
- **Prompt-Cache-Friendly LLM Architecture (including AWS Bedrock)**:
  - Static system prompt (including skills), static tool schemas, and an ephemeral per-turn page-state tail keep the prompt prefix byte-for-byte stable across turns.
  - **AWS Bedrock**: Automatically attaches `cachePoint: { type: 'default' }` checkpoints to the system prompt and the penultimate conversation message on Bedrock Converse requests, with seamless fallback for Bedrock models that do not support `cachePoint`.
  - **Anthropic**: Enables `cacheControl: { type: 'ephemeral' }` on every request.
  - **OpenAI & Google Gemini**: Benefits from automatic implicit prefix caching.
- **Configurable Appearance**:
  - Customize the **Font** (`System default`, `Sans-serif`, `Serif`, `Monospace`) and **Background color** (any `#rrggbb` hex with one-click reset) under **Settings → General → Appearance**, applied before first paint across the side panel and settings.
- **Zero In-App Nudges & Local-First Privacy**:
  - Removed rating prompts (`RatingCard`) and "What's new" release banners (`WhatsNewCard`).
  - Local builds compile with PostHog telemetry disabled. API keys stay in `chrome.storage.local` and are sent only to your configured provider.

## Supported LLM Providers

| Kind | Providers |
| --- | --- |
| Cloud | Anthropic, OpenAI, Google Gemini, AWS Bedrock, OpenRouter, xAI Grok, DeepSeek, Mistral, and any OpenAI-compatible endpoint |
| Local | Ollama, LM Studio, llama.cpp, vLLM, and any local OpenAI-compatible server |

## Safety & Permission Model

| Action | Ask mode (default) | Auto mode |
| --- | --- | --- |
| Read pages, click, scroll, move between tabs | Goes ahead | Goes ahead |
| Submit, send, delete, upload | Asks you first | Goes ahead |
| Pay, enter a password/OTP, grant access | Hands the step to you | Hands the step to you |
| Built-in `eval` / `devtools` CDP & external MCP | Opt-in in Settings → Permissions | Opt-in in Settings → Permissions |

Per-site rules (**Allow**, **Ask**, **Block**) can be configured under **Settings → Permissions**.

## Build & Install from Source

1. **Prerequisites**: [Node.js](https://nodejs.org/) `>=24.22.1` and [pnpm](https://pnpm.io/installation) `^10.34.7`.
2. **Clone and build**:
   ```bash
   git clone https://github.com/andrey-savov/nanobrowser.git
   cd nanobrowser
   pnpm install
   pnpm build
   ```
   This builds the unpacked MV3 Chrome/Edge extension into `dist/`.
3. **Load in Chrome or Edge**:
   - Open `chrome://extensions` (or `edge://extensions`).
   - Enable **Developer mode** (top right).
   - Click **Load unpacked** and select the `dist/` folder.
4. **Configure**:
   - Open **Settings → Providers** to add your LLM provider(s).
   - Open **Settings → Permissions** to enable **Built-in Chrome DevTools** (`eval`/`devtools`) or add an **External MCP Server** URL.
   - Open **Settings → Memory → Skills Folder** to connect a local or OneDrive/Google Drive skills folder.
   - Open **Settings → General → Appearance** to customize theme, font, and background color.

## Development & Verification

```bash
pnpm type-check   # WXT typegen + TypeScript strict check
pnpm lint         # ESLint with layer boundary rules
pnpm test         # Vitest unit test suite
pnpm build        # Production MV3 build into dist/
```

## Origin & History

This repository is a fork of [nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser) (Apache-2.0), which provides the underlying MV3 side-panel chat UI, tab-group automation, CDP browser-control layer, multi-provider LLM client, context compaction, and voice input. All upstream Apache-2.0 licensing and attribution are preserved in [LICENSE](LICENSE).
