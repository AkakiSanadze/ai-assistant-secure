# AI Assistant Chrome Extension 🚀

Welcome to the **AI Assistant** — your powerful, private, and customizable AI companion built directly into your browser!

This extension is designed to be your ultimate AI productivity tool. Instead of switching between different websites, you have a complete AI interface right in your browser's side panel. It's incredibly secure, highly customizable, and easy to use.

---

## ✨ Features Unpacked (User Guide)

### 1. 🤖 Bring Your Own AI (Multi-Model Support)
You are not locked into a single AI provider! You can add whichever AI model you prefer (ChatGPT, Claude, Qwen, DeepSeek, etc.) by using custom API endpoints like OpenRouter or Venice AI. 
*   **How to use:** Open the extension's `Options` page, go to the Models section, and add your preferred models and their API keys. You can easily switch between them during your chat.

### 2. ⚡ Autonomous ReAct Browser Agent (SOTA)
Activate the Autonomous Browser Agent mode via the robot toggle in the header, Cmd+K, or `/agent <task>`.
*   The AI can autonomously reason and use browser tools:
    *   `read_active_tab()`: inspects active webpage DOM, clean text, and user selection.
    *   `search_web(query)`: performs live internet queries.
    *   `list_open_tabs()` / `read_tab_by_id()`: navigates and reads across browser tabs.
    *   `calculate(expression)`: precise mathematical evaluations.
*   Displays real-time interactive Thought -> Action -> Observation step cards in the UI!

### 3. 🌐 Universal Live Web Search Grounding (RAG) & Citations
Toggle Web Search ON for ANY model (including local Ollama, LM Studio, OpenAI, Anthropic, Groq).
*   Automatically fetches real-time web context via DuckDuckGo and grounds the AI's answer with clickable, interactive citation cards (Domain, Title, Source Link) directly below the response.

### 4. ⌨️ Interactive Slash Menu (`/` Commands)
Type `/` in the prompt area to open a sleek floating menu (Raycast/Notion style):
*   `/agent` - run task with the Autonomous Browser Agent
*   `/search` - live web search & synthesis
*   `/summarize` - analyze active webpage or text
*   `/explain` - simple, intuitive explanations
*   `/fix` - grammar, spelling, phrasing refinement
*   `/translate` - high-accuracy translation
*   `/code` - clean, commented code generation
*   `/export` - download current chat to Markdown
*   `/clear` - reset conversation

### 5. 🎨 Zero-Dependency Syntax Highlighting & KaTeX Math
*   Code blocks render with syntax color coding (JS/TS, Python, HTML/CSS, JSON, SQL, Bash), language badges, and one-click copy buttons.
*   Mathematical formulas render cleanly in inline `$math$` and block `$$math$$` notation.

### 6. 🗣️ AI Debate & Council Mode
Ever wondered what would happen if two or more AIs talked to each other? Now you can find out!
*   **Debate Mode:** Set up an AI Host and two AI debaters. Give them a topic, and watch them argue from different perspectives.
*   **Council Mode:** Create a group of AI experts (e.g., a Lawyer, a Doctor, and a Programmer) with a Chairman who guides the discussion. They will collaborate to give you the best possible answer!

### 3. 🎙️ Voice Typing & Text-to-Speech (TTS)
Interact with your AI hands-free.
*   **Voice Typing:** Click the microphone icon in the chat box to dictate your prompt instead of typing.
*   **Read Aloud:** Click the "Play" icon on any AI response, and the assistant will read the text out loud. You can even configure your own high-quality TTS models in the Options!

### 4. 📺 YouTube Video Summarizer
Don't have time to watch a 2-hour video? 
*   Whenever you are watching a YouTube video, just open the side panel and ask the AI to "Summarize this video" or ask specific questions about it. The extension automatically fetches the video's transcript and feeds it to the AI.

### 5. 🖱️ Quick Right-Click Actions (Context Menu)
If you highlight text on any webpage and right-click, you will see an "AI Assistant" menu. From there, you can instantly ask the AI to:
*   Explain the selected text
*   Translate it
*   Rewrite or summarize it

### 6. 💾 Local Chat History
You'll never lose a good conversation. The extension automatically saves your last 100 conversations locally. You can access them via the `History` tab, resume old chats, or delete them when you're done.

### 7. 📤 Secure Export & Import
If you have multiple computers or want to share your carefully configured AI models with a friend, you can use the Import/Export feature in the Options page. Your API keys remain securely encrypted inside the export file.

---

## 🔒 Privacy & Security First

We take your security very seriously. This extension is built with **"Privacy by Design"**:

*   **No Central Server:** We do not collect your data. Everything happens directly between your browser and the AI provider you configure.
*   **Master Password Protection:** When you first install the extension, you will set a Master Password.
*   **Military-Grade Encryption:** Your API keys are encrypted using bank-level AES-256-GCM encryption and salted PBKDF2 hashing. Even if someone gains access to your computer, they cannot steal your API keys without your Master Password.
*   **Local Storage:** Your chat history, settings, and logs are stored strictly locally on your own machine.

---

## 🚀 Getting Started

1.  Click on the extension icon to open the Side Panel.
2.  Set up your **Master Password** to secure the vault.
3.  Click the **⚙️ Settings (Options)** icon.
4.  Navigate to the **Models** tab and add an API key for your favorite AI model.
5.  Start chatting!

Enjoy your new superpower! 🦸‍♂️
