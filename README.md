# NanobrowserPlus

A privacy-first, power-user Chrome/Edge AI browser agent built for direct page modification, vision-guided coordinate clicking, shared-folder local skills and two-way Markdown conversation sync, rich theme customization, and prompt-cache efficiency—with **zero telemetry, zero analytics, and zero in-app nudges**.

## Core Capabilities

- **Two-Way Markdown Conversation Sync (with LLM Conflict Resolution)**:
  - Connect any local or cloud-synced folder (OneDrive, Google Drive, Dropbox, iCloud, or an Obsidian vault) under **Settings → Data → Conversation Sync**.
  - Sync select conversations via the Side Panel's cloud button (or Recent Tasks), or flip **Sync all conversations** to automatically sync every chat to `<folder>/conversations/<YYYY-MM-DD>-<slug>-<shortId>.md` with per-turn `Page: <url>` metadata.
  - **Desync** at any time to remove a conversation's `.md` file from the synced folder while keeping the conversation intact in browser storage.
  - **Cross-browser updates & LLM merge**: Checks timestamps when opening a chat from History and on every turn. When a synced `.md` file has newer external edits, a clickable **`Sync required`** pill appears next to the animated raining cloud icon to pull and chronologically merge changes (using a tool-less, boundary-wrapped LLM merge when histories diverge).
- **Local Skills Folder (Shared Parent Folder Support)**:
  - Connect the same root folder (or a separate folder) under **Settings → Memory → Skills Folder**; skills live cleanly under `<folder>/skills/` alongside `<folder>/conversations/`.
  - Scans `*.md` and nested `*/SKILL.md` files (with optional YAML frontmatter for `name` and `description`), caches them in `chrome.storage.local` for the background worker, exposes them via `/` slash commands and `save_skill`, and injects them into `<skills>...</skills>`.
- **Chrome DevTools & External MCP Integration**:
  - **Built-in DevTools (`eval` & `devtools` CDP)**: Opt-in toggle under **Settings → Permissions** exposing `Runtime.evaluate` and raw Chrome DevTools Protocol (`devtools`) commands to inspect and modify DOM, CSS, and page state on the active tab.
  - **External MCP Servers (Streamable HTTP)**: Connect Streamable HTTP JSON-RPC 2.0 MCP servers under **Settings → Permissions** with one-click tool discovery (`initialize` + `tools/list`), per-server toggles, and `mcp__<server>__<tool>` registration.
- **Vision Coordinate Clicking (`{x, y}`)**:
  - Coordinate-based clicking gated by the `vision` browser-control capability, using CDP `DOM.getNodeForLocation` hit-testing before `Input.dispatchMouseEvent` while preserving all secret/payment/confirmation safety gates.
- **Prompt-Cache-Friendly LLM Architecture (including AWS Bedrock)**:
  - Byte-for-byte stable system prompt and tool schema prefix with ephemeral per-turn page state at the tail.
  - **AWS Bedrock**: Attaches `cachePoint: { type: 'default' }` checkpoints with automatic fallback for models without cache-point support.
  - **Anthropic**: Enables `cacheControl: { type: 'ephemeral' }` on requests.
  - **OpenAI & Google Gemini**: Leverages automatic prefix caching.
- **Appearance & Theme Engine**:
  - Dedicated **Settings → Appearance** section with UI Language, segmented System/Light/Dark Theme toggle, Default/Strong Contrast, Font family, Font size (`12px`–`18px`), and separate **Light Theme** (`Default Light`, `Antigravity Light`, `Paper`, `Solarized Light`) and **Dark Theme** (`Default Dark`, `Everforest`, `Tokyo Night`, `Nord`, `Dracula`, `Solarized Dark`) presets plus custom Background, Foreground, and Accent `#RRGGBB` controls applied before first paint.
- **Zero Telemetry & Automated CI Exfiltration Guards**:
  - All telemetry, analytics, PostHog code, uninstall survey URLs, OpenRouter attribution headers, and UTM query tags have been completely removed.
  - Enforced on every push and PR via `scripts/check-no-telemetry.mjs`, custom Semgrep privacy rules (`.semgrep/privacy.yml`), CodeQL static analysis, and GitHub Dependency Review.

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
   git clone https://github.com/andrey-savov/nanobrowser-plus.git
   cd nanobrowser-plus
   pnpm install
   pnpm build
   ```
   This builds the unpacked MV3 Chrome/Edge extension into `dist/` (or run `pnpm zip` to create `dist-zip/nanobrowserplus-<version>.zip`).
3. **Load in Chrome or Edge**:
   - Open `chrome://extensions` (or `edge://extensions`).
   - Enable **Developer mode** (top right).
   - Click **Load unpacked** and select the `dist/` folder.
4. **Configure**:
   - Open **Settings → Appearance** to choose your theme preset, colors, contrast, font, and font size.
   - Open **Settings → Providers** to add your LLM provider(s).
   - Open **Settings → Permissions** to enable **Built-in Chrome DevTools** (`eval`/`devtools`) or add an **External MCP Server** URL.
   - Open **Settings → Memory** and **Settings → Data** to connect your local/cloud folder (using `<folder>/skills/` and `<folder>/conversations/`).

## Development & Verification

```bash
pnpm type-check                     # WXT typegen + TypeScript strict check
pnpm lint                           # ESLint with layer boundary rules
node scripts/check-no-telemetry.mjs # Zero-telemetry & fetch-allowlist check
pnpm test                           # Vitest unit test suite
pnpm build                          # Production MV3 build into dist/
```

## Origin & Attribution

NanobrowserPlus is an independent fork of [nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser) (Apache-2.0), which provides the underlying MV3 side-panel architecture, tab-group automation, CDP browser-control layer, multi-provider LLM client, context compaction, and voice input. All upstream Apache-2.0 licensing and attribution are preserved in [LICENSE](LICENSE).

Please report bugs, feature requests, and security issues for NanobrowserPlus in [andrey-savov/nanobrowser-plus](https://github.com/andrey-savov/nanobrowser-plus/issues), not upstream.
