# AI Assistant Chrome Extension 🚀

Welcome to **AI Assistant** — a private, customizable, multi-model AI companion built directly into your Chrome browser (Side Panel, Full-Page App, Popup, and AI Debate / Council workspace).

---

## ✨ Features

### 1. 🤖 Bring Your Own AI (Cloud & Local Models)
Connect any OpenAI-compatible or Anthropic-compatible provider (OpenAI, Anthropic, OpenRouter, Venice AI, Groq, etc.) as well as local servers (Ollama, LM Studio, and Apple Silicon **MLX**).
* **How to use:** Open **Options → Models** to add, reorder, or customize models (endpoint, context size, max tokens, thinking support, and encrypted API key).

### 2. 🍎 Local Apple Silicon MLX Support
Run local models offline on Apple Silicon Macs using the bundled memory-safe launcher scripts (`start-mlx-server.sh`, `mlx_server_runner.py`, and one-click `.command` launchers):
* `Start-MLX-Thinking.command` — Qwen3 4B Thinking
* `Start-MLX-Instruct.command` — Qwen3 4B Instruct
* `Start-MLX-Gemma2.command` — Google Gemma 2 2B
* `Start-MLX-Llama3B.command` — Llama 3.2 3B
* `Start-MLX-Qwen1.5B.command` — Qwen 2.5 1.5B
* `Start-MLX-LFM.command` — LFM 2.5 1.2B
* `Stop-MLX.command` — Stop the local MLX server

### 3. ⚡ Autonomous ReAct Browser Agent
Activate Agent mode via the header toggle or by prefixing a message with `/agent <task>`.
* Available browser tools (`src/agent/agent-engine.js`):
  * `read_active_tab()` — inspects active webpage content and selection
  * `search_web(query)` — performs live internet queries
  * `list_open_tabs()` / `read_tab_by_id()` — reads across open browser tabs
  * `calculate(expression)` — evaluates mathematical expressions
* Displays real-time **Thought → Action → Observation** step cards in the chat UI.

### 4. 🌐 Universal Live Web Search Grounding (RAG) & Citations
Toggle Web Search ON for any model (cloud or local). Fetches real-time web context and renders clickable citation cards below the response.

### 5. ⌨️ Interactive Slash Menu (`/`) & Command Palette (`Cmd+K` / `Ctrl+K`)
* Type `/` in the prompt box to open the floating Slash Menu (`/agent`, `/search`, `/summarize`, `/explain`, `/fix`, `/translate`, `/code`, `/export`, `/clear`).
* Press `Cmd+K` (or `Ctrl+K`) to open the Command Palette for quick actions and mode switching.

### 6. 🎨 Syntax Highlighting & Math Rendering
* Code blocks render with language badges, syntax highlighting, and one-click copy buttons.
* Mathematical formulas render cleanly in inline (`$...$`) and block (`$$...$$`) notation.

### 7. 🗣️ AI Debate & Council Mode
* **Debate Mode (`debate.html`):** Configure an AI Host and two AI debaters on any topic and watch structured multi-round arguments.
* **Council Mode:** Assemble multiple AI models with a Chairman to synthesize perspectives into a final answer.

### 8. 🎙️ Voice Typing & Text-to-Speech (TTS)
* **Voice Typing:** Dictate prompts directly into the chat input.
* **Read Aloud:** Play AI responses using configurable TTS models (with a dedicated popup audio player).

### 9. 📺 YouTube Video & PDF Page Analysis
* Automatically extracts YouTube video transcripts (`src/services/tab-service.js`) and PDF text (`offscreen.html` + `pdf.js`) so you can summarize or ask questions about the active tab.

### 10. 🖱️ Quick Right-Click Actions (Context Menu)
Highlight text on any webpage and right-click to explain, translate, rewrite, or summarize it in the side panel.

### 11. 💾 Local Chat History & Encrypted Export/Import
* Automatically saves up to 100 conversations locally (`history.html`).
* Export and import models, prompts, and TTS configs from **Options** with AES-256-GCM encrypted API keys.

---

## 🏗️ Project Architecture

```text
Antigravity - Github Version/
├── manifest.json            # Chrome Extension Manifest V3
├── background.js            # ES-module service worker
├── config.js                # Shared constants (including Config.DEBUG)
├── app.html / app.js        # Full-page chat UI
├── sidepanel.html / .js     # Side panel chat UI
├── popup.html / popup.js    # Quick popup launcher
├── options.html / .js       # Settings, models, prompts, TTS, activity log
├── history.html / .js       # Saved chat history viewer
├── debate.html / debate-*.js# Multi-AI Debate workspace
├── offscreen.html / .js     # Offscreen PDF text extraction
├── chat-shared.js           # Shared chat UI & rendering engine
├── src/
│   ├── agent/agent-engine.js    # ReAct browser agent & tool execution
│   ├── core/crypto.js           # Service-worker crypto session helpers
│   ├── services/
│   │   ├── llm-provider.js      # LLM API transport & adapters
│   │   ├── stream-service.js    # Active stream registry & cancellation
│   │   ├── tab-service.js       # Active tab, multi-tab & YouTube extraction
│   │   └── web-search.js        # Live web search grounding
│   └── ui/
│       ├── command-palette.js   # Cmd+K / Ctrl+K command palette
│       └── slash-menu.js        # Floating `/` command menu
├── styles/                  # Modular CSS (tokens, base, components, views)
└── Start-MLX-*.command      # Apple Silicon local MLX server launchers
```

---

## 🔒 Privacy & Security First

* **No Central Server:** Requests go directly from your browser to the AI providers you configure.
* **Master Password Vault:** API keys are encrypted locally with AES-256-GCM and salted PBKDF2 (600,000 iterations).
* **Local Storage Only:** Chat history, settings, and activity logs stay on your machine.

---

## 🚀 Getting Started

1. Load the `Antigravity - Github Version` folder as an unpacked extension in `chrome://extensions` (Developer mode ON).
2. Click the extension icon to open the Side Panel and set your **Master Password**.
3. Open **Options → Models** to configure a cloud API key or start a local MLX server via `Start-MLX-*.command`.
4. Start chatting!
