# Privacy Policy for NanobrowserPlus

## Introduction

[NanobrowserPlus](https://github.com/andrey-savov/nanobrowser-plus) is an open-source AI web automation extension for Chrome and Edge (an independent fork of [nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser)). This Privacy Policy explains how it handles your data.

## Open source

NanobrowserPlus is licensed under the Apache License 2.0. All source code is public in our [GitHub repository](https://github.com/andrey-savov/nanobrowser-plus), and automated CI checks verify that no telemetry or unauthorized network calls exist.

## What stays in your browser

- NanobrowserPlus runs entirely in your browser. There is no NanobrowserPlus server, no account, and no uninstall survey.
- Your conversations, attachments, saved shortcuts, custom instructions, site settings, and appearance preferences stay local in your browser by default.
- **Optional local folder sync**:
  - If you connect a folder in **Settings → Memory**, local skill files are read from and saved to `<folder>/skills/` on your device.
  - If you connect a folder in **Settings → Data**, synced conversations are saved as readable Markdown (`.md`) files inside `<folder>/conversations/` on your device.
- Your logins and cookies never leave your browser through NanobrowserPlus.
- The values of password, payment-card, and one-time-code fields are masked before page text reaches the AI model.

## What is sent to NanobrowserPlus developers

Nothing. NanobrowserPlus contains zero telemetry, analytics, usage pings, attribution headers, or tracking links.

## What is sent to the providers and servers you choose

To work, NanobrowserPlus sends data directly from your browser only to the endpoints you explicitly configure:

- **Your model provider** (for example Anthropic, OpenAI, Google Gemini, AWS Bedrock, OpenRouter, or a local server such as Ollama or LM Studio): your messages, your attachments, loaded skills, the content of the tabs the agent works in (or synced Markdown text when resolving a sync merge conflict), and, for vision models, screenshots of those tabs.
- **Your voice model provider** (OpenAI or Google Gemini), only if you turn on voice input: the audio of each recording. Recordings are not stored.
- **Your MCP servers**, only if you add and enable an external MCP server URL in **Settings → Permissions**: JSON-RPC tool discovery and tool-call requests.

How third-party providers handle your data is governed by their own privacy policies. If you use a local model and local MCP server, nothing leaves your computer.

## API keys

- You provide your own API keys and credentials.
- Keys are stored locally in `chrome.storage.local` and are sent only to their configured provider.
- Keys are never included in conversation exports, synced Markdown files, or logs.

## Your control

- Delete any conversation at any time, or use **Settings → Data → Delete everything** to wipe all local browser data (which disconnects your sync folder first so files on disk are left untouched).
- Desync any conversation at any time to delete its `.md` file from `<folder>/conversations/` while keeping the conversation in your browser, or disconnect the sync folder completely.
- Uninstall the extension to remove all local browser storage.

## Changes & Contact

Changes to this policy are published in the [GitHub repository](https://github.com/andrey-savov/nanobrowser-plus). For questions or privacy concerns regarding NanobrowserPlus, please open an issue at [github.com/andrey-savov/nanobrowser-plus/issues](https://github.com/andrey-savov/nanobrowser-plus/issues).

Last updated: December 26, 2026
