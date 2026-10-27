console.log('--- CHAT-SHARED.JS SCRIPT LOADED ---');
// This file contains the shared logic for both the popup and side panel views.

// Load DOMPurify for secure HTML sanitization
let DOMPurify;
if (typeof window !== 'undefined' && window.DOMPurify) {
    DOMPurify = window.DOMPurify;
} else {
    // Load from script tag if not already loaded
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('lib/purify.min.js');
    script.onload = () => {
        DOMPurify = window.DOMPurify;
        console.log('DOMPurify loaded successfully');
    };
    document.head.appendChild(script);
}

// Helper function to escape HTML characters to prevent XSS attacks.
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Secure HTML sanitization using DOMPurify
function sanitizeHtml(html) {
    if (!DOMPurify) {
        console.error('DOMPurify not loaded, falling back to basic escaping');
        return escapeHtml(html);
    }

    // Configure DOMPurify for maximum security
    const config = {
        ALLOWED_TAGS: [
            'p', 'br', 'strong', 'em', 'code', 'pre', 'div', 'span',
            'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
            'ul', 'ol', 'li',
            'a', 'blockquote',
            'svg', 'path', 'polyline' // For thinking UI icons
        ],
        ALLOWED_ATTR: [
            'class', 'id', 'href', 'target', 'rel',
            'role', 'tabindex', 'aria-expanded', 'aria-hidden',
            'width', 'height', 'viewBox', 'fill', 'stroke', 'stroke-width',
            'stroke-linecap', 'stroke-linejoin', 'd', 'points'
        ],
        ALLOW_DATA_ATTR: false,
        ALLOW_UNKNOWN_PROTOCOLS: false,
        SAFE_FOR_TEMPLATES: true,
        FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'base', 'link', 'meta'],
        FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
        ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
    };

    return DOMPurify.sanitize(html, config);
}

// Zero-dependency Syntax Highlighter for Code Blocks
function highlightCode(code, lang = '') {
    if (!code) return '';
    let escaped = escapeHtml(code);

    const comments = [];
    escaped = escaped.replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|(?<!\w)#[^\n]*|--[^\n]*)/g, (m) => {
        const ph = `__COMMENT_${comments.length}__`;
        comments.push(`<span class="token-comment">${m}</span>`);
        return ph;
    });

    const strings = [];
    escaped = escaped.replace(/(&quot;[\s\S]*?&quot;|&#039;[\s\S]*?&#039;|`[\s\S]*?`)/g, (m) => {
        const ph = `__STRING_${strings.length}__`;
        strings.push(`<span class="token-string">${m}</span>`);
        return ph;
    });

    escaped = escaped.replace(/\b(\d+(?:\.\d+)?(?:e[+-]?\d+)?|0x[0-9a-fA-F]+)\b/g, '<span class="token-number">$1</span>');

    const keywordsRegex = /\b(abstract|as|async|await|boolean|break|byte|case|catch|class|const|continue|debugger|default|delete|do|else|enum|export|extends|false|final|finally|for|from|function|get|goto|if|implements|import|in|instanceof|interface|let|new|null|of|package|private|protected|public|return|set|static|super|switch|symbol|this|throw|true|try|typeof|undefined|var|void|while|with|yield|def|elif|lambda|pass|raise|None|True|False|self|select|from|where|insert|into|update|delete|group|by|order|limit|join|left|right|inner|outer|union|table|drop|create|alter|echo|exit|fn|pub|mut|struct|impl|trait|match)\b/g;
    escaped = escaped.replace(keywordsRegex, '<span class="token-keyword">$1</span>');

    escaped = escaped.replace(/\b(true|false|null|undefined|None|True|False)\b/g, '<span class="token-boolean">$1</span>');
    escaped = escaped.replace(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)(?=\s*\()/g, '<span class="token-function">$1</span>');

    escaped = escaped.replace(/__STRING_(\d+)__/g, (_, idx) => strings[Number(idx)]);
    escaped = escaped.replace(/__COMMENT_(\d+)__/g, (_, idx) => comments[Number(idx)]);

    return escaped;
}

// SOTA GFM Markdown Renderer
function markdownToHtml(md, isFinal = true) {
    if (!md) return '';

    let text = md;

    // 1. Extract and preserve code blocks (```lang ... ```)
    const codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_\-\+\#]*)\n?([\s\S]*?)```/g, (match, lang, code) => {
        const placeholder = `__CODE_BLOCK_${codeBlocks.length}__`;
        codeBlocks.push({
            lang: lang.trim().toLowerCase() || 'text',
            code: code.replace(/\n$/, '')
        });
        return placeholder;
    });

    // 1b. Extract and preserve block math ($$...$$)
    const blockMaths = [];
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (match, math) => {
        const placeholder = `__BLOCK_MATH_${blockMaths.length}__`;
        blockMaths.push(escapeHtml(math.trim()));
        return placeholder;
    });

    // 2. Extract and preserve inline code (`code`)
    const inlineCodes = [];
    text = text.replace(/`([^`\n]+)`/g, (match, code) => {
        const placeholder = `__INLINE_CODE_${inlineCodes.length}__`;
        inlineCodes.push(escapeHtml(code));
        return placeholder;
    });

    // 3. Escape general HTML in the remaining text
    text = escapeHtml(text);

    // 3b. Inline Math: $formula$ (excluding price amounts like $10 or $29.99)
    text = text.replace(/(?<!\$)\$(?!\$)(.+?)(?<!\$)\$(?!\$)/g, (m, math) => {
        if (/^\d+(?:\.\d{2})?$/.test(math.trim())) return m;
        return `<span class="katex-inline-math">${math.trim()}</span>`;
    });

    // 4. Headers (# H1, ## H2, etc.)
    text = text.replace(/^###### (.*$)/gim, '<h6 class="md-h6">$1</h6>');
    text = text.replace(/^##### (.*$)/gim, '<h5 class="md-h5">$1</h5>');
    text = text.replace(/^#### (.*$)/gim, '<h4 class="md-h4">$1</h4>');
    text = text.replace(/^### (.*$)/gim, '<h3 class="md-h3">$1</h3>');
    text = text.replace(/^## (.*$)/gim, '<h2 class="md-h2">$1</h2>');
    text = text.replace(/^# (.*$)/gim, '<h1 class="md-h1">$1</h1>');

    // 5. Horizontal rules
    text = text.replace(/^(?:---|\*\*\*|___)\s*$/gim, '<hr class="md-hr">');

    // 6. Blockquotes (> text)
    text = text.replace(/^\&gt;\s?(.*$)/gim, '<blockquote class="md-quote">$1</blockquote>');
    text = text.replace(/<\/blockquote>\n<blockquote class="md-quote">/g, '<br>');

    // 7. GFM Tables
    const tableRegex = /((?:^\|.+?\|\r?\n)+)/gm;
    text = text.replace(tableRegex, (tableText) => {
        const rows = tableText.trim().split('\n').map(r => r.trim());
        if (rows.length < 2) return tableText;

        let tableHtml = '<div class="md-table-wrapper"><table class="md-table">';
        let hasHeader = false;

        rows.forEach((row, idx) => {
            if (/^\|(?:\s*:?-+:?\s*\|)+$/.test(row)) {
                hasHeader = true;
                return;
            }
            const cells = row.split('|').slice(1, -1).map(c => c.trim());
            const tag = (idx === 0 || !hasHeader) ? 'th' : 'td';

            if (idx === 0) tableHtml += '<thead><tr>';
            else if (idx === 2 && hasHeader) tableHtml += '<tbody><tr>';
            else tableHtml += '<tr>';

            cells.forEach(cell => {
                tableHtml += `<${tag}>${cell}</${tag}>`;
            });
            tableHtml += '</tr>';
            if (idx === 0) tableHtml += '</thead>';
        });

        if (hasHeader) tableHtml += '</tbody>';
        tableHtml += '</table></div>';
        return tableHtml;
    });

    // 8. Lists
    text = text.replace(/^\s*-\s+\[ \]\s+(.*$)/gim, '<li class="md-task-item"><input type="checkbox" disabled> $1</li>');
    text = text.replace(/^\s*-\s+\[x\]\s+(.*$)/gim, '<li class="md-task-item"><input type="checkbox" checked disabled> $1</li>');
    text = text.replace(/^\s*[\-\*]\s+(.*$)/gim, '<li class="md-li">$1</li>');
    text = text.replace(/((?:<li class="md-li(?:-task)?"[\s\S]*?<\/li>\n?)+)/g, '<ul class="md-ul">$1</ul>');

    text = text.replace(/^\s*(\d+)\.\s+(.*$)/gim, '<li class="md-oli" data-num="$1">$2</li>');
    text = text.replace(/((?:<li class="md-oli"[\s\S]*?<\/li>\n?)+)/g, '<ol class="md-ol">$1</ol>');

    // 9. Text formatting
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\*(.*?)\*/g, '<em>$1</em>');
    text = text.replace(/~~(.*?)~~/g, '<del>$1</del>');

    // 10. Links
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1 <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></a>');

    // 11. Newlines
    text = text.replace(/\n(?!(?:<\/(?:h[1-6]|ul|ol|li|table|blockquote|div|hr)>))/g, '<br>');

    // 12. Restore inline code
    text = text.replace(/__INLINE_CODE_(\d+)__/g, (m, idx) => {
        return `<code class="md-inline-code">${inlineCodes[Number(idx)]}</code>`;
    });

    // 12b. Restore block math
    text = text.replace(/__BLOCK_MATH_(\d+)__/g, (m, idx) => {
        return `<div class="katex-block-math"><span class="math-tex">${blockMaths[Number(idx)]}</span></div>`;
    });

    // 13. Restore code blocks with Header Bar, Syntax Highlighting & Copy Button
    text = text.replace(/__CODE_BLOCK_(\d+)__/g, (m, idx) => {
        const item = codeBlocks[Number(idx)];
        const highlightedCode = highlightCode(item.code, item.lang);
        const langDisplay = item.lang ? item.lang.toUpperCase() : 'CODE';

        return `
<div class="code-block-wrapper">
    <div class="code-block-header">
        <span class="code-block-lang">${langDisplay}</span>
        <button class="code-copy-btn" data-code="${encodeURIComponent(item.code)}" title="Copy code" aria-label="Copy code">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            <span class="copy-text">Copy</span>
        </button>
    </div>
    <pre class="code-block-pre"><code class="language-${item.lang}">${highlightedCode}</code></pre>
</div>`;
    });

    // During active streaming of large content (> 2000 chars), escapeHtml already sanitized
    // all input tags; returning text directly eliminates massive CPU lag per frame.
    // Full DOMPurify always runs on completion (isFinal = true) or for shorter texts.
    if (!isFinal && text.length > 2000) {
        return text;
    }

    return sanitizeHtml(text);
}

// Helper function to strip thinking tags from text
function stripThinkingTags(text) {
    if (!text) return '';
    // Remove complete thinking blocks first
    text = text.replace(/<(think|thinking)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    // Then remove any remaining thinking tags (handles malformed streaming)
    text = text.replace(/<\/?(think|thinking)\b[^>]*>/gi, '');
    return text.trim();
}

// Helper function to extract domain from URL
function extractDomain(url) {
    try {
        const urlObj = new URL(url);
        return urlObj.hostname;
    } catch (e) {
        // If URL parsing fails, try regex
        const match = url.match(/^(?:https?:\/\/)?(?:www\.)?([^\/]+)/i);
        return match ? match[1] : url;
    }
}

class ChatController {
    constructor(config) {
        this.config = config;
        this.elements = {};
        this.conversationHistory = [];
        this.currentChatId = null; // Track the current chat ID
        this.selectedModelId = null;
        this.selectedTtsModelId = null;
        this.isGenerating = false;
        this.stopGeneration = false;
        this.autoScroll = true;
        this.userScrolledUp = false;
        this.activeStreamId = null; // To track the current stream for stopping
        this.ttsModels = [];
        this.recognition = null;
        this.isRecording = false;
        this.isCouncilMode = false; // Track Council Mode state
        this.isDebateMode = false; // Track Debate Mode state
        this.isAgentMode = false; // Track Autonomous Agent Mode state
        this.activeAgentStepHandler = null; // Handler for live agent tool events
        this.autoReadTts = false; // Track Auto-read TTS state

        // Gemini Nano On-Device Session Cache & Abort Controllers
        this.nanoBaseSession = null;
        this.nanoBasePromise = null;
        this.currentNanoSession = null;
        this.currentNanoAbort = null;

        // Throttled rendering for streaming messages
        this.pendingStreamText = null;
        this.pendingStreamDiv = null;
        this.streamRenderScheduled = false;

        // Initialize security validators
        this.inputValidator = new InputValidator();
        this.passwordValidator = new PasswordValidator();

        this.bindElements();
        this.addEventListeners();
        if (this.elements.userInput) {
            this.autoResizeTextarea(this.elements.userInput);
        }
        this.loadModels();
        this.loadPrompts(); // Load prompts on initialization
        this.loadAndApplyTheme();
        this.loadAndApplyFontSize();
        this.loadTtsModels();
        this.checkContextMenuSelection();
        this.checkPendingChat(); // Check for pending chat to continue
        this.setupStorageListener(); // Listen for storage changes
        this.initSpeechRecognition();
        this.checkAuthStatus(); // Check if master password is set
        this.loadSettings(); // Load general settings

        // Listen for live Agent Step updates and Gemini Nano progress
        chrome.runtime.onMessage.addListener((message) => {
            if (message.type === 'AGENT_STEP_EVENT' && this.activeAgentStepHandler) {
                this.activeAgentStepHandler(message.payload);
            }
            if (message.type === 'GEMINI_NANO_DOWNLOAD_PROGRESS') {
                this.handleGeminiNanoDownloadProgress(message.payload);
            }
        });

        // Initialize Floating Slash Commands Menu
        import('./src/ui/slash-menu.js').then(({ SlashMenu }) => {
            this.slashMenu = new SlashMenu(this);
        }).catch(err => console.warn('SlashMenu load failed:', err));
    }

    async loadSettings() {
        const data = await chrome.storage.local.get(['enableSuggestedQuestions', 'autoReadTts']);
        this.enableSuggestedQuestions = data.enableSuggestedQuestions !== false;
        this.autoReadTts = !!data.autoReadTts;
        if (this.elements.autoReadTtsToggle) {
            this.elements.autoReadTtsToggle.checked = this.autoReadTts;
        }
    }

    async checkAuthStatus() {
        try {
            const localData = await chrome.storage.local.get(['masterPasswordHash', 'models', 'ttsModels']);
            const hasHash = !!localData.masterPasswordHash;
            const hasEncrypted = [...(localData.models || []), ...(localData.ttsModels || [])]
                .some(m => m.apiKey && typeof m.apiKey === 'string' && m.apiKey.startsWith('enc::'));

            // If no master password and no encrypted models exist yet, don't interrupt startup
            if (!hasHash && !hasEncrypted) {
                return;
            }

            const response = await chrome.runtime.sendMessage({ type: 'CHECK_AUTH_STATUS' });
            if (response && response.success && !response.isAuthenticated) {
                // If not authenticated, prompt for password immediately
                await this.promptForMasterPassword();
            }
        } catch (error) {
            console.warn('Failed to check auth status:', error);
        }
    }

    initSpeechRecognition() {
        if ('webkitSpeechRecognition' in window) {
            this.recognition = new webkitSpeechRecognition();
            this.recognition.continuous = true; // Keep listening until stopped
            this.recognition.interimResults = true;
            this.recognition.lang = 'ka-GE'; // Set to Georgian

            this.recognition.onstart = () => {
                this.isRecording = true;
                this.updateMicButtonState();
                this.displayMessage('Listening...', 'system');
            };

            this.recognition.onresult = (event) => {
                let interimTranscript = '';
                let finalTranscript = '';

                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    if (event.results[i].isFinal) {
                        finalTranscript += event.results[i][0].transcript;
                    } else {
                        interimTranscript += event.results[i][0].transcript;
                    }
                }

                if (finalTranscript) {
                    const currentText = this.elements.userInput.value;
                    // Append if there's already text, otherwise just set it
                    this.elements.userInput.value = currentText ? currentText + ' ' + finalTranscript : finalTranscript;
                    this.autoResizeTextarea(this.elements.userInput);
                }
            };

            this.recognition.onerror = (event) => {
                console.error('Speech recognition error', event.error);
                this.isRecording = false;
                this.updateMicButtonState();
                if (event.error === 'not-allowed') {
                    this.displayMessage('Microphone access denied. Please allow microphone access to use voice input.', 'system');
                } else {
                    this.displayMessage(`Voice input error: ${event.error}`, 'system');
                }
            };

            this.recognition.onend = () => {
                this.isRecording = false;
                this.updateMicButtonState();
                // Remove "Listening..." message if it was the last one
                const lastMessage = this.elements.chatArea.lastElementChild;
                if (lastMessage && lastMessage.textContent === 'Listening...') {
                    lastMessage.remove();
                }
            };
        } else {
            console.warn('Speech recognition not supported in this browser.');
            if (this.elements.micBtn) {
                this.elements.micBtn.style.display = 'none';
            }
        }
    }

    toggleRecording() {
        if (!this.recognition) return;

        if (this.isRecording) {
            this.recognition.stop();
        } else {
            this.recognition.start();
        }
    }

    updateMicButtonState() {
        if (!this.elements.micBtn) return;

        if (this.isRecording) {
            this.elements.micBtn.classList.add('recording');
            this.elements.micBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="animate-pulse">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                </svg>
            `;
            this.elements.micBtn.title = "Stop Recording";
        } else {
            this.elements.micBtn.classList.remove('recording');
            this.elements.micBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                    <line x1="12" y1="19" x2="12" y2="23"></line>
                    <line x1="8" y1="23" x2="16" y2="23"></line>
                </svg>
            `;
            this.elements.micBtn.title = "Voice Input";
        }
    }

    displayFollowUpQuestions(questions, assistantMessageDiv) {
        if (!this.enableSuggestedQuestions || !questions || !Array.isArray(questions) || questions.length === 0) return;
        let container = assistantMessageDiv.querySelector('.follow-up-container');
        if (container) {
            container.remove(); // Remove existing one to prevent duplicates
        }

        container = document.createElement('div');
        container.className = 'follow-up-container';

        const header = document.createElement('div');
        header.className = 'follow-up-header';
        header.innerHTML = `
            <svg class="follow-up-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>
                <path d="M9 16a5 5 0 1 1 6 0c0 1-1 2-1 3H10c0-1-1-2-1-3z"/>
            </svg>
            <span class="follow-up-title">Suggested Questions</span>
        `;
        container.appendChild(header);

        const questionsContainer = document.createElement('div');
        questionsContainer.className = 'follow-up-questions';

        questions.forEach(question => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'follow-up-question-btn';

            const textSpan = document.createElement('span');
            textSpan.className = 'follow-up-btn-text';
            textSpan.textContent = question;

            const arrowSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            arrowSvg.setAttribute('class', 'follow-up-btn-arrow');
            arrowSvg.setAttribute('viewBox', '0 0 24 24');
            arrowSvg.setAttribute('width', '13');
            arrowSvg.setAttribute('height', '13');
            arrowSvg.setAttribute('fill', 'none');
            arrowSvg.setAttribute('stroke', 'currentColor');
            arrowSvg.setAttribute('stroke-width', '2');
            arrowSvg.setAttribute('stroke-linecap', 'round');
            arrowSvg.setAttribute('stroke-linejoin', 'round');
            arrowSvg.innerHTML = '<line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline>';

            button.appendChild(textSpan);
            button.appendChild(arrowSvg);

            button.addEventListener('click', (e) => {
                e.stopPropagation();
                if (button.classList.contains('disabled') || button.classList.contains('selected') || this.isGenerating) return;

                // Status the buttons: mark clicked question as selected, others as disabled
                questionsContainer.querySelectorAll('.follow-up-question-btn').forEach(btn => {
                    if (btn === button) {
                        btn.classList.add('selected');
                        btn.classList.remove('disabled');
                    } else {
                        btn.classList.add('disabled');
                        btn.setAttribute('disabled', 'true');
                    }
                });

                this.elements.userInput.value = question;
                this.handleSendMessage();
                this.elements.userInput.focus();
                this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
            });
            questionsContainer.appendChild(button);
        });

        container.appendChild(questionsContainer);

        // Place container right above .message-actions (so actions remain at the footer of the message)
        const actionsDiv = assistantMessageDiv.querySelector('.message-actions');
        if (actionsDiv) {
            assistantMessageDiv.insertBefore(container, actionsDiv);
        } else {
            assistantMessageDiv.appendChild(container);
        }
    }

    bindElements() {
        for (const key in this.config.elements) {
            this.elements[key] = document.getElementById(this.config.elements[key]);
        }
    }

    addEventListeners() {
        if (this.elements.micBtn) {
            this.elements.micBtn.addEventListener('click', () => this.toggleRecording());
        }

        this.elements.sendBtn.addEventListener('click', () => this.handleSendMessage());
        this.elements.userInput.addEventListener('input', () => {
            this.autoResizeTextarea(this.elements.userInput);
        });

        this.elements.userInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.handleSendMessage();
            }
        });
        window.addEventListener('resize', () => {
            if (this.elements.userInput) {
                this.autoResizeTextarea(this.elements.userInput);
            }
        });
        this.elements.clearChatBtn.addEventListener('click', () => this.clearChat());
        this.elements.modelSelector.addEventListener('change', (e) => this.handleModelChange(e.target.value));
        this.elements.chatArea.addEventListener('scroll', () => this.handleScroll());

        this.elements.chatArea.addEventListener('click', (e) => {
            const header = e.target.closest('.thinking-header');
            if (!header) return;
            const container = header.closest('.thinking-container');
            const content = container.querySelector('.thinking-content');
            const toggle = header.querySelector('.thinking-toggle');
            const expanded = content.classList.contains('expanded');

            content.classList.toggle('expanded', !expanded);
            toggle.classList.toggle('expanded', !expanded);
            container.classList.toggle('expanded', !expanded);
            header.setAttribute('aria-expanded', String(!expanded));
        });

        // Keyboard accessibility for thinking header
        this.elements.chatArea.addEventListener('keydown', (e) => {
            const header = e.target.closest('.thinking-header');
            if (!header) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                header.click();
            }
        });

        if (this.elements.themeToggleButton) {
            this.elements.themeToggleButton.addEventListener('click', () => this.toggleThemeAndSave());
        }
        if (this.elements.closeSidepanelBtn) {
            this.elements.closeSidepanelBtn.addEventListener('click', () => {
                chrome.runtime.sendMessage({ type: 'CLOSE_SIDE_PANEL' });
            });
        }
        if (this.elements.shapeWithPageContentToggle) {
            this.elements.shapeWithPageContentToggle.addEventListener('change', (e) => {
                chrome.storage.local.set({ shapeWithPageContent: e.target.checked });
            });
            chrome.storage.local.get('shapeWithPageContent', (result) => {
                this.elements.shapeWithPageContentToggle.checked = result.shapeWithPageContent !== false;
            });
        }

        if (this.elements.autoReadTtsToggle) {
            this.elements.autoReadTtsToggle.addEventListener('change', (e) => {
                this.autoReadTts = e.target.checked;
                chrome.storage.local.set({ autoReadTts: e.target.checked });
            });
            chrome.storage.local.get('autoReadTts', (result) => {
                this.autoReadTts = !!result.autoReadTts;
                this.elements.autoReadTtsToggle.checked = this.autoReadTts;
            });
        }

        if (this.elements.webSearchToggle) {
            this.elements.webSearchToggle.addEventListener('change', (e) => {
                chrome.storage.local.set({ enableWebSearch: e.target.checked });
            });
            chrome.storage.local.get('enableWebSearch', (result) => {
                this.elements.webSearchToggle.checked = !!result.enableWebSearch;
            });
        }

        if (this.elements.webScrapingToggle) {
            this.elements.webScrapingToggle.addEventListener('change', (e) => {
                chrome.storage.local.set({ enableWebScraping: e.target.checked });
            });
            chrome.storage.local.get('enableWebScraping', (result) => {
                this.elements.webScrapingToggle.checked = !!result.enableWebScraping;
            });
        }

        // Council Mode Listeners
        if (this.elements.councilModeToggle) {
            this.elements.councilModeToggle.addEventListener('change', (e) => {
                this.setMode(e.target.checked ? 'council' : 'chat');
            });
        }

        if (this.elements.councilMembers) {
            // Event delegation for checkbox changes
            this.elements.councilMembers.addEventListener('change', (e) => {
                if (e.target.type === 'checkbox') {
                    this.updateChairmanOptions();
                    this.updateMemberCount();
                }
            });
        }

        if (this.elements.councilConfigHeader) {
            this.elements.councilConfigHeader.addEventListener('click', () => {
                this.toggleCouncilConfigVisibility();
            });
        }

        if (this.elements.councilChairman) {
            this.elements.councilChairman.addEventListener('change', () => {
                // Sync with main model selector
                if (this.elements.modelSelector) {
                    this.elements.modelSelector.value = this.elements.councilChairman.value;
                    this.handleModelChange(this.elements.councilChairman.value);
                }
            });
        }

        // Debate Mode Listeners
        if (this.elements.debateModeToggle) {
            this.elements.debateModeToggle.addEventListener('change', (e) => {
                this.setMode(e.target.checked ? 'debate' : 'chat');
            });
        }

        if (this.elements.debateMembers) {
            this.elements.debateMembers.addEventListener('change', (e) => {
                if (e.target.type === 'checkbox') {
                    this.updateDebateMemberCount();
                }
            });
        }

        if (this.elements.debateConfigHeader) {
            this.elements.debateConfigHeader.addEventListener('click', () => {
                this.toggleDebateConfigVisibility();
            });
        }

        // Setup code block copy buttons delegation
        this.elements.chatArea.addEventListener('click', async (e) => {
            const btn = e.target.closest('.code-copy-btn');
            if (!btn) return;
            e.stopPropagation();
            const raw = btn.getAttribute('data-code');
            if (!raw) return;
            try {
                await navigator.clipboard.writeText(decodeURIComponent(raw));
                const textSpan = btn.querySelector('.copy-text');
                btn.classList.add('copied');
                if (textSpan) textSpan.textContent = 'Copied!';
                setTimeout(() => {
                    btn.classList.remove('copied');
                    if (textSpan) textSpan.textContent = 'Copy';
                }, 1500);
            } catch (err) {
                console.error('Failed to copy code:', err);
            }
        });

        // Wire Agent Mode toggle
        if (this.elements.agentModeToggle) {
            this.elements.agentModeToggle.addEventListener('change', (e) => {
                if (e.target.checked) {
                    this.setMode('agent');
                } else {
                    this.setMode('chat');
                }
            });
        }

        // Wire Export Chat button
        if (this.elements.exportChatBtn) {
            this.elements.exportChatBtn.addEventListener('click', () => {
                this.exportChatAsMarkdown();
            });
        }

        // Wire Read Tab button
        if (this.elements.readTabBtn) {
            this.elements.readTabBtn.addEventListener('click', () => this.triggerActiveTabAnalysis());
        }

        // Wire Command Palette button
        if (this.elements.cmdKBtn) {
            this.elements.cmdKBtn.addEventListener('click', () => this.toggleCommandPalette());
        }

        // Global Cmd+K / Ctrl+K listener
        window.addEventListener('keydown', (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                this.toggleCommandPalette();
            }
        });
    }

    async triggerActiveTabAnalysis() {
        try {
            if (this.elements.readTabBtn) {
                this.elements.readTabBtn.style.opacity = '0.5';
            }
            const res = await chrome.runtime.sendMessage({ type: 'AGENT_EXTRACT_TAB' });
            if (res && res.success) {
                const prefix = `Please summarize and analyze the key takeaways from this webpage:\n\n**Title**: ${res.title}\n**URL**: ${res.url}\n\n`;
                this.elements.userInput.value = prefix;
                this.autoResizeTextarea(this.elements.userInput);
                this.elements.userInput.focus();
            } else {
                this.displayMessage(`Could not read webpage: ${res?.error || 'Unknown error'}`, 'system');
            }
        } catch (err) {
            this.displayMessage(`Tab reading error: ${err.message}`, 'system');
        } finally {
            if (this.elements.readTabBtn) {
                this.elements.readTabBtn.style.opacity = '1';
            }
        }
    }

    toggleCommandPalette() {
        if (!this.commandPalette) {
            import('./src/ui/command-palette.js').then(({ CommandPalette }) => {
                this.commandPalette = new CommandPalette(this);
                this.commandPalette.open();
            }).catch(err => console.error('Failed to load command palette:', err));
        } else {
            this.commandPalette.toggle();
        }
    }

    setMode(mode) {
        this.isCouncilMode = (mode === 'council');
        this.isDebateMode = (mode === 'debate');
        this.isAgentMode = (mode === 'agent');

        if (this.elements.councilModeToggle) this.elements.councilModeToggle.checked = this.isCouncilMode;
        if (this.elements.debateModeToggle) this.elements.debateModeToggle.checked = this.isDebateMode;
        if (this.elements.agentModeToggle) this.elements.agentModeToggle.checked = this.isAgentMode;

        if (typeof this.toggleCouncilConfig === 'function') this.toggleCouncilConfig(this.isCouncilMode);
        if (typeof this.toggleDebateConfig === 'function') this.toggleDebateConfig(this.isDebateMode);

        if (this.elements.userInput) {
            if (this.isAgentMode) {
                this.elements.userInput.placeholder = '🤖 Agent Mode: Ask me to research or solve goals... (type /)';
            } else if (this.isCouncilMode) {
                this.elements.userInput.placeholder = '🏛️ Council Mode: Ask the expert council... (type /)';
            } else if (this.isDebateMode) {
                this.elements.userInput.placeholder = '🗣️ Debate Mode: Enter topic or prompt... (type /)';
            } else {
                this.elements.userInput.placeholder = 'Ask anything or type / for commands...';
            }
        }
    }

    exportChatAsMarkdown() {
        if (!this.conversationHistory || this.conversationHistory.length === 0) {
            this.displayMessage('No messages to export.', 'system');
            return;
        }

        const selectedModel = (this.models && this.models.find(m => m.id === this.selectedModelId))?.label || 'AI Assistant';
        let md = `# AI Assistant Conversation Export\n\n`;
        md += `- **Date:** ${new Date().toLocaleString()}\n`;
        md += `- **Model:** ${selectedModel}\n\n`;
        md += `---\n\n`;

        this.conversationHistory.forEach((msg) => {
            const role = msg.role === 'user' ? '👤 User' : '🤖 Assistant';
            md += `### ${role}\n\n${msg.content}\n\n`;
            if (msg.webSources && msg.webSources.length > 0) {
                md += `**Sources:**\n`;
                msg.webSources.forEach((s, sIdx) => {
                    md += `- [${sIdx + 1}] [${s.title}](${s.url})\n`;
                });
                md += `\n`;
            }
            md += `---\n\n`;
        });

        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ai-chat-${new Date().toISOString().slice(0, 10)}.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.displayMessage('Chat successfully exported to Markdown (.md)!', 'system');
    }

    displayRetryNotice(payload) {
        const lastMessage = this.elements.chatArea.querySelector('.message:last-child.assistant-message.loading');
        if (!lastMessage) return;

        let noticeDiv = lastMessage.querySelector('.retry-notice');
        if (!noticeDiv) {
            noticeDiv = document.createElement('div');
            noticeDiv.className = 'retry-notice';
            // Prepend it to have it before the loading indicator
            lastMessage.prepend(noticeDiv);
        }

        noticeDiv.textContent = `Connection unstable. Retrying... (Attempt ${payload.attempt}/${payload.maxRetries})`;
    }

    async loadModels() {
        const data = await chrome.storage.local.get(['models', 'selectedModelId']);
        this.models = data.models || [];

        // Ensure Gemini Nano built-in model is always present in list
        const nanoIndex = this.models.findIndex(m => m.id === 'gemini-nano' || m.serverEndpoint === 'chrome://ai');
        if (nanoIndex === -1) {
            const nanoModel = {
                id: 'gemini-nano',
                label: 'Gemini Nano (Chrome Built-in)',
                modelRequestName: 'gemini-nano',
                serverEndpoint: 'chrome://ai',
                apiKey: 'not-needed',
                contextSize: 4096,
                maxCompletionTokens: 2048,
                promptTokenCost: 0,
                completionTokenCost: 0,
                thinkSupport: false,
                visionSupport: false,
                webSearchSupport: false,
                webScrapingSupport: false,
                systemPrompt: 'You are a helpful on-device assistant powered by Chrome Gemini Nano.',
                isBuiltIn: true,
                isDefault: false
            };
            this.models.push(nanoModel);
            chrome.storage.local.set({ models: this.models }).catch(() => {});
        } else {
            this.models[nanoIndex].isBuiltIn = true;
        }
        
        // Validate that selectedModelId actually exists in loaded models
        const storedModelExists = this.models.some(m => m.id === data.selectedModelId);
        const defaultModel = this.models.find(m => m.isDefault) || this.models[0];
        this.selectedModelId = storedModelExists ? data.selectedModelId : (defaultModel ? defaultModel.id : null);

        if (!storedModelExists && this.selectedModelId) {
            chrome.storage.local.set({ selectedModelId: this.selectedModelId }).catch(() => {});
        }

        // Populate the hidden select element (needed for state sync)
        this.elements.modelSelector.innerHTML = '';
        if (this.models.length === 0) {
            const option = document.createElement('option');
            option.textContent = 'No models configured';
            option.disabled = true;
            this.elements.modelSelector.appendChild(option);
            this.displayMessage('No AI models are configured. Please go to the options page to set them up.', 'system');
            this.elements.sendBtn.disabled = true;
            this.elements.userInput.disabled = true;
            return;
        }

        this.models.forEach(model => {
            const option = document.createElement('option');
            option.value = model.id;
            option.textContent = model.label + (model.isDefault ? ' (Default)' : '');
            this.elements.modelSelector.appendChild(option);
        });

        // Initialize or update custom ModelSelector (will hide the select but use its value)
        if (typeof ModelSelector !== 'undefined') {
            if (this.modelSelectorInstance) {
                this.modelSelectorInstance.updateModels(this.models);
            } else {
                this.modelSelectorInstance = new ModelSelector(
                    this.elements.modelSelector,
                    this.models,
                    (modelId) => this.handleModelChange(modelId),
                    (modelId) => this.handleToggleFavorite(modelId)
                );
            }
        }

        if (this.selectedModelId) {
            this.elements.modelSelector.value = this.selectedModelId;
            // Update custom selector if it exists
            if (this.modelSelectorInstance) {
                this.modelSelectorInstance.renderTrigger();
            }
        }
        this.elements.sendBtn.disabled = false;
        this.elements.userInput.disabled = false;

        // Populate Council Mode selectors
        this.populateCouncilSelectors();
        this.populateDebateSelectors();
    }

    async loadPrompts() {
        if (!this.elements.promptButtonsContainer) return;

        const result = await chrome.storage.local.get('prompts');
        const prompts = result.prompts || [];

        this.elements.promptButtonsContainer.innerHTML = ''; // Clear existing buttons

        if (prompts.length > 0) {
            this.elements.promptButtonsContainer.style.display = 'flex'; // Use flex for layout
            prompts.forEach(prompt => {
                const button = document.createElement('button');
                button.textContent = prompt.name;
                button.classList.add('prompt-button'); // Add a class for styling
                button.title = prompt.text; // Show full prompt on hover
                button.addEventListener('click', () => {
                    this.elements.userInput.value = prompt.text;
                    this.handleSendMessage();
                });
                this.elements.promptButtonsContainer.appendChild(button);
            });
        } else {
            this.elements.promptButtonsContainer.style.display = 'none';
        }
    }

    handleModelChange(modelId) {
        this.selectedModelId = modelId;
        chrome.storage.local.set({ selectedModelId: this.selectedModelId });
        this.displayMessage(`Switched to ${this.models.find(m => m.id === this.selectedModelId)?.label}`, 'system');

        // Manage Gemini Nano On-Device Memory & Pre-warming
        if (!this.isGeminiNanoModel(modelId)) {
            this.destroyNanoSession();
        } else {
            // Pre-warm base session in background if supported
            this.preWarmNanoSession();
        }
    }

    // Council Mode Helper Methods
    toggleCouncilConfig(show) {
        if (this.elements.councilConfig) {
            this.elements.councilConfig.classList.toggle('hidden', !show);
            // Ensure body is visible when showing config
            if (show) {
                this.elements.councilConfig.classList.remove('collapsed');
                const chevron = this.elements.councilConfig.querySelector('.chevron-icon');
                if (chevron) chevron.style.transform = 'rotate(180deg)';
            }
        }
        if (this.elements.modelSelector) {
            this.elements.modelSelector.disabled = show;
        }
    }

    toggleCouncilConfigVisibility() {
        if (this.elements.councilConfig) {
            this.elements.councilConfig.classList.toggle('collapsed');
            const isCollapsed = this.elements.councilConfig.classList.contains('collapsed');
            const chevron = this.elements.councilConfig.querySelector('.chevron-icon');
            if (chevron) {
                chevron.style.transform = isCollapsed ? 'rotate(0deg)' : 'rotate(180deg)';
            }
        }
    }

    updateMemberCount() {
        if (this.elements.councilMemberCount) {
            const count = this.getSelectedCouncilMembers().length;
            this.elements.councilMemberCount.textContent = `(${count} selected)`;
        }
    }

    async handleToggleFavorite(modelId) {
        const model = this.models.find(m => m.id === modelId);
        if (model) {
            model.isFavorite = !model.isFavorite;

            // Save to storage
            try {
                await chrome.storage.local.set({ models: this.models });

                // Update UI
                if (this.modelSelectorInstance) {
                    this.modelSelectorInstance.updateModels(this.models);
                }
            } catch (error) {
                console.error('Failed to save favorite model:', error);
            }
        }
    }

    populateCouncilSelectors() {
        if (!this.elements.councilMembers || !this.elements.councilChairman) return;

        this.elements.councilMembers.innerHTML = '';
        this.elements.councilChairman.innerHTML = '';

        this.models.forEach(model => {
            // Add to Members (Checkbox List)
            const checkboxItem = document.createElement('label');
            checkboxItem.className = 'checkbox-item';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = model.id;

            checkboxItem.appendChild(checkbox);
            checkboxItem.appendChild(document.createTextNode(model.label));

            this.elements.councilMembers.appendChild(checkboxItem);

            // Add to Chairman (Single-select) - initially all models
            const chairmanOption = document.createElement('option');
            chairmanOption.value = model.id;
            chairmanOption.textContent = model.label;
            this.elements.councilMembers.appendChild(checkboxItem);
            this.elements.councilChairman.appendChild(chairmanOption);
        });

        this.updateMemberCount();
    }

    updateChairmanOptions() {
        // Optional: Restrict Chairman to be one of the selected members?
        // Or allow any model to be Chairman?
        // Plan says: "Chairman model (the model responsible for synthesis)"
        // It doesn't explicitly say Chairman MUST be a member, but it implies it.
        // However, usually Chairman is a stronger model.
        // Let's keep all models available for Chairman for flexibility.
        // But we could highlight selected members.
    }

    getSelectedCouncilMembers() {
        if (!this.elements.councilMembers) return [];
        const checkboxes = this.elements.councilMembers.querySelectorAll('input[type="checkbox"]:checked');
        return Array.from(checkboxes).map(cb => cb.value);
    }

    getSelectedChairman() {
        if (!this.elements.councilChairman) return null;
        return this.elements.councilChairman.value;
    }

    // Debate Mode Helper Methods
    toggleDebateConfig(show) {
        if (this.elements.debateConfig) {
            this.elements.debateConfig.classList.toggle('hidden', !show);
            if (show) {
                this.elements.debateConfig.classList.remove('collapsed');
                const chevron = this.elements.debateConfig.querySelector('.chevron-icon');
                if (chevron) chevron.style.transform = 'rotate(180deg)';
            }
        }
        if (this.elements.modelSelector) {
            this.elements.modelSelector.disabled = show;
        }
    }

    toggleDebateConfigVisibility() {
        if (this.elements.debateConfig) {
            this.elements.debateConfig.classList.toggle('collapsed');
            const isCollapsed = this.elements.debateConfig.classList.contains('collapsed');
            const chevron = this.elements.debateConfig.querySelector('.chevron-icon');
            if (chevron) {
                chevron.style.transform = isCollapsed ? 'rotate(0deg)' : 'rotate(180deg)';
            }
        }
    }

    updateDebateMemberCount() {
        if (this.elements.debateMemberCount) {
            const count = this.getSelectedDebateMembers().length;
            this.elements.debateMemberCount.textContent = `(${count} selected)`;
        }
    }

    populateDebateSelectors() {
        if (!this.elements.debateMembers || !this.elements.debateHost) return;

        this.elements.debateMembers.innerHTML = '';
        this.elements.debateHost.innerHTML = '';

        this.models.forEach(model => {
            // Add to Members (Checkbox List)
            const checkboxItem = document.createElement('label');
            checkboxItem.className = 'checkbox-item';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = model.id;

            checkboxItem.appendChild(checkbox);
            checkboxItem.appendChild(document.createTextNode(model.label));

            this.elements.debateMembers.appendChild(checkboxItem);

            // Add to Host (Single-select)
            const hostOption = document.createElement('option');
            hostOption.value = model.id;
            hostOption.textContent = model.label;
            this.elements.debateHost.appendChild(hostOption);
        });

        this.updateDebateMemberCount();
    }

    getSelectedDebateMembers() {
        if (!this.elements.debateMembers) return [];
        const checkboxes = this.elements.debateMembers.querySelectorAll('input[type="checkbox"]:checked');
        return Array.from(checkboxes).map(cb => cb.value);
    }

    getSelectedDebateHost() {
        if (!this.elements.debateHost) return null;
        return this.elements.debateHost.value;
    }

    getFormattedTranscript(limit = 10) {
        if (!this.debateTranscript || this.debateTranscript.length === 0) return "No debate history yet.";

        let entriesToFormat = this.debateTranscript;
        if (limit && this.debateTranscript.length > limit) {
            entriesToFormat = this.debateTranscript.slice(-limit);
            return "...(earlier debate omitted)...\n\n" + entriesToFormat.map(entry => `${entry.role} (${entry.name}): ${entry.content}`).join('\n\n');
        }

        return entriesToFormat.map(entry => `${entry.role} (${entry.name}): ${entry.content}`).join('\n\n');
    }

    async startDebateSession(config) {
        this.debateTranscript = [];
        this.isGenerating = true;
        this.toggleStopButton(true);
        this.displayMessage(`Starting Debate on: "${config.topic}"`, 'system');

        // Collapse config panel
        this.toggleDebateConfigVisibility();

        try {
            // 1. Host Introduction
            const hostPrompt = DebatePrompts.getHostPrompt(config.topic, config.pageContext, config.debaters);
            await this.triggerDebateTurn(config.host.modelId, hostPrompt, 'Host', config.host.name);

            if (this.stopGeneration) return;

            // 2. Opening Statements
            for (const debater of config.debaters) {
                if (this.stopGeneration) return;
                let prompt;
                if (debater.position.toLowerCase().includes('pro')) {
                    prompt = DebatePrompts.getProDebaterPrompt(config.topic, config.pageContext, debater.name);
                } else if (debater.position.toLowerCase().includes('con')) {
                    prompt = DebatePrompts.getConDebaterPrompt(config.topic, config.pageContext, debater.name);
                } else {
                    prompt = DebatePrompts.getAdditionalDebaterPrompt(config.topic, config.pageContext, debater.name, 0);
                }

                // Append transcript so they know what happened (e.g. Host's intro)
                prompt += `\n\nCURRENT DEBATE TRANSCRIPT:\n${this.getFormattedTranscript()}\n\nBased on the transcript so far, present your opening statement.`;

                await this.triggerDebateTurn(debater.modelId, prompt, debater.position, debater.name);
            }

            // 3. Rebuttals (Loop rounds)
            for (let round = 1; round <= config.rebuttalRounds; round++) {
                if (this.stopGeneration) return;
                this.displayMessage(`--- Round ${round} of Rebuttals ---`, 'system');

                for (const debater of config.debaters) {
                    if (this.stopGeneration) return;
                    const prompt = `You are ${debater.name} (${debater.position}).\n\nCURRENT DEBATE TRANSCRIPT:\n${this.getFormattedTranscript()}\n\nBased on the transcript, provide a rebuttal to the arguments made by other debaters. Defend your position and point out flaws in opposing arguments. Keep it concise.`;
                    await this.triggerDebateTurn(debater.modelId, prompt, debater.position, debater.name);
                }
            }

            // 4. Closing Statements
            if (this.stopGeneration) return;
            this.displayMessage(`--- Closing Statements ---`, 'system');
            for (const debater of config.debaters) {
                if (this.stopGeneration) return;
                const prompt = `You are ${debater.name} (${debater.position}).\n\nCURRENT DEBATE TRANSCRIPT:\n${this.getFormattedTranscript()}\n\nProvide your closing statement. Summarize your key points and make a final persuasive argument.`;
                await this.triggerDebateTurn(debater.modelId, prompt, debater.position, debater.name);
            }

            // 5. Host Summary
            if (this.stopGeneration) return;
            const summaryPrompt = `You are the Host.\n\nCURRENT DEBATE TRANSCRIPT:\n${this.getFormattedTranscript()}\n\nProvide a final summary of the debate. Highlight key arguments from all sides, identify areas of consensus and disagreement, and conclude the session neutrally.`;
            await this.triggerDebateTurn(config.host.modelId, summaryPrompt, 'Host', config.host.name);

            this.displayMessage('Debate concluded.', 'system');

        } catch (error) {
            console.error('Debate error:', error);
            this.displayMessage(`Debate error: ${error.message}`, 'system');
        } finally {
            this.isGenerating = false;
            this.toggleStopButton(false);
        }
    }

    async triggerDebateTurn(modelId, prompt, roleName, displayName) {
        const messageDiv = this.displayMessage('', 'assistant', true);

        // Add header
        const header = document.createElement('div');
        header.className = 'debate-message-header';
        // Build header using textContent to prevent XSS from model label/role values
        const strong = document.createElement('strong');
        strong.textContent = displayName;
        const span = document.createElement('span');
        span.style.fontSize = '0.8em';
        span.style.opacity = '0.8';
        span.textContent = `(${roleName})`;
        header.appendChild(strong);
        header.appendChild(document.createTextNode(' '));
        header.appendChild(span);
        header.style.marginBottom = '8px';
        header.style.color = 'var(--primary-accent-color)';
        header.style.borderBottom = '1px solid var(--border-color-soft)';
        header.style.paddingBottom = '4px';

        // Insert header before the loading indicator (which is inside messageDiv)
        // Actually messageDiv.innerHTML was set to loading indicator.
        // We should prepend header.
        messageDiv.prepend(header);

        if (this.isLocalModel(modelId)) {
            const estTokens = Math.max(10, Math.round(prompt.length / 4));
            this.startPromptProcessingProgress(messageDiv, estTokens, modelId);
        }

        // Get current tab info
        let currentTabId = null;
        try {
            const tabs = await new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, resolve));
            if (tabs && tabs.length > 0) currentTabId = tabs[0].id;
        } catch (e) { console.warn('Tab info error', e); }

        const payload = {
            modelId: modelId,
            userPrompt: prompt,
            conversationHistory: [], // Context is in the prompt
            streamId: currentTabId
        };

        try {
            let streamResponse = await chrome.runtime.sendMessage({ type: 'START_STREAMING', payload });

            if (streamResponse.success && streamResponse.streaming && streamResponse.streamId) {
                this.activeStreamId = streamResponse.streamId;
            } else {
                this.activeStreamId = payload.streamId;
            }

            if (!streamResponse.success) throw new Error(streamResponse.error);

            if (streamResponse.streaming) {
                await this.handleStreamingResponse(messageDiv);
            } else {
                this.handleApiResponse(streamResponse, messageDiv);
            }

            // Add to transcript
            // The last message in history is the one we just got
            const lastMsg = this.conversationHistory[this.conversationHistory.length - 1];
            if (lastMsg) {
                this.debateTranscript.push({ role: roleName, name: displayName, content: lastMsg.content });
            }

        } catch (error) {
            const errorDiv = document.createElement('div');
            errorDiv.className = 'error';
            errorDiv.textContent = `Error: ${error.message}`;
            messageDiv.appendChild(errorDiv);
            throw error;
        } finally {
            this.activeStreamId = null;
        }
    }

    clearChat() {
        const activePlayer = window.sotaAudioPlayerInstance || (typeof AudioPlayerPopup !== 'undefined' && AudioPlayerPopup.getInstance ? AudioPlayerPopup.getInstance() : null);
        if (activePlayer && activePlayer.stopCurrentAudio) {
            activePlayer.stopCurrentAudio();
            if (activePlayer.hide) activePlayer.hide();
        }
        this.conversationHistory = [];
        this.currentChatId = null; // Reset the current chat ID
        this.elements.chatArea.innerHTML = '';
        this.displayMessage('New chat started.', 'system');
        this.elements.userInput.focus();
    }

    displayWebSources(sources, messageDiv) {
        if (!sources || !Array.isArray(sources) || sources.length === 0) return;
        if (messageDiv.querySelector('.web-sources-container')) return;

        const container = document.createElement('div');
        container.className = 'web-sources-container';
        container.innerHTML = `
            <div class="web-sources-header">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="2" y1="12" x2="22" y2="12"></line>
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
                </svg>
                <span>Sources & Citations (${sources.length})</span>
            </div>
            <div class="web-sources-list">
                ${sources.map((s, idx) => `
                    <a href="${s.url}" target="_blank" rel="noopener noreferrer" class="source-card" title="${escapeHtml(s.title || '')}\n${escapeHtml(s.snippet || '')}">
                        <span class="source-num">${idx + 1}</span>
                        <span class="source-domain">${escapeHtml(s.domain || 'web')}</span>
                        <span class="source-title">${escapeHtml(s.title || 'Source')}</span>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                            <polyline points="15 3 21 3 21 9"></polyline>
                            <line x1="10" y1="14" x2="21" y2="3"></line>
                        </svg>
                    </a>
                `).join('')}
            </div>
        `;
        messageDiv.appendChild(container);
    }

    async handleAgentSession(userPrompt, assistantMessageDiv) {
        assistantMessageDiv.classList.remove('loading');
        const processWrapper = document.createElement('details');
        processWrapper.className = 'agent-process-details';
        processWrapper.open = true;

        const summary = document.createElement('summary');
        summary.innerHTML = `
            <span class="thinking-pulse-dot"></span>
            <span class="agent-status-label">Autonomous Agent Running...</span>
        `;
        processWrapper.appendChild(summary);

        const stepsList = document.createElement('div');
        stepsList.className = 'agent-steps-list';
        processWrapper.appendChild(stepsList);

        const finalAnswerContainer = document.createElement('div');
        finalAnswerContainer.className = 'agent-final-content message-content';

        assistantMessageDiv.innerHTML = '';
        assistantMessageDiv.appendChild(processWrapper);
        assistantMessageDiv.appendChild(finalAnswerContainer);

        const agentSteps = [];
        this.activeAgentStepHandler = (event) => {
            if (!event) return;
            const statusLabel = summary.querySelector('.agent-status-label');

            if (event.type === 'thinking') {
                if (statusLabel) statusLabel.textContent = `Agent Step ${event.stepIndex}/${event.maxSteps}: Reasoning...`;
            } else if (event.type === 'thought') {
                const thoughtItem = document.createElement('div');
                thoughtItem.className = 'agent-step-item';
                thoughtItem.innerHTML = `
                    <div class="agent-step-title">💭 Thought (Step ${event.stepIndex})</div>
                    <div class="agent-step-thought">${escapeHtml(event.thought)}</div>
                `;
                stepsList.appendChild(thoughtItem);
                agentSteps.push(event);
            } else if (event.type === 'action') {
                if (statusLabel) statusLabel.textContent = `Calling tool: ${event.tool}...`;
                const actionItem = document.createElement('div');
                actionItem.className = 'agent-step-item';
                actionItem.innerHTML = `
                    <div class="agent-step-title">🛠️ Tool Call: <code>${escapeHtml(event.tool)}</code></div>
                    <div class="agent-step-output">${escapeHtml(JSON.stringify(event.args, null, 2))}</div>
                `;
                stepsList.appendChild(actionItem);
                agentSteps.push(event);
            } else if (event.type === 'observation') {
                const obsItem = document.createElement('div');
                obsItem.className = 'agent-step-item';
                let obsDisplay = event.output || '';
                if (obsDisplay.length > 500) obsDisplay = obsDisplay.slice(0, 500) + '... [truncated]';
                obsItem.innerHTML = `
                    <div class="agent-step-title">✓ Observation (<code>${escapeHtml(event.tool)}</code>)</div>
                    <div class="agent-step-output">${escapeHtml(obsDisplay)}</div>
                `;
                stepsList.appendChild(obsItem);
                agentSteps.push(event);
            } else if (event.type === 'synthesizing') {
                if (statusLabel) statusLabel.textContent = 'Synthesizing final answer...';
            }

            if (this.autoScroll) {
                this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
            }
        };

        try {
            const payload = {
                modelId: this.selectedModelId,
                userPrompt: userPrompt.replace(/^\/agent\s*/i, '').trim(),
                conversationHistory: this.conversationHistory.map(m => ({ role: m.role, content: m.content }))
            };

            const response = await chrome.runtime.sendMessage({
                type: 'AGENT_RUN_TASK',
                payload
            });

            this.activeAgentStepHandler = null;

            if (response && response.success) {
                const statusLabel = summary.querySelector('.agent-status-label');
                const pulseDot = summary.querySelector('.thinking-pulse-dot');
                if (pulseDot) { pulseDot.style.animation = 'none'; pulseDot.style.opacity = '0.7'; }
                if (statusLabel) statusLabel.textContent = `✓ Agent Completed (${(response.steps || []).length} steps)`;
                processWrapper.open = false;

                finalAnswerContainer.innerHTML = markdownToHtml(response.finalAnswer, true);

                const assistantMsg = {
                    role: 'assistant',
                    content: response.finalAnswer,
                    meta: { isAgent: true, steps: response.steps }
                };
                this.conversationHistory.push(assistantMsg);
                await this.saveChat();
            } else {
                throw new Error(response?.error || 'Agent failed to complete task');
            }
        } catch (err) {
            this.activeAgentStepHandler = null;
            finalAnswerContainer.innerHTML = `<div class="error">Agent Error: ${escapeHtml(err.message)}</div>`;
        } finally {
            this.isGenerating = false;
            this.toggleStopButton(false);
            if (this.autoScroll) {
                this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
            }
        }
    }

    async handleSendMessage() {
        const messageText = this.elements.userInput.value.trim();
        if (!messageText || !this.selectedModelId || this.isGenerating) return;

        // Input validation
        if (!this.validateUserInput(messageText)) {
            this.displayMessage('Invalid input: Message contains potentially harmful content.', 'system');
            return;
        }

        // Debate Mode Interception
        if (this.isDebateMode) {
            const topic = this.elements.debateTopic ? this.elements.debateTopic.value.trim() : '';
            const hostId = this.getSelectedDebateHost();
            const debaterIds = this.getSelectedDebateMembers();

            if (!topic) {
                this.displayMessage('Please enter a debate topic.', 'system');
                return;
            }
            if (!hostId) {
                this.displayMessage('Please select a Host model.', 'system');
                return;
            }
            if (debaterIds.length < 2) {
                this.displayMessage('Please select at least 2 Debaters.', 'system');
                return;
            }

            // Construct config
            let pageContext = '';
            if (this.elements.shapeWithPageContentToggle?.checked) {
                pageContext = await this.extractPageContext();
            }
            const config = {
                topic: topic,
                host: { modelId: hostId, name: this.models.find(m => m.id === hostId)?.label || 'Host' },
                debaters: debaterIds.map((id, index) => ({
                    modelId: id,
                    name: this.models.find(m => m.id === id)?.label || `Debater ${index + 1}`,
                    position: index === 0 ? 'Pro' : (index === 1 ? 'Con' : `Alternative ${index - 1}`)
                })),
                rebuttalRounds: 1, // Default to 1 for now
                pageContext: pageContext
            };

            // Check if page context is requested
            // We can reuse the existing page content extraction if needed, or just pass empty for now
            // The user asked for "Use Page Context" in the UI.
            // I didn't add the checkbox in the HTML update earlier (I added topic, debaters, host).
            // Let's assume no page context for this iteration or use the global toggle.

            this.startDebateSession(config);
            return;
        }

        // Stop recording if active
        if (this.isRecording) {
            this.toggleRecording();
        }

        // Autonomous Agent Mode Interception
        if (this.isAgentMode || messageText.startsWith('/agent')) {
            this.isGenerating = true;
            this.stopGeneration = false;
            this.toggleStopButton(true);

            this.displayMessage(messageText, 'user');
            this.elements.userInput.value = '';
            this.autoResizeTextarea(this.elements.userInput);
            this.elements.userInput.focus();

            const assistantMessageDiv = this.displayMessage('', 'assistant', true);
            assistantMessageDiv.classList.add('loading');

            await this.handleAgentSession(messageText, assistantMessageDiv);
            return;
        }

        this.isGenerating = true;
        this.stopGeneration = false;
        this.toggleStopButton(true);

        const userMessageEntry = { role: 'user', content: messageText, meta: {} };
        this.displayMessage(messageText, 'user');
        this.elements.userInput.value = '';
        this.autoResizeTextarea(this.elements.userInput);
        this.elements.userInput.focus();

        const assistantMessageDiv = this.displayMessage('', 'assistant', true);
        assistantMessageDiv.classList.add('loading');

        let promptChars = messageText ? messageText.length : 0;
        if (this.conversationHistory && Array.isArray(this.conversationHistory)) {
            this.conversationHistory.forEach(m => {
                if (m && m.content) {
                    promptChars += (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length);
                }
            });
        }
        let estimatedPromptTokens = Math.max(10, Math.round(promptChars / 4));
        // If page analysis is enabled (e.g. YouTube transcript or web article), add realistic buffer until exact count arrives
        if (this.elements.shapeWithPageContentToggle?.checked) {
            estimatedPromptTokens += 6000;
        }
        if (this.isLocalModel() && !this.isGeminiNanoModel()) {
            this.startPromptProcessingProgress(assistantMessageDiv, estimatedPromptTokens);
        }

        // Always get current tab info for stream identification
        // Retry mechanism for tab info retrieval (helps during page navigation)
        let currentTabId = null;
        let currentTabUrl = null;
        const maxRetries = 3;
        const retryDelay = 200; // ms

        for (let attempt = 0; attempt < maxRetries; attempt++) {
            try {
                const tabs = await new Promise((resolve, reject) => {
                    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                        if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
                        resolve(tabs);
                    });
                });
                if (tabs && tabs.length > 0 && tabs[0].id && tabs[0].url) {
                    currentTabId = tabs[0].id;
                    currentTabUrl = tabs[0].url;
                    break; // Successfully got tab info
                }
                // Tab info incomplete, wait and retry
                if (attempt < maxRetries - 1) {
                    await new Promise(resolve => setTimeout(resolve, retryDelay));
                }
            } catch (error) {
                if (attempt === maxRetries - 1) {
                    this.displayMessage(`Error getting tab info: ${error.message}`, 'system');
                    this.isGenerating = false;
                    this.toggleStopButton(false);
                    return;
                }
                await new Promise(resolve => setTimeout(resolve, retryDelay));
            }
        }

        // Final validation - only show error if page analysis is required but tab info is missing
        if (!currentTabId && this.elements.shapeWithPageContentToggle?.checked) {
            this.displayMessage('Could not get current tab info. Please try again or disable page analysis.', 'system');
            this.isGenerating = false;
            this.toggleStopButton(false);
            return;
        }

        // Ensure this.selectedModelId is valid and exists in this.models
        if (!this.selectedModelId || !this.models || !this.models.some(m => m.id === this.selectedModelId)) {
            const validModel = (this.models && this.models.length > 0)
                ? (this.models.find(m => m.isDefault) || this.models[0])
                : null;
            if (validModel) {
                this.selectedModelId = validModel.id;
                if (this.elements.modelSelector) this.elements.modelSelector.value = validModel.id;
                if (this.modelSelectorInstance) this.modelSelectorInstance.renderTrigger();
                chrome.storage.local.set({ selectedModelId: validModel.id }).catch(() => {});
            }
        }

        const payload = {
            modelId: this.selectedModelId,
            userPrompt: messageText,
            conversationHistory: this.conversationHistory.map(msg => ({ role: msg.role, content: msg.content })),
            shouldAnalyzePageContent: this.elements.shapeWithPageContentToggle ? this.elements.shapeWithPageContentToggle.checked : false,
            enableWebSearch: this.elements.webSearchToggle ? this.elements.webSearchToggle.checked : false,
            enableWebScraping: this.elements.webScrapingToggle ? this.elements.webScrapingToggle.checked : false,
            streamId: currentTabId // Use tabId as streamId
        };

        // Council Mode Payload Override
        if (this.isCouncilMode) {
            const councilMembers = this.getSelectedCouncilMembers();
            const councilChairman = this.getSelectedChairman();

            if (councilMembers.length < 2) {
                this.displayMessage('Please select at least 2 Council Members.', 'system');
                this.isGenerating = false;
                this.toggleStopButton(false);
                return;
            }
            if (!councilChairman) {
                this.displayMessage('Please select a Chairman.', 'system');
                this.isGenerating = false;
                this.toggleStopButton(false);
                return;
            }

            payload.isCouncilSession = true;
            payload.councilMembers = councilMembers;
            payload.councilChairman = councilChairman;

            // Auto-collapse council config on send
            if (this.elements.councilConfig) {
                // Collapse instead of hide
                this.elements.councilConfig.classList.add('collapsed');
                const chevron = this.elements.councilConfig.querySelector('.chevron-icon');
                if (chevron) chevron.style.transform = 'rotate(0deg)';
            }
        }

        if (payload.shouldAnalyzePageContent) {
            payload.tabId = currentTabId;
            payload.tabUrl = currentTabUrl;
            userMessageEntry.meta.tabId = currentTabId;
            userMessageEntry.meta.tabUrl = currentTabUrl;
        }

        this.conversationHistory.push(userMessageEntry);

        try {
            // Save chat before getting response to get a stable ID
            await this.saveChat();

            // Direct Window Execution for Chrome Gemini Nano (Prompt API)
            const promptApi = window.LanguageModel || window.ai?.languageModel;
            if (this.isGeminiNanoModel(payload.modelId) && promptApi) {
                await this.handleGeminiNanoDirectStream(payload, assistantMessageDiv);
                return;
            }

            let streamResponse = await chrome.runtime.sendMessage({ type: 'START_STREAMING', payload });

            if (streamResponse.promptTokens && this.isPromptProcessing) {
                this.updatePromptProcessingTokens(streamResponse.promptTokens);
            }

            // Set active stream ID from response
            if (streamResponse.success && streamResponse.streaming && streamResponse.streamId) {
                this.activeStreamId = streamResponse.streamId;
            } else {
                this.activeStreamId = payload.streamId; // Fallback
            }

            // Handle master password requirement or decryption failure
            const isAuthError = streamResponse.error && (
                streamResponse.error.includes('Master password not set') ||
                streamResponse.error.includes('API key decryption failed') ||
                streamResponse.authError
            );

            if (isAuthError) {
                const isRetry = streamResponse.error.includes('API key decryption failed');
                const password = await this.promptForMasterPassword(
                    null,
                    isRetry ? 'Decryption failed. Please enter the correct master password:' : null
                );
                if (password) {
                    // Retry sending the message (session already initialized by promptForMasterPassword)
                    streamResponse = await chrome.runtime.sendMessage({ type: 'START_STREAMING', payload });
                    if (streamResponse.promptTokens && this.isPromptProcessing) {
                        this.updatePromptProcessingTokens(streamResponse.promptTokens);
                    }
                } else {
                    throw new Error('Master password is required to proceed.');
                }
            }

            if (!streamResponse.success) throw new Error(streamResponse.error);

            if (streamResponse.streaming) {
                // Pass initialContent if available (crucial for Council Mode)
                const initialContent = streamResponse.stream && streamResponse.stream.initialContent ? streamResponse.stream.initialContent : '';
                await this.handleStreamingResponse(assistantMessageDiv, initialContent);
            } else {
                this.handleApiResponse(streamResponse, assistantMessageDiv);
            }
        } catch (error) {
            this.handleChatError(error, payload, assistantMessageDiv);
        } finally {
            this.isGenerating = false;
            this.toggleStopButton(false);
            this.activeStreamId = null; // Clear active stream ID
        }
    }

    handleGeminiNanoDownloadProgress(payload) {
        const percent = payload.percent || (payload.total ? Math.round((payload.loaded / payload.total) * 100) : 0);
        const lastMsg = this.elements.chatArea.querySelector('.message.assistant-message:last-child, .message:last-child');
        if (lastMsg) {
            let progressIndicator = lastMsg.querySelector('.nano-download-indicator');
            if (!progressIndicator) {
                progressIndicator = document.createElement('div');
                progressIndicator.className = 'nano-download-indicator';
                progressIndicator.style.cssText = 'margin: 6px 0; padding: 8px 12px; border-radius: 8px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.3); font-size: 13px; color: var(--text-color, #1e293b); display: flex; align-items: center; gap: 8px;';
                lastMsg.prepend(progressIndicator);
            }
            progressIndicator.innerHTML = `
                <span class="spinner" style="width: 14px; height: 14px; border: 2px solid #3b82f6; border-top-color: transparent; border-radius: 50%; animation: spin 1s linear infinite; display: inline-block;"></span>
                <span>Gemini Nano მოდელის ჩამოტვირთვა: <strong>${percent}%</strong>...</span>
            `;
            if (this.autoScroll) {
                this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
            }
        }
    }

    renderNanoPhaseTracker(messageDiv) {
        let tracker = messageDiv.querySelector('.nano-phase-tracker');
        if (!tracker) {
            tracker = document.createElement('div');
            tracker.className = 'nano-phase-tracker';
            tracker.style.cssText = 'padding: 10px 14px; margin: 8px 0; border-radius: 8px; background: rgba(16, 185, 129, 0.06); border: 1px solid rgba(16, 185, 129, 0.22); font-size: 12px; font-family: system-ui, -apple-system, sans-serif;';
            tracker.innerHTML = `
                <div class="nano-phase-header" style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px dashed rgba(16, 185, 129, 0.25);">
                    <div style="display: flex; align-items: center; gap: 6px; font-weight: 600; color: #10b981;">
                        <span class="nano-pulse-dot" style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #10b981; box-shadow: 0 0 6px rgba(16, 185, 129, 0.6);"></span>
                        <span>⚡ On-Device • Gemini Nano</span>
                    </div>
                    <span class="nano-phase-timer" style="font-size: 11px; opacity: 0.75; font-family: monospace;">⏱️ 0.0s</span>
                </div>
                <div class="nano-phase-list" style="display: flex; flex-direction: column; gap: 4px;"></div>
            `;
            const loadingIndicator = messageDiv.querySelector('#loading-indicator, .local-prompt-progress');
            if (loadingIndicator) {
                loadingIndicator.replaceWith(tracker);
            } else {
                messageDiv.appendChild(tracker);
            }

            const startTime = Date.now();
            tracker._timer = setInterval(() => {
                const timerEl = tracker.querySelector('.nano-phase-timer');
                if (timerEl) {
                    const sec = (Date.now() - startTime) / 1000;
                    timerEl.textContent = `⏱️ ${sec.toFixed(1)}s`;
                }
            }, 100);
        }
        return tracker;
    }

    setNanoPhase(messageDiv, phaseKey, text, status = 'active', elapsedSec = null) {
        const tracker = this.renderNanoPhaseTracker(messageDiv);
        const list = tracker.querySelector('.nano-phase-list');
        if (!list) return;

        let item = list.querySelector(`.nano-phase-item[data-phase="${phaseKey}"]`);
        if (!item) {
            item = document.createElement('div');
            item.className = 'nano-phase-item';
            item.dataset.phase = phaseKey;
            item.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding: 2px 0; font-size: 12px;';
            list.appendChild(item);
        }

        let iconHtml = '⏳';
        let color = 'var(--text-color, #1e293b)';
        if (status === 'done') {
            iconHtml = '<span style="color:#10b981;font-weight:bold;">✓</span>';
            color = 'var(--text-color, #1e293b)';
        } else if (status === 'active') {
            iconHtml = '<span class="nano-spinner" style="display:inline-block;width:10px;height:10px;border:2px solid #0284c7;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;"></span>';
            color = '#0284c7';
        } else if (status === 'error') {
            iconHtml = '⚠️';
            color = '#ef4444';
        }

        const timeStr = (elapsedSec !== null && elapsedSec !== undefined)
            ? `<span style="font-size: 11px; opacity: 0.6; font-family: monospace;">${elapsedSec.toFixed(1)}s</span>`
            : '';

        item.innerHTML = `
            <div style="display: flex; align-items: center; gap: 7px; color: ${color};">
                <span style="font-size: 12px; display: flex; align-items: center;">${iconHtml}</span>
                <span>${escapeHtml(text)}</span>
            </div>
            ${timeStr}
        `;

        if (this.autoScroll) {
            this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
        }
    }

    destroyNanoPhaseTracker(messageDiv) {
        if (!messageDiv) return;
        const tracker = messageDiv.querySelector('.nano-phase-tracker');
        if (tracker) {
            if (tracker._timer) clearInterval(tracker._timer);
            tracker.remove();
        }
    }

    renderNanoDownloadCard(messageDiv, { altModel, onSwitchAlt, initialPercent = 0, initialStatusText = '' } = {}) {
        const tracker = this.renderNanoPhaseTracker(messageDiv);
        const list = tracker.querySelector('.nano-phase-list');
        if (!list) return null;

        let downloadCard = list.querySelector('.nano-download-card');
        if (!downloadCard) {
            downloadCard = document.createElement('div');
            downloadCard.className = 'nano-download-card';
            downloadCard.style.cssText = 'padding: 8px 4px; display: flex; flex-direction: column; gap: 8px;';
            list.appendChild(downloadCard);
        }

        const altModelHtml = altModel ? `
            <div style="margin-top: 6px; padding-top: 8px; border-top: 1px dashed rgba(16, 185, 129, 0.25); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                <span style="font-size: 11.5px; color: var(--text-secondary, #64748b);">არ გსურთ ლოდინი?</span>
                <button type="button" class="nano-switch-alt-btn kc-btn" style="background: #3b82f6; color: #fff; padding: 5px 12px; border-radius: 6px; font-weight: 600; font-size: 11.5px; cursor: pointer; border: none; display: inline-flex; align-items: center; gap: 5px;">
                    <span>🔄 სანამ იწერება, გააგრძელე ${escapeHtml(altModel.label)}-ით</span>
                </button>
            </div>
        ` : '';

        downloadCard.innerHTML = `
            <div style="font-weight: 600; font-size: 12.5px; color: var(--text-color, #1e293b); display: flex; align-items: center; gap: 6px;">
                <span>📥 მიმდინარეობს Gemini Nano-ს ჩამოტვირთვა (~2–4 GB)</span>
            </div>
            <div style="font-size: 11.5px; color: var(--text-secondary, #64748b); line-height: 1.45;">
                Chrome ფონურ რეჟიმში იწერს On-Device AI მოდელს Google-ის სერვერებიდან. გადმოწერის შემდეგ მოდელი იმუშავებს მყისიერად, ოფლაინში და სრულიად უფასოდ.
            </div>
            <div class="nano-download-progress-wrap" style="background: rgba(0,0,0,0.08); border-radius: 6px; height: 10px; overflow: hidden; position: relative;">
                <div class="nano-download-progress-bar" style="width: ${initialPercent}%; height: 100%; background: linear-gradient(90deg, #10b981, #059669); transition: width 0.3s ease;"></div>
            </div>
            <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--text-secondary, #64748b); font-family: monospace;">
                <span class="nano-download-status-text">${escapeHtml(initialStatusText || 'Chrome-ის ფონური სერვისი იწერს მოდელს...')}</span>
                <span class="nano-download-percent-text">${initialPercent}%</span>
            </div>
            <div style="font-size: 11px; color: var(--text-secondary, #64748b); background: rgba(59, 130, 246, 0.06); border: 1px solid rgba(59, 130, 246, 0.15); border-radius: 6px; padding: 6px 8px; line-height: 1.4;">
                💡 <strong>რჩევა:</strong> ჩამოტვირთვის სტატუსის სანახავად გახსენით ბრაუზერში: <code style="font-family: monospace; font-size: 10.5px; background: rgba(0,0,0,0.05); padding: 1px 4px; border-radius: 3px;">chrome://components</code> და შეამოწმეთ <strong>Optimization Guide On Device Model</strong>.
            </div>
            ${altModelHtml}
        `;

        if (altModel && onSwitchAlt) {
            const switchBtn = downloadCard.querySelector('.nano-switch-alt-btn');
            if (switchBtn) {
                switchBtn.addEventListener('click', onSwitchAlt, { once: true });
            }
        }

        return downloadCard;
    }

    updateNanoDownloadProgress(messageDiv, loadedBytes, totalBytes) {
        const card = messageDiv?.querySelector('.nano-download-card');
        if (!card) return;

        let percent = 0;
        let statusText = '';
        if ((!totalBytes || totalBytes === 1) && loadedBytes >= 0 && loadedBytes <= 1) {
            // Modern Prompt API reports progress as a fraction (loaded 0..1, total 1)
            percent = Math.min(100, Math.round(loadedBytes * 100));
            statusText = `ჩამოტვირთვა მიმდინარეობს: ${percent}%`;
        } else if (totalBytes && totalBytes > 0) {
            percent = Math.min(100, Math.round((loadedBytes / totalBytes) * 100));
            const loadedMb = (loadedBytes / (1024 * 1024)).toFixed(1);
            const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
            statusText = `ჩამოტვირთულია: ${loadedMb} MB / ${totalMb} MB`;
        } else if (loadedBytes > 0) {
            const loadedMb = (loadedBytes / (1024 * 1024)).toFixed(1);
            statusText = `ჩამოტვირთულია: ${loadedMb} MB...`;
        } else {
            statusText = 'იტვირთება...';
        }

        const bar = card.querySelector('.nano-download-progress-bar');
        if (bar) bar.style.width = `${percent}%`;

        const statusEl = card.querySelector('.nano-download-status-text');
        if (statusEl) statusEl.textContent = statusText;

        const percentEl = card.querySelector('.nano-download-percent-text');
        if (percentEl) percentEl.textContent = `${percent}%`;
    }

    async createNanoSession(promptApi, systemPrompt, { signal, monitor } = {}) {
        const baseOptions = {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }]
        };
        if (signal) baseOptions.signal = signal;
        if (monitor) baseOptions.monitor = monitor;

        const isAborted = (err) => {
            return signal?.aborted ||
                   err?.name === 'AbortError' ||
                   err?.name === 'TimeoutError' ||
                   err?.message?.includes('aborted') ||
                   err?.message?.includes('Timeout');
        };

        if (signal?.aborted) {
            throw signal.reason || new DOMException('Operation was aborted', 'AbortError');
        }

        // Variant 1: Modern Prompt API with initialPrompts ONLY (Chrome 131+)
        try {
            console.log('[NANO] Attempting session create with initialPrompts (Modern API)...');
            return await promptApi.create({
                ...baseOptions,
                initialPrompts: [{ role: 'system', content: systemPrompt }]
            });
        } catch (err1) {
            if (isAborted(err1)) throw err1;
            console.warn('[NANO] Modern initialPrompts creation failed, trying legacy systemPrompt:', err1);
        }

        if (signal?.aborted) {
            throw signal.reason || new DOMException('Operation was aborted', 'AbortError');
        }

        // Variant 2: Legacy Prompt API with systemPrompt ONLY
        try {
            console.log('[NANO] Attempting session create with systemPrompt (Legacy API)...');
            return await promptApi.create({
                ...baseOptions,
                systemPrompt: systemPrompt
            });
        } catch (err2) {
            if (isAborted(err2)) throw err2;
            console.warn('[NANO] Legacy systemPrompt creation failed, trying bare create:', err2);
        }

        if (signal?.aborted) {
            throw signal.reason || new DOMException('Operation was aborted', 'AbortError');
        }

        // Variant 3: Bare session without system instructions
        try {
            console.log('[NANO] Attempting bare session create...');
            return await promptApi.create({
                ...baseOptions
            });
        } catch (err3) {
            if (isAborted(err3)) throw err3;
            console.error('[NANO] All session creation attempts failed:', err3);
            throw err3;
        }
    }

    async getNanoSession(promptApi, systemPrompt, { signal, monitor } = {}) {
        // Fast-path: Clone cached base session if active
        if (this.nanoBaseSession) {
            try {
                if (typeof this.nanoBaseSession.clone === 'function') {
                    console.log('[NANO] Reusing active base session via clone()...');
                    return await this.nanoBaseSession.clone({ signal });
                }
            } catch (cloneErr) {
                console.warn('[NANO] Session clone failed, recreating base session:', cloneErr);
                try { this.nanoBaseSession.destroy?.(); } catch (_) {}
                this.nanoBaseSession = null;
            }
        }

        // Deduplicate parallel base session creation
        if (this.nanoBasePromise) {
            try {
                const base = await this.nanoBasePromise;
                if (base && typeof base.clone === 'function') {
                    return await base.clone({ signal });
                }
            } catch (_) {
                this.nanoBasePromise = null;
            }
        }

        try {
            this.nanoBasePromise = this.createNanoSession(promptApi, systemPrompt, { signal, monitor });
            const session = await this.nanoBasePromise;

            if (session && typeof session.clone === 'function') {
                try {
                    this.nanoBaseSession = session;
                    return await session.clone({ signal });
                } catch (_) {
                    return session;
                }
            }
            return session;
        } finally {
            this.nanoBasePromise = null;
        }
    }

    preWarmNanoSession() {
        const promptApi = window.LanguageModel || window.ai?.languageModel;
        if (!promptApi || this.nanoBaseSession || this.nanoBasePromise) return;

        console.log('[NANO] Pre-warming base session in background...');
        const warmAbort = new AbortController();
        const timeout = setTimeout(() => warmAbort.abort(), 35000);

        const defaultSys = 'You are a helpful, precise on-device assistant powered by Chrome Gemini Nano. Answer concisely and format your response in clean Markdown.';
        this.createNanoSession(promptApi, defaultSys, { signal: warmAbort.signal })
            .then(session => {
                clearTimeout(timeout);
                this.nanoBaseSession = session;
                console.log('[NANO] Base session pre-warmed successfully and cached!');
            })
            .catch(err => {
                clearTimeout(timeout);
                console.log('[NANO] Pre-warm skipped or deferred:', err.message);
            });
    }

    destroyNanoSession() {
        console.log('[NANO] Destroying Nano sessions and freeing GPU/memory...');
        if (this.nanoBaseSession) {
            try { this.nanoBaseSession.destroy?.(); } catch (_) {}
            this.nanoBaseSession = null;
        }
        this.nanoBasePromise = null;
        if (this.currentNanoSession) {
            try { this.currentNanoSession.destroy?.(); } catch (_) {}
            this.currentNanoSession = null;
        }
        if (this.currentNanoAbort) {
            try { this.currentNanoAbort.abort(); } catch (_) {}
            this.currentNanoAbort = null;
        }
    }

    async debugNano() {
        console.log('=== [GEMINI NANO DIAGNOSTICS] ===');
        const promptApi = window.LanguageModel || window.ai?.languageModel;
        console.log('Prompt API present:', !!promptApi, promptApi);

        if (!promptApi) {
            console.error('Prompt API NOT found in window. Ensure chrome://flags/#prompt-api-for-gemini-nano is Enabled.');
            return { error: 'Prompt API not found' };
        }

        let availability = 'unknown';
        const langOptions = {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }]
        };
        if (typeof promptApi.availability === 'function') {
            try {
                availability = await promptApi.availability(langOptions);
            } catch (_) {
                try { availability = await promptApi.availability(); } catch (_) {}
            }
        } else if (typeof promptApi.capabilities === 'function') {
            try {
                const caps = await promptApi.capabilities(langOptions);
                availability = caps.available;
            } catch (_) {
                try {
                    const caps = await promptApi.capabilities();
                    availability = caps.available;
                } catch (_) {}
            }
            console.log('Capabilities:', caps);
        }
        console.log('Availability status:', availability);

        const t0 = performance.now();
        try {
            console.log('Testing createNanoSession...');
            const session = await this.createNanoSession(promptApi, 'You are a test assistant.');
            const createTime = ((performance.now() - t0) / 1000).toFixed(2);
            console.log(`Session created successfully in ${createTime}s! Session:`, session);

            if (session.inputQuota !== undefined) {
                console.log('Input Quota (tokens):', session.inputQuota);
            }

            console.log('Testing prompt("Hello")...');
            const t1 = performance.now();
            const res = await session.prompt('Hello');
            const promptTime = ((performance.now() - t1) / 1000).toFixed(2);
            console.log(`Prompt response (${promptTime}s):`, res);

            session.destroy?.();
            console.log('=== [DIAGNOSTICS COMPLETE: SUCCESS] ===');
            return { success: true, availability, createTime, promptTime, response: res };
        } catch (err) {
            console.error('Diagnostic error:', err);
            console.log('=== [DIAGNOSTICS COMPLETE: FAILED] ===');
            return { success: false, availability, error: err.message };
        }
    }

    async handleGeminiNanoDirectStream(payload, assistantMessageDiv) {
        const model = this.models?.find(m => m.id === payload.modelId) || { label: 'Gemini Nano', id: 'gemini-nano' };
        const promptApi = window.LanguageModel || window.ai?.languageModel;

        if (!promptApi) {
            throw new Error('Prompt API მიუწვდომელია window ობიექტში. დარწმუნდით, რომ ჩართულია chrome://flags/#prompt-api-for-gemini-nano.');
        }

        // 0. Clean any stale offscreen sessions from prior versions to free on-device model service
        chrome.runtime.sendMessage({ type: 'STOP_ALL_OFFSCREEN_NANO' }).catch(() => {});

        // Setup unified AbortController for cancelation & timeouts
        const abortController = new AbortController();
        this.currentNanoAbort = abortController;

        const startTime = Date.now();
        let createTimeoutId = null;
        let downloadStallMode = false;
        let availabilityPollId = null;
        const NANO_STALL_MESSAGE =
            'Gemini Nano-ს ჩამოტვირთვა Chrome-ში გაჭედილია (90 წამია პროგრესი 0%-ზეა).\n' +
            'ეს Chrome-ის მხარის პრობლემაა და არა გაფართოების. შეამოწმეთ:\n' +
            '1. გახსენით chrome://on-device-internals → Model Status (ჩანს ჩამოტვირთვის რეალური სტატუსი და შეცდომა).\n' +
            '2. დისკზე საჭიროა მინიმუმ 22 GB თავისუფალი ადგილი (Chrome-ის მოთხოვნა).\n' +
            '3. ინტერნეტი უნდა იყოს unmetered (არა მობილური hotspot / ლიმიტიანი Wi-Fi).\n' +
            '4. chrome://components → Optimization Guide On Device Model → Check for update.\n' +
            '5. ბოლო ვარიანტი: Chrome-ის სრული გადატვირთვა (Relaunch).';
        const resetCreateTimeout = (timeoutMs = 60000) => {
            if (createTimeoutId) clearTimeout(createTimeoutId);
            createTimeoutId = setTimeout(() => {
                const msg = downloadStallMode
                    ? NANO_STALL_MESSAGE
                    : `Gemini Nano-ს სესიის შექმნას ${(timeoutMs / 1000).toFixed(0)} წამზე მეტი დასჭირდა და შეწყდა (Create Timeout).`;
                abortController.abort(new DOMException(msg, 'TimeoutError'));
            }, timeoutMs);
        };
        resetCreateTimeout(60000);

        // Find an alternate model to offer if downloading or error occurs
        const altModel = this.models?.find(m => m.id !== 'gemini-nano' && !m.serverEndpoint?.includes('chrome://ai') && (m.id.includes('flash') || m.id.includes('gemini') || m.id.includes('gpt')))
            || this.models?.find(m => m.id !== 'gemini-nano' && !m.serverEndpoint?.includes('chrome://ai'))
            || null;

        const onSwitchToAltModel = () => {
            abortController.abort(new DOMException('User switched to alternate model', 'AbortError'));
            this.destroyNanoPhaseTracker(assistantMessageDiv);
            if (altModel) {
                if (this.modelSelectorInstance) {
                    this.modelSelectorInstance.selectModel(altModel.id);
                } else if (this.elements.modelSelector) {
                    this.elements.modelSelector.value = altModel.id;
                    this.handleModelChange(altModel.id);
                }
            }
            if (payload && payload.userPrompt) {
                this.elements.userInput.value = payload.userPrompt;
                this.handleSendMessage();
            }
        };

        try {
            // 1. Availability check with expected language to avoid Chrome warning
            const langOptions = {
                expectedInputs: [{ type: 'text', languages: ['en'] }],
                expectedOutputs: [{ type: 'text', languages: ['en'] }]
            };
            let availability = 'readily';
            if (typeof promptApi.availability === 'function') {
                try {
                    availability = await promptApi.availability(langOptions);
                } catch (_) {
                    try { availability = await promptApi.availability(); } catch (_) {}
                }
            } else if (typeof promptApi.capabilities === 'function') {
                try {
                    const caps = await promptApi.capabilities(langOptions);
                    availability = caps.available;
                } catch (_) {
                    try {
                        const caps = await promptApi.capabilities();
                        availability = caps.available;
                    } catch (_) {}
                }
            }
            console.log('[NANO] Availability state:', availability);

            if (availability === 'no' || availability === 'unavailable') {
                throw new Error(
                    'Gemini Nano (Prompt API) მიუწვდომელია თქვენს ბრაუზერში.\n\n' +
                    'გასააქტიურებლად:\n' +
                    '1. chrome://flags/#prompt-api-for-gemini-nano -> Enabled\n' +
                    '2. chrome://flags/#optimization-guide-on-device-model -> Enabled BypassPerfRequirement\n' +
                    '3. გადატვირთეთ Chrome (Relaunch) და chrome://components-ში შეამოწმეთ Optimization Guide On Device Model.'
                );
            }

            const isDownloading = (availability === 'downloading');

            // If model needs downloading, present honest download card with user activation button
            if (availability === 'downloadable' || availability === 'after-download') {
                clearTimeout(createTimeoutId);
                const tracker = this.renderNanoPhaseTracker(assistantMessageDiv);
                const phaseList = tracker.querySelector('.nano-phase-list');
                if (phaseList) {
                    const altHtml = altModel ? `
                        <button type="button" class="nano-switch-alt-prompt-btn kc-btn" style="background: #3b82f6; color: #fff; padding: 6px 14px; border-radius: 6px; font-weight: 600; font-size: 12px; cursor: pointer; border: none; display: inline-flex; align-items: center; gap: 6px;">
                            <span>🔄 სცადე ${escapeHtml(altModel.label)}-ით</span>
                        </button>
                    ` : '';

                    phaseList.innerHTML = `
                        <div style="padding: 10px 4px;">
                            <div style="font-weight: 600; font-size: 13px; margin-bottom: 5px; color: var(--text-color, #1e293b);">📥 საჭიროა Gemini Nano-ს ერთჯერადი ჩამოტვირთვა</div>
                            <div style="font-size: 12px; color: var(--text-secondary, #64748b); margin-bottom: 10px; line-height: 1.45;">
                                Chrome-ის On-Device მოდელი ჯერ არ არის გადმოწერილი (~2–4 GB). ჩამოტვირთვის შემდეგ მოდელი იმუშავებს სრულიად უფასოდ, ოფლაინში და მაღალი სიჩქარით.
                            </div>
                            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                                <button type="button" class="nano-start-download-btn kc-btn" style="background: #10b981; color: #fff; padding: 6px 14px; border-radius: 6px; font-weight: 600; font-size: 12px; cursor: pointer; border: none; display: inline-flex; align-items: center; gap: 6px;">
                                    <span>📥 Gemini Nano-ს ჩამოტვირთვა</span>
                                </button>
                                ${altHtml}
                            </div>
                        </div>
                    `;

                    const downloadBtn = phaseList.querySelector('.nano-start-download-btn');
                    if (downloadBtn) {
                        downloadBtn.addEventListener('click', async () => {
                            downloadBtn.disabled = true;
                            downloadBtn.innerHTML = '<span class="nano-spinner" style="display:inline-block;width:10px;height:10px;border:2px solid #fff;border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite;"></span><span>იტვირთება...</span>';
                            // Re-trigger execution now with fresh user activation!
                            await this.handleGeminiNanoDirectStream(payload, assistantMessageDiv);
                        }, { once: true });
                    }

                    const switchAltBtn = phaseList.querySelector('.nano-switch-alt-prompt-btn');
                    if (switchAltBtn && altModel) {
                        switchAltBtn.addEventListener('click', onSwitchToAltModel, { once: true });
                    }
                }
                return;
            }

            // If actively downloading: stall watchdog (90s without any progress => abort with diagnosis)
            if (isDownloading) {
                downloadStallMode = true;
                resetCreateTimeout(90000);
                this.renderNanoDownloadCard(assistantMessageDiv, {
                    altModel,
                    onSwitchAlt: onSwitchToAltModel,
                    initialPercent: 0,
                    initialStatusText: 'Chrome-ის ფონური სერვისი იწერს მოდელს (~2–4 GB)...'
                });

                // Poll availability: if Chrome finishes downloading in the background, stop stall-watchdog
                if (typeof promptApi.availability === 'function') {
                    availabilityPollId = setInterval(async () => {
                        try {
                            const st = await promptApi.availability(langOptions);
                            if (st === 'available' || st === 'readily') {
                                clearInterval(availabilityPollId);
                                availabilityPollId = null;
                                downloadStallMode = false;
                                resetCreateTimeout(60000); // model on disk now, allow normal load time
                                this.updateNanoDownloadProgress(assistantMessageDiv, 1, 1);
                            }
                        } catch (_) {}
                    }, 5000);
                }
            }

            // 2. Fetch page context / YouTube transcript if needed (with 8s timeout safeguard)
            let pageContextText = '';
            const tContextStart = Date.now();
            if (payload.shouldAnalyzePageContent && payload.tabId && payload.tabUrl) {
                this.setNanoPhase(assistantMessageDiv, 'context', 'გვერდის კონტექსტის / YouTube ტრანსკრიპტის ამოღება...', 'active');
                try {
                    const analysisPromise = chrome.runtime.sendMessage({
                        type: 'ANALYZE_PAGE_CONTENT',
                        payload: { tabId: payload.tabId, tabUrl: payload.tabUrl }
                    });
                    const timeoutPromise = new Promise(resolve => setTimeout(() => resolve({ success: false, timeout: true }), 8000));
                    const analysisResult = await Promise.race([analysisPromise, timeoutPromise]);

                    const ctxElapsed = (Date.now() - tContextStart) / 1000;
                    if (analysisResult && analysisResult.success && analysisResult.content) {
                        pageContextText = analysisResult.content.substring(0, 5000);
                        this.setNanoPhase(assistantMessageDiv, 'context', `ტრანსკრიპტი მიღებულია (${pageContextText.length} სიმბოლო)`, 'done', ctxElapsed);
                    } else if (analysisResult && analysisResult.timeout) {
                        console.warn('[GEMINI_NANO] Context extraction timed out, proceeding without page context.');
                        this.setNanoPhase(assistantMessageDiv, 'context', 'ტრანსკრიპტის ამოღება დაყოვნდა, გრძელდება პირდაპირ', 'done', ctxElapsed);
                    } else {
                        this.setNanoPhase(assistantMessageDiv, 'context', 'კონტექსტის გარეშე', 'done', ctxElapsed);
                    }
                } catch (err) {
                    console.warn('[GEMINI_NANO] Context extraction error:', err);
                    this.setNanoPhase(assistantMessageDiv, 'context', 'კონტექსტის შეცდომა, გრძელდება პირდაპირ', 'done', (Date.now() - tContextStart) / 1000);
                }
            }

            // 3. Sliding window prompt construction (Nano context budget: ~4,096 tokens)
            const systemPrompt = model.systemPrompt || 'You are a helpful, precise on-device assistant powered by Chrome Gemini Nano. Answer concisely and format your response in clean Markdown.';

            let historyText = '';
            if (Array.isArray(payload.conversationHistory) && payload.conversationHistory.length > 0) {
                const recent = payload.conversationHistory.slice(-6);
                const historyParts = [];
                let runningChars = 0;
                for (let i = recent.length - 1; i >= 0; i--) {
                    const msg = recent[i];
                    if (!msg || !msg.content || msg.role === 'system') continue;
                    const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
                    if (runningChars + text.length > 3500) break;
                    runningChars += text.length;
                    historyParts.unshift(`${msg.role === 'user' ? 'User' : 'Assistant'}: ${text}`);
                }
                historyText = historyParts.join('\n\n');
            }

            let fullPrompt = '';
            if (pageContextText) {
                fullPrompt += `[Webpage Context from ${payload.tabUrl || 'page'}]\n${pageContextText}\n\n`;
            }
            if (historyText) {
                fullPrompt += `[Conversation History]\n${historyText}\n\n`;
            }
            fullPrompt += `[User Request]\n${payload.userPrompt}`;

            const estimatedPromptTokens = Math.max(10, Math.ceil(fullPrompt.length / 4));

            // 4. Create or reuse on-device LanguageModel session (with download monitoring & timeout)
            const tInitStart = Date.now();
            this.setNanoPhase(assistantMessageDiv, 'init', isDownloading ? 'Gemini Nano-ს ჩამოტვირთვა და ინიციალიზება...' : 'Gemini Nano მოდელის ინიციალიზება...', 'active');

            const monitorCallback = (m) => {
                if (m && typeof m.addEventListener === 'function') {
                    m.addEventListener('downloadprogress', (e) => {
                        if (downloadStallMode) resetCreateTimeout(90000); // progress arrived -> reset stall watchdog
                        this.updateNanoDownloadProgress(assistantMessageDiv, e.loaded, e.total);
                        const percent = (e.total && e.total > 0) ? Math.round((e.loaded / e.total) * 100) : 0;
                        this.setNanoPhase(assistantMessageDiv, 'init', `მოდელის ჩამოტვირთვა: ${percent}%...`, 'active');
                    });
                }
            };

            const session = await this.getNanoSession(promptApi, systemPrompt, {
                signal: abortController.signal,
                monitor: monitorCallback
            });

            clearTimeout(createTimeoutId);
            createTimeoutId = null;
            if (availabilityPollId) { clearInterval(availabilityPollId); availabilityPollId = null; }
            downloadStallMode = false;
            assistantMessageDiv?.querySelector('.nano-download-card')?.remove();

            this.currentNanoSession = session;
            const initElapsed = (Date.now() - tInitStart) / 1000;
            this.setNanoPhase(assistantMessageDiv, 'init', isDownloading ? 'მოდელი წარმატებით ჩამოიტვირთა და მზადაა' : 'მოდელი ჩატვირთულია და მზადაა', 'done', initElapsed);

            // Quota check: if session exposes measureInputUsage / inputQuota, ensure prompt fits
            try {
                if (typeof session.measureInputUsage === 'function' && session.inputQuota) {
                    const usage = await session.measureInputUsage(fullPrompt);
                    console.log(`[NANO] Measured input tokens: ${usage} / ${session.inputQuota}`);
                    if (usage > session.inputQuota * 0.85 && pageContextText) {
                        // Trim page context to fit comfortably within quota
                        pageContextText = pageContextText.substring(0, Math.round(pageContextText.length * 0.5));
                        fullPrompt = `[Webpage Context from ${payload.tabUrl || 'page'}]\n${pageContextText}\n\n[User Request]\n${payload.userPrompt}`;
                        console.log('[NANO] Prompt trimmed to fit within model quota.');
                    }
                }
            } catch (_) {}

            // 5. Stream response with First-Token Watchdog
            const tPrefillStart = Date.now();
            this.setNanoPhase(assistantMessageDiv, 'prefill', `კონტექსტის ანალიზი (${estimatedPromptTokens.toLocaleString()} tokens)...`, 'active');

            let stream = null;
            try {
                if (typeof session.promptStreaming === 'function') {
                    stream = session.promptStreaming(fullPrompt, { signal: abortController.signal });
                }
            } catch (streamErr) {
                if (streamErr.name === 'AbortError') throw streamErr;
                console.warn('[NANO] promptStreaming failed, fallback to prompt():', streamErr);
            }

            let accumulatedText = '';
            let firstTokenReceived = false;
            const genStartTime = Date.now();

            // 60-second First-Token Watchdog
            const watchdogTimer = setTimeout(() => {
                if (!firstTokenReceived) {
                    abortController.abort(new DOMException('Gemini Nano-მ 60 წამის განმავლობაში პირველი ტოკენი ვერ დააბრუნა (On-device prefill timeout).', 'TimeoutError'));
                }
            }, 60000);

            if (stream && typeof stream.getReader === 'function') {
                const reader = stream.getReader();
                let previousText = '';
                while (!this.stopGeneration) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    const chunk = value || '';
                    let delta = '';
                    if (chunk.startsWith(previousText)) {
                        delta = chunk.slice(previousText.length);
                        previousText = chunk;
                    } else {
                        delta = chunk;
                        previousText += chunk;
                    }

                    if (delta) {
                        if (!firstTokenReceived) {
                            firstTokenReceived = true;
                            clearTimeout(watchdogTimer);
                            const prefillElapsed = (Date.now() - tPrefillStart) / 1000;
                            this.setNanoPhase(assistantMessageDiv, 'prefill', `კონტექსტი დამუშავებულია (${estimatedPromptTokens.toLocaleString()} tok)`, 'done', prefillElapsed);
                            this.setNanoPhase(assistantMessageDiv, 'generate', 'პასუხის გენერაცია...', 'active');
                            // Smoothly replace phase tracker with message content container
                            this.destroyNanoPhaseTracker(assistantMessageDiv);
                        }
                        accumulatedText += delta;
                        this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
                    }
                }
            } else if (stream && typeof stream[Symbol.asyncIterator] === 'function') {
                let previousText = '';
                for await (const chunk of stream) {
                    if (this.stopGeneration) break;
                    const textChunk = chunk || '';
                    let delta = '';
                    if (textChunk.startsWith(previousText)) {
                        delta = textChunk.slice(previousText.length);
                        previousText = textChunk;
                    } else {
                        delta = textChunk;
                        previousText += textChunk;
                    }

                    if (delta) {
                        if (!firstTokenReceived) {
                            firstTokenReceived = true;
                            clearTimeout(watchdogTimer);
                            this.destroyNanoPhaseTracker(assistantMessageDiv);
                        }
                        accumulatedText += delta;
                        this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
                    }
                }
            } else {
                // Non-streaming fallback
                this.setNanoPhase(assistantMessageDiv, 'generate', 'სინქრონული გენერაცია...', 'active');
                const result = await session.prompt(fullPrompt, { signal: abortController.signal });
                clearTimeout(watchdogTimer);
                accumulatedText = result || '';
                this.destroyNanoPhaseTracker(assistantMessageDiv);
                this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
            }

            clearTimeout(watchdogTimer);

            const genDurationSec = Math.max(0.1, (Date.now() - genStartTime) / 1000);
            const completionTokens = Math.max(1, Math.round(accumulatedText.length / 4));
            const speed = completionTokens / genDurationSec;

            const metrics = {
                totalTokens: estimatedPromptTokens + completionTokens,
                promptTokens: estimatedPromptTokens,
                completionTokens: completionTokens,
                cost: 0,
                speed: speed,
                durationInSeconds: genDurationSec,
                finishReason: 'stop',
                isLocal: true,
                onDevice: true
            };

            const parsedResult = this.tryParseFollowUpQuestions(accumulatedText);
            let mainContent = parsedResult.mainContent;
            let followUpQuestions = parsedResult.questions;

            this.finishStreamingMessage(assistantMessageDiv, mainContent, metrics);
            if (followUpQuestions && followUpQuestions.length > 0 && this.enableSuggestedQuestions) {
                this.displayFollowUpQuestions(followUpQuestions, assistantMessageDiv);
            }

            const assistantMessageEntry = { role: 'assistant', content: mainContent, metrics };
            this.conversationHistory.push(assistantMessageEntry);
            await this.saveChat();

        } catch (err) {
            if (createTimeoutId) clearTimeout(createTimeoutId);
            this.destroyNanoPhaseTracker(assistantMessageDiv);

            if (err.name === 'AbortError' && this.stopGeneration) {
                console.log('[NANO] Generation cleanly stopped by user.');
                if (accumulatedText) {
                    this.finishStreamingMessage(assistantMessageDiv, accumulatedText);
                }
                return;
            }

            console.error('[GEMINI_NANO] Direct stream error:', err);
            this.handleChatError(err, payload, assistantMessageDiv);
        } finally {
            if (createTimeoutId) clearTimeout(createTimeoutId);
            if (availabilityPollId) clearInterval(availabilityPollId);
            this.currentNanoAbort = null;
            this.isGenerating = false;
            this.toggleStopButton(false);
        }
    }

    handleChatError(error, payload, assistantMessageDiv) {
        const errorText = error.message || String(error);
        if (assistantMessageDiv) {
            const loadingIndicator = assistantMessageDiv.querySelector('#loading-indicator');
            if (loadingIndicator) loadingIndicator.remove();
        }

        const errorDiv = document.createElement('div');
        errorDiv.className = 'error-box-with-action';
        errorDiv.style.cssText = 'padding: 12px 14px; margin: 8px 0; border-radius: 8px; background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); color: #ef4444; font-size: 13px; line-height: 1.5;';

        const lines = errorText.split('\n').map(l => l.trim()).filter(Boolean);
        const formattedErr = lines.map(line => `<div>${escapeHtml(line)}</div>`).join('');

        let html = `<div style="font-weight: 600; margin-bottom: 4px;">⚠️ შეცდომა</div>${formattedErr}`;

        // Find an alternate model to offer
        const altModel = this.models.find(m => m.id !== payload?.modelId && m.id !== 'gemini-nano' && !m.serverEndpoint?.includes('chrome://ai'));
        if (altModel) {
            html += `
                <div style="margin-top: 10px; padding-top: 8px; border-top: 1px dashed rgba(239, 68, 68, 0.2); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                    <span style="color: var(--text-secondary, #64748b); font-size: 12px;">გსურთ შეკითხვის გადაგზავნა სხვა მოდელზე?</span>
                    <button type="button" class="retry-with-alt-model-btn kc-btn" style="font-size: 12px; padding: 4px 10px; background: #3b82f6; color: #fff; border: none; border-radius: 4px; cursor: pointer;">
                        🔄 სცადე ${escapeHtml(altModel.label)}-ით
                    </button>
                </div>
            `;
        }

        errorDiv.innerHTML = html;

        const retryBtn = errorDiv.querySelector('.retry-with-alt-model-btn');
        if (retryBtn && altModel) {
            retryBtn.addEventListener('click', async () => {
                errorDiv.remove();
                if (this.modelSelectorInstance) {
                    this.modelSelectorInstance.selectModel(altModel.id);
                } else if (this.elements.modelSelector) {
                    this.elements.modelSelector.value = altModel.id;
                    this.handleModelChange(altModel.id);
                }
                if (payload && payload.userPrompt) {
                    this.elements.userInput.value = payload.userPrompt;
                    this.handleSendMessage();
                }
            });
        }

        if (assistantMessageDiv) {
            assistantMessageDiv.appendChild(errorDiv);
        } else {
            this.elements.chatArea.appendChild(errorDiv);
        }

        if (this.autoScroll) {
            this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
        }
    }

    autoResizeTextarea(textarea) {
        if (!textarea) return;
        const prevScrollTop = textarea.scrollTop;
        
        // Temporarily reset height to auto to recalculate true scrollHeight
        textarea.style.height = 'auto';

        const style = window.getComputedStyle(textarea);
        const isBorderBox = style.boxSizing === 'border-box';
        const borderTop = parseFloat(style.borderTopWidth) || 0;
        const borderBottom = parseFloat(style.borderBottomWidth) || 0;
        const borderTotal = isBorderBox ? (borderTop + borderBottom) : 0;

        const minHeight = parseFloat(style.minHeight) || 38;
        const maxHeight = parseFloat(style.maxHeight) || 280;

        const contentHeight = textarea.scrollHeight + borderTotal;
        const newHeight = Math.min(Math.max(contentHeight, minHeight), maxHeight);

        textarea.style.height = `${newHeight}px`;

        if (contentHeight > maxHeight) {
            textarea.style.overflowY = 'auto';
        } else {
            textarea.style.overflowY = 'hidden';
        }

        textarea.scrollTop = prevScrollTop;
    }

    async handleStreamingResponse(assistantMessageDiv, initialContent = '') {
        let accumulatedText = initialContent;
        const streamStartTime = Date.now();
        let streamMetrics = null;
        let webSources = [];

        // If we have initial content, update UI immediately
        if (accumulatedText) {
            this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
        }

        try {
            let streamComplete = false;
            while (!streamComplete && !this.stopGeneration) {
                const streamChunk = await chrome.runtime.sendMessage({
                    type: 'FETCH_NEXT_STREAM_CHUNK',
                    payload: { streamId: this.activeStreamId } // Use active stream ID
                });

                if (streamChunk.metrics) {
                    streamMetrics = streamChunk.metrics;
                }

                if (streamChunk.webSources && Array.isArray(streamChunk.webSources) && streamChunk.webSources.length > 0) {
                    webSources = streamChunk.webSources;
                }

                if (!streamChunk.success) {
                    if (accumulatedText.length > 0) {
                        streamComplete = true;
                        break;
                    }
                    throw new Error(streamChunk.error || 'Streaming error');
                }

                if (streamChunk.initialContent && accumulatedText === '') {
                    // Fallback if initialContent wasn't passed but is in first chunk (unlikely with current logic but safe)
                    accumulatedText = streamChunk.initialContent;
                }

                if (streamChunk.chunk) {
                    if (this.isPromptProcessing) {
                        this.stopPromptProcessingProgress(true);
                    }
                    accumulatedText += streamChunk.chunk;
                    this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
                }

                if (streamChunk.done) {
                    streamComplete = true;
                }
            }
        } catch (error) {
            if (this.isPromptProcessing) {
                this.stopPromptProcessingProgress(false);
            }
            console.error('Error during streaming response:', error);

            // Even if error, finalize what we have so far to ensure proper formatting/rescue
            if (accumulatedText) {
                this.finishStreamingMessage(assistantMessageDiv, accumulatedText, streamMetrics);
            }

            this.displayMessage(`Streaming error: ${error.message}`, 'system');
            return; // Exit early on error
        } finally {
            // Always notify the background script to clean up and log the stream.
            if (this.activeStreamId) {
                try {
                    const stopRes = await chrome.runtime.sendMessage({
                        type: 'STOP_STREAMING',
                        payload: { streamId: this.activeStreamId }
                    });
                    if (stopRes && stopRes.metrics && !streamMetrics) {
                        streamMetrics = stopRes.metrics;
                    }
                } catch (e) {
                    console.warn("Could not send stop streaming message on completion", e);
                }
            }
        }

        // Fallback metrics calculation if not supplied by background
        if (!streamMetrics && accumulatedText) {
            const durationInSeconds = Math.max(0.1, (Date.now() - streamStartTime) / 1000);
            const completionTokens = Math.max(1, Math.round(accumulatedText.length / 4));
            const promptTokens = Math.max(1, Math.round((this.elements.userInput?.value?.length || 50) / 4));
            const speed = durationInSeconds > 0 ? (completionTokens / durationInSeconds) : 0;
            const model = this.models ? this.models.find(m => m.id === this.selectedModelId) : null;
            let cost = 0;
            if (model && (model.promptTokenCost || model.completionTokenCost)) {
                cost = ((promptTokens / 1000000) * (model.promptTokenCost || 0)) +
                       ((completionTokens / 1000000) * (model.completionTokenCost || 0));
            }
            streamMetrics = {
                cost: cost,
                speed: speed,
                promptTokens: promptTokens,
                completionTokens: completionTokens,
                totalTokens: promptTokens + completionTokens,
                durationInSeconds: durationInSeconds
            };
        }

        // Process final text for follow-up questions using the updated tryParseFollowUpQuestions
        const parsedResult = this.tryParseFollowUpQuestions(accumulatedText);
        let mainContent = parsedResult.mainContent;
        let followUpQuestions = parsedResult.questions;

        this.finishStreamingMessage(assistantMessageDiv, mainContent, streamMetrics);
        if (webSources && webSources.length > 0) {
            this.displayWebSources(webSources, assistantMessageDiv);
        }
        if (followUpQuestions.length > 0) {
            this.displayFollowUpQuestions(followUpQuestions, assistantMessageDiv);
        }

        const assistantMessageEntry = { role: 'assistant', content: mainContent, metrics: streamMetrics };
        if (webSources && webSources.length > 0) {
            assistantMessageEntry.webSources = webSources;
        }
        if (followUpQuestions.length > 0) {
            assistantMessageEntry.followUpQuestions = followUpQuestions;
        }
        this.conversationHistory.push(assistantMessageEntry);
        this.saveChat(); // Save chat history after streaming completes

        // Auto-read response with TTS if enabled
        if (this.autoReadTts && !this.stopGeneration && mainContent) {
            const ttsBtn = assistantMessageDiv.querySelector('.tts-btn');
            if (ttsBtn) {
                this.handleTtsPlay(ttsBtn, mainContent);
            }
        }
    }

    tryParseFollowUpQuestions(fullText) {
        let mainContent = fullText;
        let questions = [];

        if (!this.enableSuggestedQuestions || !fullText) {
            return { mainContent, questions };
        }

        // Strategy 1: Explicit Separator Strategy (JSON)
        const separator = '---FOLLOW_UP_QUESTIONS---';
        if (fullText.includes(separator)) {
            const parts = fullText.split(separator);
            const potentialMain = parts[0].trim();
            const jsonPart = parts[1].trim();

            try {
                const cleanJson = jsonPart.replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
                const data = JSON.parse(cleanJson);
                if (data && data.questions && Array.isArray(data.questions)) {
                    const validQs = data.questions
                        .map(q => typeof q === 'string' ? q.replace(/^["'*]+|["'*]+$/g, '').trim() : '')
                        .filter(q => q.length > 3);
                    if (validQs.length > 0) {
                        return { mainContent: potentialMain, questions: validQs };
                    }
                }
            } catch (e) {
                console.warn('Failed to parse explicit follow-up questions JSON:', e);
            }
        }

        // Strategy 2: Header + list detection (resilient to all model headers, bullets, bold, pleasantries)
        const lines = fullText.split('\n');
        let headerIndex = -1;

        const headerRegex = /^(?:#{1,4}\s*|\*{1,2})?(?:Suggested|Follow-up|Follow\s*up|Possible|Recommended|Further|Related|Relevant)?\s*Questions?(?:\s+(?:you\s+(?:might|can|could)\s+ask|the\s+user\s+might\s+ask|to\s+consider))?[\*\:]*$/i;
        const hereAreRegex = /^Here\s+are\s+(?:some|a\s+few|three|\d+)?\s*(?:suggested|follow-up|follow\s*up)?\s*questions?[\*\:]*$/i;

        for (let i = 0; i < lines.length; i++) {
            const lineClean = lines[i].trim();
            if (!lineClean) continue;
            if (headerRegex.test(lineClean) || hereAreRegex.test(lineClean)) {
                if (i > 0 || lines.length <= 6) {
                    headerIndex = i;
                }
            }
        }

        const bulletPattern = /^(?:[-*+•⁃◦▪▫–—]|\(?\d+[\.\)])\s*(.+)$/;
        const trailingClosings = /^(?:Let\s+me\s+know|Hope\s+this\s+helps|Hope\s+that\s+helps|Feel\s+free\s+to\s+ask|Please\s+let\s+me\s+know|If\s+you\s+(?:have|need)|Do\s+you\s+need|Would\s+you\s+like)/i;

        if (headerIndex !== -1) {
            const qLines = [];
            const trailingLines = [];
            let questionsDone = false;

            for (let j = headerIndex + 1; j < lines.length; j++) {
                const l = lines[j].trim();
                if (!l) continue;

                const match = l.match(bulletPattern);
                if (match && !questionsDone) {
                    let qText = match[1].trim();
                    // Strip enclosing markdown bold / italics / quotes
                    qText = qText.replace(/^\*+|\*+$/g, '').trim();
                    qText = qText.replace(/^["'“‘]|["'”’]$/g, '').trim();
                    // Strip optional leading 'Question 1:'
                    qText = qText.replace(/^Question\s*\d+[\:\.]?\s*/i, '').trim();
                    if (qText.length > 3) {
                        qLines.push(qText);
                    }
                } else {
                    questionsDone = true;
                    trailingLines.push(lines[j]);
                }
            }

            if (qLines.length >= 1) {
                const beforeHeader = lines.slice(0, headerIndex).join('\n').trim();
                const cleanTrailing = trailingLines.filter(t => !trailingClosings.test(t.trim()));
                if (cleanTrailing.length > 0) {
                    mainContent = (beforeHeader + '\n\n' + cleanTrailing.join('\n')).trim();
                } else {
                    mainContent = beforeHeader;
                }
                questions = qLines;
                return { mainContent: mainContent.trim(), questions };
            }
        }

        // Strategy 3: Bottom-up fallback (for models that output bullet questions without explicit header)
        const fallbackQuestions = [];
        let questionStartIndex = -1;
        for (let j = lines.length - 1; j >= 0; j--) {
            const l = lines[j].trim();
            if (!l) continue;

            const match = l.match(bulletPattern);
            if (match) {
                let qText = match[1].trim().replace(/^\*+|\*+$/g, '').replace(/^["'“‘]|["'”’]$/g, '').trim();
                if (qText.endsWith('?') && qText.length > 6) {
                    fallbackQuestions.unshift(qText);
                    questionStartIndex = j;
                    continue;
                }
            }
            if (fallbackQuestions.length > 0) break;
        }

        if (fallbackQuestions.length >= 2 && questionStartIndex > 0) {
            const potentialMain = lines.slice(0, questionStartIndex).join('\n').trim();
            if (potentialMain.length > 10) {
                return { mainContent: potentialMain, questions: fallbackQuestions };
            }
        }

        return { mainContent: mainContent.trim(), questions };
    }

    formatMessageContent(text, isFinal = false) {
        let thinkingElement = null;
        let contentToRender = text;

        // Unified logic for thinking blocks:
        const thinkingBlocks = [];
        let lastEndIndex = 0;
        let match;

        // Regex to find all <think> blocks
        // Strict: only match <think> if it's at the start of the string or preceded by a newline
        const thinkRegex = /(?:^|\n)<(think|thinking)\b[^>]*>([\s\S]*?)<\/\1>/gi;

        while ((match = thinkRegex.exec(text)) !== null) {
            thinkingBlocks.push(match[2]);
            // update lastEndIndex to the end of the current match
            lastEndIndex = match.index + match[0].length;
        }

        // If we found complete thinking blocks
        if (thinkingBlocks.length > 0) {
            // contentToRender should be everything AFTER the last thinking block
            // This assumes thinking blocks always come FIRST or interspersed, and we want to strip them all out.
            // If they are interspersed, this simple slice is wrong. We need to replace them in the text.

            // Correct approach: Replace all valid think blocks with empty string to get contentToRender
            contentToRender = text.replace(thinkRegex, '').trim();
        }

        // Fast, zero-backtracking detection of unclosed thinking tag during streaming
        const openTagMatch = contentToRender.match(/(?:^|\n)<(think|thinking)\b[^>]*>/i);
        if (openTagMatch) {
            const openTagIndex = openTagMatch.index + (openTagMatch[0].startsWith('\n') ? 1 : 0);
            const tagLength = openTagMatch[0].length - (openTagMatch[0].startsWith('\n') ? 1 : 0);
            const partialContent = contentToRender.slice(openTagIndex + tagLength);
            contentToRender = contentToRender.slice(0, openTagIndex).trim();
            thinkingBlocks.push(partialContent);
        }

        if (thinkingBlocks.length > 0) {
            thinkingElement = document.createElement('details');
            thinkingElement.className = 'thinking-details';
            if (!isFinal) thinkingElement.open = true;

            const summary = document.createElement('summary');
            
            const pulse = document.createElement('span');
            pulse.className = 'thinking-pulse-dot';
            if (isFinal) {
                pulse.style.animation = 'none';
                pulse.style.opacity = '0.7';
            }
            summary.appendChild(pulse);

            const label = document.createElement('span');
            label.textContent = isFinal ? 'Thought Process' : 'Thinking...';
            summary.appendChild(label);

            const totalChars = thinkingBlocks.reduce((sum, b) => sum + b.length, 0);
            if (totalChars > 0) {
                const tokenPill = document.createElement('span');
                tokenPill.className = 'thinking-timer-pill';
                const estTokens = Math.max(1, Math.round(totalChars / 4));
                tokenPill.textContent = isFinal ? `${estTokens} tokens` : 'thinking';
                summary.appendChild(tokenPill);
            }

            thinkingElement.appendChild(summary);

            const container = document.createElement('div');
            container.className = 'thinking-content';
            thinkingBlocks.forEach(b => {
                const div = document.createElement('div');
                div.className = 'thinking-block';
                div.textContent = b;
                container.appendChild(div);
            });
            thinkingElement.appendChild(container);
        }

        // Clean up any remaining orphan think/thinking tags (opening or closing)
        contentToRender = contentToRender.replace(/<\/?(think|thinking)\b[^>]*>/gi, '').trim();

        return {
            html: markdownToHtml(contentToRender, isFinal),
            thinkingElement: thinkingElement
        };
    }

    handleApiResponse(response, assistantMessageDiv) {
        if (this.isPromptProcessing) {
            this.stopPromptProcessingProgress(false);
        }
        assistantMessageDiv.classList.remove('loading');
        // Remove loading indicator if present, preserve header
        const loadingIndicator = assistantMessageDiv.querySelector('#loading-indicator');
        if (loadingIndicator) {
            loadingIndicator.remove();
        }

        if (response.success) {
            this.renderMessageContent(assistantMessageDiv, response.data, 'assistant', response.metrics);
            if (response.webSources && Array.isArray(response.webSources) && response.webSources.length > 0) {
                this.displayWebSources(response.webSources, assistantMessageDiv);
            }
            const assistantMessageEntry = { role: 'assistant', content: response.data, metrics: response.metrics };
            if (response.webSources && Array.isArray(response.webSources) && response.webSources.length > 0) {
                assistantMessageEntry.webSources = response.webSources;
            }
            this.conversationHistory.push(assistantMessageEntry);
            this.saveChat(); // Save chat history after API response

            // Auto-read response with TTS if enabled
            if (this.autoReadTts && !this.stopGeneration && response.data) {
                const ttsBtn = assistantMessageDiv.querySelector('.tts-btn');
                if (ttsBtn) {
                    this.handleTtsPlay(ttsBtn, response.data);
                }
            }
        } else {
            this.displayMessage(`Error: ${response.error}`, 'system');
        }

        const thinkingContainer = assistantMessageDiv.querySelector('.thinking-container');
        if (thinkingContainer) {
            thinkingContainer.classList.remove('thinking-active');
        }
    }

    // Save the current state of the chat to history
    async saveChat() {
        if (this.conversationHistory.length === 0) return;

        const firstUserMessage = this.conversationHistory.find(msg => msg.role === 'user');
        const chatTitle = firstUserMessage ? firstUserMessage.content.substring(0, 50) + '...' : 'New Chat';

        const chatData = {
            id: this.currentChatId, // Pass the current ID, which might be null for a new chat
            title: chatTitle,
            messages: this.conversationHistory,
            modelId: this.selectedModelId // Store the model ID
        };

        try {
            const response = await chrome.runtime.sendMessage({ type: 'SAVE_CHAT_HISTORY', payload: chatData });
            if (response.success && response.chatId) {
                this.currentChatId = response.chatId; // Update the ID for subsequent saves
            }
        } catch (error) {
            console.error('Error sending chat history to background script:', error);
        }
    }

    displayMessage(text, sender, isLoading = false, metrics = null) {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message', 'chat-message', `${sender}-message`);

        if (isLoading) {
            messageDiv.innerHTML = '<div id="loading-indicator"><span></span><span></span><span></span></div>';
        } else {
            this.renderMessageContent(messageDiv, text, sender, metrics);
        }

        this.elements.chatArea.appendChild(messageDiv);

        if (sender === 'user') {
            this.setupCollapsiblePrompt(messageDiv);
        }

        const thinkingContainer = messageDiv.querySelector('.thinking-container');
        if (thinkingContainer) {
            thinkingContainer.classList.add('thinking-active');
        }

        if (this.autoScroll) {
            this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
        }
        return messageDiv;
    }

    renderMessageContent(div, text, sender, metrics = null) {
        // Find or create content wrapper
        let contentWrapper = div.querySelector('.message-content');
        if (!contentWrapper) {
            contentWrapper = document.createElement('div');
            contentWrapper.className = 'message-content';
            div.appendChild(contentWrapper);
        }

        let contentToRender = text;
        let parsedQuestions = null;
        if (sender === 'assistant' && this.enableSuggestedQuestions && text) {
            const parsed = this.tryParseFollowUpQuestions(text);
            if (parsed.questions && parsed.questions.length > 0) {
                contentToRender = parsed.mainContent;
                parsedQuestions = parsed.questions;
            }
        }

        const formatted = this.formatMessageContent(contentToRender, true);

        // Handle Thinking Element
        let existingThinking = contentWrapper.querySelector('.thinking-details');
        if (formatted.thinkingElement) {
            if (existingThinking) {
                // Update existing thinking content instead of replacing
                const existingContent = existingThinking.querySelector('.thinking-content');
                const newContent = formatted.thinkingElement.querySelector('.thinking-content');
                if (existingContent && newContent) {
                    // Only auto-scroll if the user is truly at the bottom (within 20px)
                    // This prevents fighting with the user when they scroll up to read.
                    const isAtBottom = existingContent.scrollHeight - existingContent.scrollTop - existingContent.clientHeight < 20;

                    existingContent.innerHTML = newContent.innerHTML;

                    if (isAtBottom) {
                        existingContent.scrollTop = existingContent.scrollHeight;
                    }
                }
                // Sync summary or open state if needed
                if (formatted.thinkingElement.open && !existingThinking.open) {
                    existingThinking.open = true;
                }
            } else {
                contentWrapper.prepend(formatted.thinkingElement);
                existingThinking = formatted.thinkingElement;
            }
        } else if (existingThinking) {
            existingThinking.remove();
        }

        // Handle Main Content
        let mainContentWrapper = contentWrapper.querySelector('.main-content-wrapper');
        if (!mainContentWrapper) {
            mainContentWrapper = document.createElement('div');
            mainContentWrapper.className = 'main-content-wrapper';
            contentWrapper.appendChild(mainContentWrapper);
        }
        mainContentWrapper.innerHTML = formatted.html;

        // Ensure actions are added or updated with metrics
        this.addMessageActions(div, contentToRender, sender, metrics);

        // If follow-up questions were detected in text, render them as interactive buttons
        if (parsedQuestions && parsedQuestions.length > 0) {
            this.displayFollowUpQuestions(parsedQuestions, div);
        }
    }

    addMessageActions(div, text, sender, metrics = null) {
        let actionsDiv = div.querySelector('.message-actions');
        if (!actionsDiv) {
            actionsDiv = document.createElement('div');
            actionsDiv.className = 'message-actions';
            div.appendChild(actionsDiv);
        }

        let buttonsGroup = actionsDiv.querySelector('.action-buttons-group');
        if (!buttonsGroup) {
            buttonsGroup = document.createElement('div');
            buttonsGroup.className = 'action-buttons-group';
            actionsDiv.appendChild(buttonsGroup);

            const copyBtn = document.createElement('button');
            copyBtn.className = 'action-btn copy-btn';
            copyBtn.title = 'Copy';
            copyBtn.innerHTML = getCopyIconSvg();
            copyBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                try {
                    const cleanText = stripThinkingTags(text);
                    await navigator.clipboard.writeText(cleanText);
                    copyBtn.innerHTML = getSuccessIconSvg();
                    copyBtn.title = 'Copied!';
                    setTimeout(() => {
                        copyBtn.innerHTML = getCopyIconSvg();
                        copyBtn.title = 'Copy';
                    }, 1500);
                } catch (error) {
                    console.warn('Failed to copy to clipboard:', error);
                    const cleanText = stripThinkingTags(text);
                    this.fallbackCopyToClipboard(cleanText);
                    copyBtn.innerHTML = getSuccessIconSvg();
                    copyBtn.title = 'Copied!';
                    setTimeout(() => {
                        copyBtn.innerHTML = getCopyIconSvg();
                        copyBtn.title = 'Copy';
                    }, 1500);
                }
            });
            buttonsGroup.appendChild(copyBtn);

            if (sender === 'assistant') {
                const regenBtn = document.createElement('button');
                regenBtn.className = 'action-btn regen-btn';
                regenBtn.title = 'Regenerate';
                regenBtn.innerHTML = getRegenerateIconSvg();
                regenBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    this.handleRegenerate(div, text);
                });
                buttonsGroup.appendChild(regenBtn);

                const ttsBtn = document.createElement('button');
                ttsBtn.className = 'action-btn tts-btn';
                ttsBtn.title = 'Play TTS';
                ttsBtn.innerHTML = getPlayIconSvg();
                ttsBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    await this.handleTtsPlay(ttsBtn, text);
                });
                buttonsGroup.appendChild(ttsBtn);
            }
        }

        // Handle metrics badges (Speed & Cost) for assistant messages
        if (sender === 'assistant' && metrics) {
            let metricsContainer = actionsDiv.querySelector('.message-metrics-badge');
            if (!metricsContainer) {
                metricsContainer = document.createElement('div');
                metricsContainer.className = 'message-metrics-badge';
                actionsDiv.appendChild(metricsContainer);
            }
            metricsContainer.innerHTML = '';

            const speedVal = metrics.speed || 0;
            const costVal = metrics.cost || 0;
            const durationVal = metrics.durationInSeconds ? metrics.durationInSeconds.toFixed(1) : '0.0';
            const tokensVal = metrics.completionTokens || metrics.totalTokens || 0;
            const promptTokensVal = metrics.promptTokens || 0;

            // On-Device Pill (Gemini Nano)
            if (metrics.onDevice) {
                const onDevicePill = document.createElement('span');
                onDevicePill.className = 'metric-pill';
                onDevicePill.style.cssText = 'background: rgba(16, 185, 129, 0.12); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); font-weight: 600; padding: 2px 7px; border-radius: 6px; font-size: 11px;';
                onDevicePill.title = 'Executed 100% on-device via Chrome Gemini Nano (Prompt API)';
                onDevicePill.innerHTML = '⚡ On-Device';
                metricsContainer.appendChild(onDevicePill);
            }

            // Speed Pill
            const speedPill = document.createElement('span');
            speedPill.className = 'metric-pill metric-speed';
            speedPill.title = `Speed: ${speedVal.toFixed(1)} tokens/sec (Tokens: ${tokensVal} | Duration: ${durationVal}s)`;
            speedPill.innerHTML = `${getSpeedIconSvg()}<span>${formatSpeed(speedVal)}</span>`;
            metricsContainer.appendChild(speedPill);

            // Cost Pill
            const costPill = document.createElement('span');
            costPill.className = 'metric-pill metric-cost';
            costPill.title = `Cost: $${costVal.toFixed(6)} (Prompt: ${promptTokensVal} tok | Completion: ${tokensVal} tok)`;
            costPill.innerHTML = `${getCostIconSvg()}<span>${formatCost(costVal)}</span>`;
            metricsContainer.appendChild(costPill);
        }
    }

    setupCollapsiblePrompt(messageDiv) {
        if (!messageDiv || !messageDiv.classList.contains('user-message')) return;
        if (messageDiv.dataset.collapsibleInit === 'true') return;

        const COLLAPSED_HEIGHT = 115;
        const THRESHOLD = 145;

        const checkCollapse = () => {
            if (messageDiv.dataset.collapsibleInit === 'true') return;
            const mainContent = messageDiv.querySelector('.main-content-wrapper') || messageDiv.querySelector('.message-content');
            if (!mainContent) return;

            if (mainContent.scrollHeight > THRESHOLD) {
                messageDiv.dataset.collapsibleInit = 'true';
                messageDiv.classList.add('collapsible-prompt', 'is-collapsed');
                mainContent.style.maxHeight = `${COLLAPSED_HEIGHT}px`;

                let toggleBar = messageDiv.querySelector('.prompt-toggle-bar');
                if (!toggleBar) {
                    toggleBar = document.createElement('div');
                    toggleBar.className = 'prompt-toggle-bar';

                    const toggleBtn = document.createElement('button');
                    toggleBtn.type = 'button';
                    toggleBtn.className = 'prompt-toggle-btn';
                    toggleBtn.setAttribute('aria-expanded', 'false');
                    toggleBtn.setAttribute('title', 'Expand prompt');
                    toggleBtn.innerHTML = `
                        <span class="prompt-toggle-text">Show more</span>
                        <svg class="prompt-toggle-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="6 9 12 15 18 9"></polyline>
                        </svg>
                    `;

                    toggleBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        this.togglePromptCollapse(messageDiv, mainContent, toggleBtn, COLLAPSED_HEIGHT);
                    });

                    toggleBar.appendChild(toggleBtn);

                    const actionsDiv = messageDiv.querySelector('.message-actions');
                    if (actionsDiv) {
                        messageDiv.insertBefore(toggleBar, actionsDiv);
                    } else {
                        messageDiv.appendChild(toggleBar);
                    }
                }
            }
        };

        checkCollapse();
        requestAnimationFrame(checkCollapse);
        setTimeout(checkCollapse, 150);
    }

    togglePromptCollapse(messageDiv, mainContent, toggleBtn, collapsedHeight = 115) {
        if (!messageDiv || !mainContent) return;
        const isCollapsed = messageDiv.classList.contains('is-collapsed');
        const textSpan = toggleBtn.querySelector('.prompt-toggle-text');

        if (mainContent._collapseCleanup) {
            mainContent._collapseCleanup();
            mainContent._collapseCleanup = null;
        }

        if (isCollapsed) {
            // Expand to full height
            const targetHeight = mainContent.scrollHeight;
            mainContent.style.maxHeight = `${targetHeight}px`;

            messageDiv.classList.remove('is-collapsed');
            messageDiv.classList.add('is-expanded');
            toggleBtn.setAttribute('aria-expanded', 'true');
            toggleBtn.setAttribute('title', 'Collapse prompt');
            if (textSpan) textSpan.textContent = 'Show less';

            const onTransitionEnd = (e) => {
                if (e.target === mainContent && e.propertyName === 'max-height') {
                    mainContent.removeEventListener('transitionend', onTransitionEnd);
                    mainContent._collapseCleanup = null;
                    if (messageDiv.classList.contains('is-expanded')) {
                        mainContent.style.maxHeight = 'none';
                    }
                }
            };
            mainContent.addEventListener('transitionend', onTransitionEnd);
            mainContent._collapseCleanup = () => {
                mainContent.removeEventListener('transitionend', onTransitionEnd);
            };
        } else {
            // Collapse to compact height
            const currentHeight = mainContent.scrollHeight;
            mainContent.style.maxHeight = `${currentHeight}px`;
            void mainContent.offsetHeight; // Force reflow

            mainContent.style.maxHeight = `${collapsedHeight}px`;
            messageDiv.classList.remove('is-expanded');
            messageDiv.classList.add('is-collapsed');
            toggleBtn.setAttribute('aria-expanded', 'false');
            toggleBtn.setAttribute('title', 'Expand prompt');
            if (textSpan) textSpan.textContent = 'Show more';

            setTimeout(() => {
                messageDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 100);
        }
    }

    async loadTtsModels() {
        try {
            const result = await chrome.storage.local.get('ttsModels');
            let ttsModelsList = result.ttsModels || [];
            if (ttsModelsList.length === 0) {
                ttsModelsList = [
                    {
                        id: 'srp_auto',
                        label: 'Smart Reader Pro - 🌐 Auto (ავტომატური ენა)',
                        provider: 'smart-reader-pro',
                        serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                        apiKey: '',
                        defaultVoice: 'auto',
                        model: 'edge-tts',
                        responseFormat: 'mp3',
                        speed: 1.0,
                        price: 0,
                        isDefault: true
                    },
                    {
                        id: 'srp_eka_ka',
                        label: 'Smart Reader Pro - 🇬🇪 ეკა (ქართული)',
                        provider: 'smart-reader-pro',
                        serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                        apiKey: '',
                        defaultVoice: 'ka-GE-EkaNeural',
                        model: 'edge-tts',
                        responseFormat: 'mp3',
                        speed: 1.0,
                        price: 0,
                        isDefault: false
                    },
                    {
                        id: 'srp_giorgi_ka',
                        label: 'Smart Reader Pro - 🇬🇪 გიორგი (ქართული)',
                        provider: 'smart-reader-pro',
                        serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                        apiKey: '',
                        defaultVoice: 'ka-GE-GiorgiNeural',
                        model: 'edge-tts',
                        responseFormat: 'mp3',
                        speed: 1.0,
                        price: 0,
                        isDefault: false
                    },
                    {
                        id: 'srp_jenny_en',
                        label: 'Smart Reader Pro - 🇺🇸 Jenny (English)',
                        provider: 'smart-reader-pro',
                        serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                        apiKey: '',
                        defaultVoice: 'en-US-JennyNeural',
                        model: 'edge-tts',
                        responseFormat: 'mp3',
                        speed: 1.0,
                        price: 0,
                        isDefault: false
                    },
                    {
                        id: 'srp_svetlana_ru',
                        label: 'Smart Reader Pro - 🇷🇺 Svetlana (Русский)',
                        provider: 'smart-reader-pro',
                        serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                        apiKey: '',
                        defaultVoice: 'ru-RU-SvetlanaNeural',
                        model: 'edge-tts',
                        responseFormat: 'mp3',
                        speed: 1.0,
                        price: 0,
                        isDefault: false
                    }
                ];
                chrome.storage.local.set({ ttsModels: ttsModelsList });
            } else if (!ttsModelsList.some(m => m.id === 'srp_auto' || (m.defaultVoice === 'auto' && m.provider === 'smart-reader-pro'))) {
                const autoModel = {
                    id: 'srp_auto',
                    label: 'Smart Reader Pro - 🌐 Auto (ავტომატური ენა)',
                    provider: 'smart-reader-pro',
                    serverEndpoint: 'https://smart-reader-pro.vercel.app/api/tts',
                    apiKey: '',
                    defaultVoice: 'auto',
                    model: 'edge-tts',
                    responseFormat: 'mp3',
                    speed: 1.0,
                    price: 0,
                    isDefault: true
                };
                ttsModelsList = ttsModelsList.map(m => ({ ...m, isDefault: false }));
                ttsModelsList.unshift(autoModel);
                chrome.storage.local.set({ ttsModels: ttsModelsList });
            }
            this.ttsModels = ttsModelsList;
            this.selectedTtsModelId = this.ttsModels.find(m => m.isDefault)?.id || (this.ttsModels.length > 0 ? this.ttsModels[0].id : null);
        } catch (error) {
            console.error('Error loading TTS models:', error);
            this.ttsModels = [];
            this.selectedTtsModelId = null;
        }
    }

    async handleTtsPlay(button, text) {
        // Toggle play/pause if this button is already playing via Web Speech API fallback
        if (window.speechSynthesis && window.speechSynthesis.speaking && button.classList.contains('is-playing-speech-synthesis')) {
            window.speechSynthesis.cancel();
            button.classList.remove('is-playing-speech-synthesis');
            button.innerHTML = getPlayIconSvg();
            return;
        }

        // Toggle play/pause if this button is already playing
        const activePlayer = window.sotaAudioPlayerInstance || (typeof AudioPlayerPopup !== 'undefined' && AudioPlayerPopup.getInstance ? AudioPlayerPopup.getInstance() : null);
        if (activePlayer && activePlayer.metadata && activePlayer.metadata.sourceButton === button) {
            activePlayer.togglePlayPause();
            return;
        }

        button.disabled = true;
        button.innerHTML = getLoadingIconSvg(); // Show loading

        if (!this.selectedTtsModelId) {
            await this.loadTtsModels();
        }

        const ttsModel = this.ttsModels.find(m => m.id === this.selectedTtsModelId) || this.ttsModels[0];
        if (!ttsModel) {
            this.displayMessage('TTS model not found. Please check Options.', 'system');
            button.disabled = false;
            button.innerHTML = getPlayIconSvg();
            return;
        }

        const isSrp = ttsModel.provider === 'smart-reader-pro' || !ttsModel.apiKey || (ttsModel.serverEndpoint && ttsModel.serverEndpoint.includes('smart-reader-pro')) || (ttsModel.model && ttsModel.model.includes('edge'));

        // Strip thinking tags from text before TTS
        const cleanText = stripThinkingTags(text);

        const MAX_TTS_LENGTH = 4096;
        const chunks = [];
        for (let i = 0; i < cleanText.length; i += MAX_TTS_LENGTH) {
            chunks.push(cleanText.substring(i, i + MAX_TTS_LENGTH));
        }

        if (chunks.length > 1) {
            this.displayMessage(`Message split into ${chunks.length} parts for TTS (4096 char limit).`, 'system');
        }

        try {
            // Generate TTS for all chunks in parallel
            const ttsPromises = chunks.map(chunk => chrome.runtime.sendMessage({
                type: 'GENERATE_TTS',
                payload: { modelId: ttsModel.id, text: chunk, voice: ttsModel.defaultVoice || 'auto' }
            }));

            const responses = await Promise.all(ttsPromises);

            // Check for errors
            for (const response of responses) {
                if (!response.success) {
                    // Check if error is due to missing master password or decryption failure
                    const isAuthError = !isSrp && response.error && (
                        response.error.includes('Master password not set') ||
                        response.error.includes('API key decryption failed') ||
                        response.authError
                    );
                    if (isAuthError) {
                        const isRetry = response.error.includes('API key decryption failed');
                        const password = await this.promptForMasterPassword(
                            null,
                            isRetry ? 'Decryption failed. Please enter the correct master password:' : null
                        );
                        if (password) {
                            // Retry TTS generation (session already initialized by promptForMasterPassword)
                            return this.handleTtsPlay(button, text);
                        } else {
                            throw new Error('Master password required for TTS');
                        }
                    }
                    throw new Error(response.error || 'Failed to generate TTS');
                }
            }

            // Determine actual resolved voice
            const resolvedVoice = responses.find(r => r.resolvedVoice)?.resolvedVoice || ttsModel.defaultVoice || 'ka-GE-EkaNeural';

            // Create audio objects
            const audioUrls = responses.map((response, index) => {
                const audioBlob = new Blob([new Uint8Array(response.audio)], { type: response.contentType || 'audio/mpeg' });
                if (audioBlob.size === 0) {
                    console.error('[CHAT_SHARED] Empty audio blob detected for chunk:', chunks[index]);
                    throw new Error('Received empty audio blob from TTS API');
                }
                return URL.createObjectURL(audioBlob);
            });

            const player = AudioPlayerPopup.getInstance ? AudioPlayerPopup.getInstance() : new AudioPlayerPopup();
            player.load(audioUrls, {
                autoplay: true,
                text: cleanText,
                chunks: chunks,
                voice: resolvedVoice,
                modelLabel: ttsModel.label || 'TTS',
                sourceButton: button,
                messageElement: button.closest('.message')
            });

        } catch (error) {
            console.error('TTS playback error:', error);
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                this.displayMessage(`⚠️ Cloud TTS (${error.message}). გამოყენებულია ბრაუზერის ხმა (Speech Synthesis).`, 'system');
                this.playBrowserSpeechSynthesis(button, cleanText, ttsModel);
            } else {
                this.displayMessage(`TTS error: ${error.message}`, 'system');
                button.innerHTML = getPlayIconSvg();
            }
        } finally {
            button.disabled = false;
        }
    }

    playBrowserSpeechSynthesis(button, text, ttsModel) {
        if (!('speechSynthesis' in window)) {
            button.innerHTML = getPlayIconSvg();
            return false;
        }

        try {
            window.speechSynthesis.cancel();

            const utterance = new SpeechSynthesisUtterance(text);
            utterance.rate = ttsModel?.speed || 1.0;

            const kaCount = (text.match(/[\u10A0-\u10FF]/g) || []).length;
            const ruCount = (text.match(/[\u0400-\u04FF]/g) || []).length;

            let lang = 'en-US';
            if (kaCount > 0) lang = 'ka-GE';
            else if (ruCount > 0) lang = 'ru-RU';

            utterance.lang = lang;
            const voices = window.speechSynthesis.getVoices();
            const matchedVoice = voices.find(v => v.lang === lang || v.lang.startsWith(lang.split('-')[0]));
            if (matchedVoice) {
                utterance.voice = matchedVoice;
            }

            button.classList.add('is-playing-speech-synthesis');
            button.innerHTML = getPauseIconSvg();

            utterance.onend = () => {
                button.classList.remove('is-playing-speech-synthesis');
                button.innerHTML = getPlayIconSvg();
            };

            utterance.onerror = (e) => {
                console.warn('[WebSpeech Fallback] Error:', e);
                button.classList.remove('is-playing-speech-synthesis');
                button.innerHTML = getPlayIconSvg();
            };

            window.speechSynthesis.speak(utterance);
            return true;
        } catch (e) {
            console.error('[WebSpeech Fallback] Exception:', e);
            button.innerHTML = getPlayIconSvg();
            return false;
        }
    }

    async promptForMasterPassword(isNewPassword = null, customErrorMessage = null) {
        return new Promise(async (resolve) => {
            // Check rate limit first
            try {
                await this.passwordValidator.checkRateLimit();
            } catch (error) {
                alert(error.message);
                resolve(null);
                return;
            }

            const existingPrompt = document.getElementById('master-password-prompt');
            if (existingPrompt) {
                existingPrompt.querySelector('input').focus();
                return;
            }

            let hasEncryptedModels = false;
            if (isNewPassword === null) {
                try {
                    const localData = await chrome.storage.local.get(['masterPasswordHash', 'models', 'ttsModels']);
                    const hasHash = !!localData.masterPasswordHash;
                    hasEncryptedModels = [...(localData.models || []), ...(localData.ttsModels || [])]
                        .some(m => m.apiKey && typeof m.apiKey === 'string' && m.apiKey.startsWith('enc::'));
                    isNewPassword = !hasHash && !hasEncryptedModels;
                } catch (e) {
                    isNewPassword = false;
                }
            }

            const promptContainer = document.createElement('div');
            promptContainer.id = 'master-password-prompt';
            promptContainer.className = 'master-password-prompt-container password-modal-overlay';

            const promptBox = document.createElement('div');
            promptBox.className = 'master-password-prompt-box password-modal';

            const title = document.createElement('h3');
            title.textContent = isNewPassword ? 'Create Master Password' : 'Master Password Required';

            const description = document.createElement('p');
            description.style.fontSize = '0.9em';
            description.style.color = 'var(--text-color-secondary)';
            description.textContent = isNewPassword ?
                'Create a strong password to protect your API keys' :
                'Enter your master password to unlock your API keys';

            const input = document.createElement('input');
            input.type = 'password';
            input.placeholder = isNewPassword ? 'Create a strong password' : 'Enter your master password';

            const errorMessage = document.createElement('div');
            errorMessage.className = 'password-errors';
            errorMessage.style.fontSize = '0.85em';
            errorMessage.style.color = 'var(--error-color, #d32f2f)';
            errorMessage.style.marginTop = '8px';
            if (customErrorMessage) {
                errorMessage.textContent = customErrorMessage;
            }

            // Strength meter for new passwords
            let strengthMeter, strengthLabel, confirmInput;
            if (isNewPassword) {
                strengthMeter = document.createElement('div');
                strengthMeter.className = 'password-strength-meter';
                strengthMeter.style.height = '4px';
                strengthMeter.style.marginTop = '8px';
                strengthMeter.style.borderRadius = '2px';
                strengthMeter.style.transition = 'all 0.3s ease';

                strengthLabel = document.createElement('div');
                strengthLabel.className = 'password-strength-label';
                strengthLabel.style.fontSize = '0.85em';
                strengthLabel.style.marginTop = '4px';

                confirmInput = document.createElement('input');
                confirmInput.type = 'password';
                confirmInput.placeholder = 'Confirm password';
                confirmInput.style.marginTop = '12px';

                // Real-time validation
                input.addEventListener('input', () => {
                    const validation = this.passwordValidator.validate(input.value);

                    const colors = {
                        'Very Weak': '#d32f2f',
                        'Weak': '#f57c00',
                        'Fair': '#fbc02d',
                        'Strong': '#7cb342',
                        'Very Strong': '#388e3c'
                    };

                    strengthMeter.style.width = `${validation.strength}%`;
                    strengthMeter.style.backgroundColor = colors[validation.strengthLabel] || '#666';
                    strengthLabel.textContent = validation.strengthLabel ? `Strength: ${validation.strengthLabel}` : '';
                    strengthLabel.style.color = colors[validation.strengthLabel] || '#666';

                    if (validation.errors.length > 0 && input.value.length > 0) {
                        errorMessage.innerHTML = validation.errors.map(err => `• ${err}`).join('<br>');
                    } else {
                        errorMessage.innerHTML = '';
                    }
                });
            }

            const buttonContainer = document.createElement('div');
            buttonContainer.className = 'modal-buttons';
            buttonContainer.style.display = 'flex';
            buttonContainer.style.gap = '10px';
            buttonContainer.style.marginTop = '16px';
            buttonContainer.style.justifyContent = 'flex-end';
            buttonContainer.style.alignItems = 'center';

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.className = 'secondary cancel-btn';

            const submitBtn = document.createElement('button');
            submitBtn.type = 'button';
            submitBtn.textContent = isNewPassword ? 'Create Password' : 'Unlock';
            submitBtn.className = 'primary submit-btn';

            buttonContainer.appendChild(cancelBtn);
            buttonContainer.appendChild(submitBtn);

            // Forgot password reset action for existing passwords
            let resetContainer = null;
            if (!isNewPassword) {
                resetContainer = document.createElement('div');
                resetContainer.style.marginTop = '12px';
                resetContainer.style.textAlign = 'center';

                const resetLink = document.createElement('a');
                resetLink.href = '#';
                resetLink.textContent = 'Forgot password? Reset master password';
                resetLink.style.fontSize = '0.85em';
                resetLink.style.color = 'var(--text-color-secondary, #888)';
                resetLink.style.textDecoration = 'underline';
                resetLink.style.cursor = 'pointer';

                resetLink.addEventListener('click', async (e) => {
                    e.preventDefault();
                    const confirmed = confirm(
                        "⚠️ RESET MASTER PASSWORD WARNING ⚠️\n\n" +
                        "If you forgot your master password, you can reset it.\n\n" +
                        "IMPORTANT:\n" +
                        "• All saved API keys will be cleared (they cannot be decrypted without the old password).\n" +
                        "• All your model configurations, endpoints, settings, and prompts are fully preserved.\n" +
                        "• You will be able to set a new password and re-enter your API keys.\n\n" +
                        "Do you want to proceed with resetting your master password?"
                    );
                    if (!confirmed) return;

                    try {
                        const storage = await chrome.storage.local.get(['models', 'ttsModels']);
                        const models = (storage.models || []).map(m => ({ ...m, apiKey: '' }));
                        const ttsModels = (storage.ttsModels || []).map(m => ({ ...m, apiKey: '' }));

                        await chrome.storage.local.set({ models, ttsModels });
                        await chrome.storage.local.remove('masterPasswordHash');
                        await chrome.storage.session.remove(['masterPassword', 'sessionMasterPassword', 'derivedKeyMaterial']);

                        try {
                            await chrome.runtime.sendMessage({ type: 'LOCK_SESSION' });
                        } catch (err) {}

                        promptContainer.remove();
                        const newPwd = await this.promptForMasterPassword(true, 'Master password reset. Please create a new master password:');
                        resolve(newPwd);
                    } catch (err) {
                        console.error('Error resetting master password:', err);
                        errorMessage.textContent = 'Failed to reset: ' + err.message;
                    }
                });

                resetContainer.appendChild(resetLink);
            }

            const handleSubmit = async () => {
                const password = input.value;

                if (!password) {
                    input.focus();
                    return;
                }

                if (isNewPassword) {
                    const validation = this.passwordValidator.validate(password);
                    if (!validation.valid) {
                        errorMessage.textContent = 'Password does not meet security requirements:\n' + validation.errors.join('\n');
                        return;
                    }

                    if (confirmInput && password !== confirmInput.value) {
                        errorMessage.textContent = 'Passwords do not match';
                        confirmInput.focus();
                        return;
                    }
                }

                // Verify with background by attempting to set the session
                submitBtn.disabled = true;
                submitBtn.textContent = 'Verifying...';
                try {
                    const res = await chrome.runtime.sendMessage({
                        type: 'SET_MASTER_PASSWORD',
                        payload: { password, isNew: isNewPassword }
                    });

                    if (res && !res.success) {
                        await this.passwordValidator.recordFailedAttempt();
                        errorMessage.textContent = res.error || 'Incorrect master password. Please try again.';
                        input.value = '';
                        input.focus();
                        submitBtn.disabled = false;
                        submitBtn.textContent = isNewPassword ? 'Create Password' : 'Unlock';
                        return;
                    }

                    // Reset attempts on successful verification
                    await this.passwordValidator.resetAttempts();
                    promptContainer.remove();
                    resolve(password);
                } catch (err) {
                    console.error('Error verifying master password:', err);
                    errorMessage.textContent = 'Failed to verify master password. Please try again.';
                    submitBtn.disabled = false;
                    submitBtn.textContent = isNewPassword ? 'Create Password' : 'Unlock';
                }
            };

            const handleCancel = () => {
                promptContainer.remove();
                resolve(null);
            };

            input.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    if (isNewPassword && confirmInput) {
                        confirmInput.focus();
                    } else {
                        handleSubmit();
                    }
                }
            });

            if (confirmInput) {
                confirmInput.addEventListener('keypress', (e) => {
                    if (e.key === 'Enter') {
                        handleSubmit();
                    }
                });
            }

            submitBtn.addEventListener('click', handleSubmit);
            cancelBtn.addEventListener('click', handleCancel);

            promptBox.appendChild(title);
            promptBox.appendChild(description);
            promptBox.appendChild(input);

            if (isNewPassword) {
                promptBox.appendChild(strengthMeter);
                promptBox.appendChild(strengthLabel);
                promptBox.appendChild(confirmInput);
            }
            promptBox.appendChild(errorMessage);

            promptBox.appendChild(buttonContainer);
            if (resetContainer) {
                promptBox.appendChild(resetContainer);
            }
            promptContainer.appendChild(promptBox);

            document.body.appendChild(promptContainer);
            input.focus();
        });
    }

    updateStreamingMessage(messageDiv, text) {
        // Store the latest text and div for throttled rendering
        this.pendingStreamText = text;
        this.pendingStreamDiv = messageDiv;

        // Schedule a render if not already scheduled
        if (!this.streamRenderScheduled) {
            this.streamRenderScheduled = true;
            this.streamRenderRequestId = requestAnimationFrame(() => this.renderStreamingUpdate());
        }
    }

    renderStreamingUpdate() {
        if (!this.streamRenderScheduled) return; // Abort if cancelled

        const text = this.pendingStreamText;
        const messageDiv = this.pendingStreamDiv;

        if (!text || !messageDiv) {
            this.streamRenderScheduled = false;
            return;
        }

        // Throttle rendering on very long texts to ~35ms (~28fps) to prevent UI thread lag
        const now = performance.now();
        if (text.length > 3000 && this.lastStreamRenderTime && (now - this.lastStreamRenderTime < 35)) {
            this.streamRenderRequestId = requestAnimationFrame(() => this.renderStreamingUpdate());
            return;
        }
        this.lastStreamRenderTime = now;
        this.streamRenderScheduled = false;

        // Remove loading indicator if present
        const loadingIndicator = messageDiv.querySelector('#loading-indicator');
        if (loadingIndicator) {
            loadingIndicator.remove();
        }

        // Find or create content wrapper
        let contentWrapper = messageDiv.querySelector('.message-content');
        if (!contentWrapper) {
            contentWrapper = document.createElement('div');
            contentWrapper.className = 'message-content';
            messageDiv.appendChild(contentWrapper);
        }

        const separator = 'FOLLOW_UP_QUESTIONS---';
        let contentToRender = text;
        if (text.includes(separator)) {
            contentToRender = text.split(separator)[0].replace(/---$/, '').trim();
        } else if (this.enableSuggestedQuestions) {
            const headerIndex = contentToRender.search(/(?:^|\n)(?:#{1,4}\s*|\*{1,2})?(?:Suggested|Follow-up|Follow\s*up|Possible|Recommended|Further|Related|Relevant)?\s*Questions?(?:\s+(?:you\s+(?:might|can|could)\s+ask|the\s+user\s+might\s+ask|to\s+consider))?[\*\:]*/i);
            if (headerIndex !== -1 && headerIndex > contentToRender.length * 0.3) {
                contentToRender = contentToRender.slice(0, headerIndex).trim();
            }
        }

        const formatted = this.formatMessageContent(contentToRender);

        // Handle Thinking Element
        let existingThinking = contentWrapper.querySelector('.thinking-details');
        if (formatted.thinkingElement) {
            if (existingThinking) {
                const existingContent = existingThinking.querySelector('.thinking-content');
                const newContent = formatted.thinkingElement.querySelector('.thinking-content');
                if (existingContent && newContent) {
                    const isAtBottom = existingContent.scrollHeight - existingContent.scrollTop - existingContent.clientHeight < 20;
                    existingContent.innerHTML = newContent.innerHTML;
                    if (isAtBottom) {
                        existingContent.scrollTop = existingContent.scrollHeight;
                    }
                }
                const existingPill = existingThinking.querySelector('.thinking-timer-pill');
                const newPill = formatted.thinkingElement.querySelector('.thinking-timer-pill');
                if (existingPill && newPill) {
                    existingPill.textContent = newPill.textContent;
                }
                if (formatted.thinkingElement.open && !existingThinking.open) {
                    existingThinking.open = true;
                }
            } else {
                contentWrapper.prepend(formatted.thinkingElement);
            }
        } else if (existingThinking) {
            existingThinking.remove();
        }

        // Handle Main Content
        let mainContentWrapper = contentWrapper.querySelector('.main-content-wrapper');
        if (!mainContentWrapper) {
            mainContentWrapper = document.createElement('div');
            mainContentWrapper.className = 'main-content-wrapper';
            contentWrapper.appendChild(mainContentWrapper);
        }
        mainContentWrapper.innerHTML = formatted.html;

        if (this.autoScroll) {
            this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
        }
    }

    finishStreamingMessage(messageDiv, text, metrics = null) {
        // Cancel any pending render to prevent race conditions (overwriting final state)
        if (this.streamRenderScheduled) {
            this.streamRenderScheduled = false;
        }
        if (this.streamRenderRequestId) {
            cancelAnimationFrame(this.streamRenderRequestId);
            this.streamRenderRequestId = null;
        }
        this.lastStreamRenderTime = 0;
        // Also clear the pending data so if a render DOES fire, it knows to abort or uses this logic.
        this.pendingStreamText = null;
        this.pendingStreamDiv = null;

        // Remove loading indicator if present
        const loadingIndicator = messageDiv.querySelector('#loading-indicator');
        if (loadingIndicator) {
            loadingIndicator.remove();
        }

        // Find or create content wrapper
        let contentWrapper = messageDiv.querySelector('.message-content');
        if (!contentWrapper) {
            contentWrapper = document.createElement('div');
            contentWrapper.className = 'message-content';
            messageDiv.appendChild(contentWrapper);
        }

        const formatted = this.formatMessageContent(text, true);

        // Clear and rebuild content
        contentWrapper.innerHTML = '';

        if (formatted.thinkingElement) {
            contentWrapper.appendChild(formatted.thinkingElement);
        }

        const mainContent = document.createElement('div');
        mainContent.className = 'main-content-wrapper'; // CRITICAL FIX: Add this class to prevent duplicate appending by lagging renders
        mainContent.innerHTML = formatted.html;
        contentWrapper.appendChild(mainContent);

        // Add or update message actions with metrics
        this.addMessageActions(messageDiv, text, 'assistant', metrics);
    }

    fallbackCopyToClipboard(text) {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
            document.execCommand('copy');
        } catch (err) {
            console.error('Fallback copy failed:', err);
        }
        document.body.removeChild(textArea);
    }

    async handleRegenerate(messageDiv, originalText) {
        if (this.isGenerating) return;

        // Find the index of the assistant message in the history
        let assistantMsgIndex = -1;
        let userPromptIndex = -1;

        // Find the corresponding user message
        for (let i = this.conversationHistory.length - 1; i >= 1; i--) {
            const currentMsg = this.conversationHistory[i];
            const prevMsg = this.conversationHistory[i - 1];
            if (currentMsg.role === 'assistant' && currentMsg.content === originalText && prevMsg.role === 'user') {
                assistantMsgIndex = i;
                userPromptIndex = i - 1;
                break;
            }
        }

        if (assistantMsgIndex === -1) {
            console.error('Could not find a valid user-assistant message pair to regenerate from history.');
            const errorNotice = messageDiv.querySelector('.error-notice') || document.createElement('div');
            errorNotice.className = 'error-notice';
            errorNotice.textContent = "Failed to regenerate. Could not find message in history.";
            messageDiv.appendChild(errorNotice);
            setTimeout(() => errorNotice.remove(), 3000);
            return;
        }

        this.isGenerating = true;
        this.stopGeneration = false;
        this.toggleStopButton(true);

        // Extract tab context if available
        const originalUserPromptEntry2 = this.conversationHistory[userPromptIndex];
        const tabIdForRegen2 = originalUserPromptEntry2.meta?.tabId;
        const tabUrlForRegen2 = originalUserPromptEntry2.meta?.tabUrl;

        // Clear message div and show loading indicator
        messageDiv.innerHTML = '<div id="loading-indicator"><span></span><span></span><span></span></div>';
        messageDiv.classList.add('loading');
        this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;


        const historyForApi = this.conversationHistory.slice(0, userPromptIndex);
        const shouldAnalyzePageContentForRegen = !!(originalUserPromptEntry2.meta && originalUserPromptEntry2.meta.tabId && originalUserPromptEntry2.meta.tabUrl);
        const tabIdForRegen = shouldAnalyzePageContentForRegen ? originalUserPromptEntry2.meta.tabId : undefined;
        const tabUrlForRegen = shouldAnalyzePageContentForRegen ? originalUserPromptEntry2.meta.tabUrl : undefined;

        // Replace the assistant message with a loading indicator
        messageDiv.innerHTML = '<div id="loading-indicator"><span></span><span></span><span></span></div>';
        messageDiv.classList.add('loading');
        this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;

        if (this.isLocalModel() && !this.isGeminiNanoModel()) {
            let regenEstTokens = Math.max(10, Math.round((originalUserPromptEntry2.content || '').length / 4));
            if (shouldAnalyzePageContentForRegen) regenEstTokens += 6000;
            this.startPromptProcessingProgress(messageDiv, regenEstTokens);
        }

        try {
            const promptApi = window.LanguageModel || window.ai?.languageModel;
            if (this.isGeminiNanoModel(this.selectedModelId) && promptApi) {
                await this.handleGeminiNanoDirectStream({
                    modelId: this.selectedModelId,
                    userPrompt: originalUserPromptEntry2.content,
                    conversationHistory: historyForApi.map(msg => ({ role: msg.role, content: msg.content })),
                    shouldAnalyzePageContent: shouldAnalyzePageContentForRegen,
                    tabId: tabIdForRegen,
                    tabUrl: tabUrlForRegen
                }, messageDiv);
                return;
            }

            let response = await chrome.runtime.sendMessage({
                type: 'REGENERATE_ASSISTANT_RESPONSE',
                payload: {
                    modelId: this.selectedModelId,
                    originalUserPrompt: originalUserPromptEntry2.content,
                    conversationHistory: historyForApi.map(msg => ({ role: msg.role, content: msg.content })),
                    shouldAnalyzePageContentForRegen,
                    tabIdForRegen,
                    tabUrlForRegen,
                    enableWebSearch: this.elements.webSearchToggle ? this.elements.webSearchToggle.checked : false
                }
            });

            // Handle master password requirement or decryption failure
            const isAuthError = response.error && (
                response.error.includes('Master password not set') ||
                response.error.includes('API key decryption failed') ||
                response.authError
            );

            if (isAuthError) {
                const isRetry = response.error.includes('API key decryption failed');
                const password = await this.promptForMasterPassword(
                    null,
                    isRetry ? 'Decryption failed. Please enter the correct master password:' : null
                );
                if (password) {
                    // Retry regeneration (session already initialized by promptForMasterPassword)
                    response = await chrome.runtime.sendMessage({
                        type: 'REGENERATE_ASSISTANT_RESPONSE',
                        payload: {
                            modelId: this.selectedModelId,
                            originalUserPrompt: originalUserPromptEntry2.content,
                            conversationHistory: historyForApi.map(msg => ({ role: msg.role, content: msg.content })),
                            shouldAnalyzePageContentForRegen,
                            tabIdForRegen,
                            tabUrlForRegen,
                            enableWebSearch: this.elements.webSearchToggle ? this.elements.webSearchToggle.checked : false
                        }
                    });
                } else {
                    throw new Error('Master password is required to proceed.');
                }
            }

            if (!response.success) {
                throw new Error(response.error || 'Unknown error during regeneration.');
            }

            if (response.promptTokens && this.isPromptProcessing) {
                this.updatePromptProcessingTokens(response.promptTokens);
            }

            let newContent = '';
            let regenMetrics = null;
            const regenStartTime = Date.now();
            if (response.streaming) {
                this.activeStreamId = response.regenerationStreamId; // Track the specific stream ID for regeneration
                let streamComplete = false;
                while (!streamComplete && !this.stopGeneration) {
                    const streamChunk = await chrome.runtime.sendMessage({
                        type: 'FETCH_NEXT_REGEN_CHUNK',
                        payload: { regenerationStreamId: response.regenerationStreamId }
                    });

                    if (streamChunk.metrics) {
                        regenMetrics = streamChunk.metrics;
                    }

                    if (streamChunk.done) {
                        streamComplete = true;
                    } else if (streamChunk.chunk) {
                        if (this.isPromptProcessing) {
                            this.stopPromptProcessingProgress(true);
                        }
                        newContent += streamChunk.chunk;
                        this.updateStreamingMessage(messageDiv, newContent);
                    }

                    if (!streamChunk.success && !streamComplete) {
                        throw new Error(streamChunk.error || 'Streaming error');
                    }
                }
            } else {
                if (this.isPromptProcessing) {
                    this.stopPromptProcessingProgress(true);
                }
                newContent = response.data;
                regenMetrics = response.metrics;
            }

            if (!regenMetrics && newContent) {
                const durationInSeconds = Math.max(0.1, (Date.now() - regenStartTime) / 1000);
                const completionTokens = Math.max(1, Math.round(newContent.length / 4));
                const promptTokens = Math.max(1, Math.round((originalUserPromptEntry2.content?.length || 50) / 4));
                const speed = durationInSeconds > 0 ? (completionTokens / durationInSeconds) : 0;
                const model = this.models ? this.models.find(m => m.id === this.selectedModelId) : null;
                let cost = 0;
                if (model && (model.promptTokenCost || model.completionTokenCost)) {
                    cost = ((promptTokens / 1000000) * (model.promptTokenCost || 0)) +
                           ((completionTokens / 1000000) * (model.completionTokenCost || 0));
                }
                regenMetrics = {
                    cost: cost,
                    speed: speed,
                    promptTokens: promptTokens,
                    completionTokens: completionTokens,
                    totalTokens: promptTokens + completionTokens,
                    durationInSeconds: durationInSeconds
                };
            }

            // Process final text for follow-up questions using resilient parser
            const parsedResult = this.tryParseFollowUpQuestions(newContent);
            const mainContent = parsedResult.mainContent;
            const followUpQuestions = parsedResult.questions;

            // Update history and UI with the final content
            const regenEntry = { role: 'assistant', content: mainContent, metrics: regenMetrics };
            if (followUpQuestions.length > 0) {
                regenEntry.followUpQuestions = followUpQuestions;
            }
            this.conversationHistory.splice(assistantMsgIndex, 1, regenEntry);
            this.finishStreamingMessage(messageDiv, mainContent, regenMetrics);
            this.saveChat();
            if (followUpQuestions.length > 0 && this.enableSuggestedQuestions) {
                this.displayFollowUpQuestions(followUpQuestions, messageDiv);
            }

            // Auto-read regenerated response with TTS if enabled
            if (this.autoReadTts && !this.stopGeneration && mainContent) {
                const ttsBtn = messageDiv.querySelector('.tts-btn');
                if (ttsBtn) {
                    this.handleTtsPlay(ttsBtn, mainContent);
                }
            }

        } catch (error) {
            if (this.isPromptProcessing) {
                this.stopPromptProcessingProgress(false);
            }
            console.error('Error during regeneration:', error);
            // Restore the original content on error
            this.finishStreamingMessage(messageDiv, originalText);
            const errorNotice = messageDiv.querySelector('.error-notice') || document.createElement('div');
            errorNotice.className = 'error-notice';
            errorNotice.style.color = 'red';
            errorNotice.textContent = `Failed to regenerate: ${error.message} `;
            // Add the notice inside the message content
            const contentWrapper = messageDiv.querySelector('.message-content') || messageDiv;
            contentWrapper.appendChild(errorNotice);

        } finally {
            this.isGenerating = false;
            this.toggleStopButton(false);
            this.activeStreamId = null; // Clear active stream ID
        }
    }

    toggleStopButton(show) {
        let stopBtn = document.getElementById('stop-generation-btn');
        if (show) {
            if (!stopBtn) {
                stopBtn = document.createElement('button');
                stopBtn.id = 'stop-generation-btn';
                stopBtn.className = 'stop-btn';
                stopBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="6" width="12" height="12"></rect></svg>';
                stopBtn.addEventListener('click', () => {
                    this.stopGeneration = true;
                    if (this.currentNanoAbort) {
                        try { this.currentNanoAbort.abort(new DOMException('User stopped generation', 'AbortError')); } catch (_) {}
                        this.currentNanoAbort = null;
                    }
                    if (this.currentNanoSession) {
                        try { this.currentNanoSession.destroy?.(); } catch (_) {}
                        this.currentNanoSession = null;
                    }
                    if (this.isPromptProcessing) {
                        this.stopPromptProcessingProgress(false);
                    }
                    // Also notify the background to cancel the stream
                    if (this.activeStreamId) {
                        chrome.runtime.sendMessage({
                            type: 'STOP_STREAMING',
                            payload: { streamId: this.activeStreamId }
                        }).catch(e => console.warn("Could not send stop streaming message", e));
                    }
                });
                this.elements.userInput.parentElement.appendChild(stopBtn);
            }
            stopBtn.style.display = 'block';
            this.elements.sendBtn.style.display = 'none';
        } else {
            if (stopBtn) {
                stopBtn.style.display = 'none';
            }
            this.elements.sendBtn.style.display = 'block';
            if (this.isPromptProcessing) {
                this.stopPromptProcessingProgress(false);
            }
        }
    }

    isGeminiNanoModel(modelId = this.selectedModelId) {
        if (!modelId) return false;
        if (modelId === 'gemini-nano') return true;
        if (!this.models) return false;
        const model = this.models.find(m => m.id === modelId);
        if (!model) return false;
        if (model.isBuiltIn || model.id === 'gemini-nano') return true;
        const ep = (model.serverEndpoint || model.endpoint || '').toLowerCase();
        return ep.includes('chrome://ai') || (model.label && model.label.toLowerCase().includes('nano'));
    }

    isLocalModel(modelId = this.selectedModelId) {
        if (!this.models) return false;
        const model = this.models.find(m => m.id === modelId);
        if (!model) return false;
        if (this.isGeminiNanoModel(modelId)) return true;
        const ep = (model.serverEndpoint || model.endpoint || '').toLowerCase();
        return ep.includes('localhost') || ep.includes('127.0.0.1') || ep.includes('::1') || ep.includes('.local');
    }

    updateNanoStatus(messageDiv, statusText) {
        if (!messageDiv || !statusText) return;
        let statusEl = messageDiv.querySelector('.nano-live-status');
        if (!statusEl) {
            const indicator = messageDiv.querySelector('#loading-indicator, .local-prompt-progress');
            if (indicator) {
                statusEl = document.createElement('div');
                statusEl.className = 'nano-live-status';
                statusEl.style.cssText = 'font-size: 11px; color: var(--text-muted, #64748b); margin-top: 6px; text-align: center; font-style: italic;';
                indicator.appendChild(statusEl);
            }
        }
        if (statusEl) {
            statusEl.textContent = statusText;
        }
    }

    startPromptProcessingProgress(messageDiv, estimatedTokens, modelId = this.selectedModelId) {
        this.isPromptProcessing = true;
        this.promptProcessingStartTime = Date.now();
        this.promptProcessingEstimatedTokens = estimatedTokens;
        this.promptProcessingTargetDiv = messageDiv;

        const model = this.models?.find(m => m.id === modelId);
        const modelKey = model ? (model.id || model.label || 'default') : 'default';
        const isNano = this.isGeminiNanoModel(modelId);

        // Intelligent base speed estimate based on model size/architecture
        let defaultSpeed = 70;
        if (isNano) {
            defaultSpeed = 40; // On-device prompt prefill speed (tok/s)
        } else {
            const nameLower = (model?.modelRequestName || model?.label || '').toLowerCase();
            if (nameLower.includes('27b') || nameLower.includes('32b') || nameLower.includes('70b')) {
                defaultSpeed = 25;
            } else if (nameLower.includes('7b') || nameLower.includes('8b') || nameLower.includes('9b') || nameLower.includes('14b')) {
                defaultSpeed = 50;
            } else if (nameLower.includes('1b') || nameLower.includes('2b') || nameLower.includes('3b') || nameLower.includes('4b')) {
                defaultSpeed = 110;
            }
        }

        let learnedSpeed = defaultSpeed;
        try {
            const saved = localStorage.getItem(`lpp_speed_${modelKey}`);
            if (saved && Number(saved) >= 5 && Number(saved) <= 1000) {
                learnedSpeed = Number(saved);
            }
        } catch (_) {}

        const expectedDurationSec = Math.max(2.0, estimatedTokens / learnedSpeed);
        this.promptProcessingExpectedDurationSec = expectedDurationSec;
        this.promptProcessingLearnedSpeed = learnedSpeed;

        const badgeLabel = isNano ? '⚡ On-Device • Gemini Nano' : 'Local Model';
        const badgeDotColor = isNano ? '#10b981' : '#3b82f6';
        const titleText = isNano ? 'კონტექსტის ანალიზი...' : 'Processing Prompt';
        const initialStatus = isNano ? 'მოდელი ამუშავებს მონაცემებს ლოკალურად თქვენს მოწყობილობაზე...' : '';

        const indicator = messageDiv.querySelector('#loading-indicator');
        if (indicator) {
            indicator.className = 'local-prompt-progress';
            indicator.innerHTML = `
                <div class="lpp-header">
                    <div class="lpp-badge"><span class="lpp-pulse-dot" style="background: ${badgeDotColor};"></span> ${badgeLabel}</div>
                    <div class="lpp-title">${titleText}</div>
                    <div class="lpp-percentage">0%</div>
                </div>
                <div class="lpp-bar-track">
                    <div class="lpp-bar-fill" style="width: 0%; ${isNano ? 'background: linear-gradient(90deg, #10b981, #06b6d4);' : ''}"></div>
                </div>
                <div class="lpp-footer">
                    <div class="lpp-tokens">0 / ${estimatedTokens.toLocaleString()} tokens</div>
                    <div class="lpp-time">⏱️ 0.0s</div>
                </div>
                ${initialStatus ? `<div class="nano-live-status" style="font-size: 11px; color: var(--text-muted, #64748b); margin-top: 6px; text-align: center; font-style: italic;">${initialStatus}</div>` : ''}
            `;
        }

        if (this.promptProgressTimer) {
            clearInterval(this.promptProgressTimer);
        }

        this.promptProgressTimer = setInterval(() => {
            if (!this.isPromptProcessing) {
                clearInterval(this.promptProgressTimer);
                this.promptProgressTimer = null;
                return;
            }

            const elapsedMs = Date.now() - this.promptProcessingStartTime;
            const elapsedSec = elapsedMs / 1000;
            const expectedDurationSec = this.promptProcessingExpectedDurationSec || 2.0;
            const estimatedTokens = this.promptProcessingEstimatedTokens || 50;
            const progressRatio = elapsedSec / expectedDurationSec;

            let percent;
            if (progressRatio < 1) {
                percent = Math.min(95, Math.round((1 - Math.pow(1 - Math.min(progressRatio, 0.95), 1.5)) * 95));
            } else {
                const overtime = elapsedSec - expectedDurationSec;
                percent = Math.min(99, Math.round(95 + (1 - Math.exp(-overtime / 8)) * 4));
            }

            const currentTokens = Math.min(estimatedTokens, Math.round(estimatedTokens * (percent / 100)));

            const currentIndicator = this.promptProcessingTargetDiv?.querySelector('#loading-indicator');
            if (currentIndicator) {
                const percentEl = currentIndicator.querySelector('.lpp-percentage');
                const fillEl = currentIndicator.querySelector('.lpp-bar-fill');
                const tokensEl = currentIndicator.querySelector('.lpp-tokens');
                const timeEl = currentIndicator.querySelector('.lpp-time');

                if (percentEl) percentEl.textContent = `${percent}%`;
                if (fillEl) fillEl.style.width = `${percent}%`;
                if (tokensEl) tokensEl.textContent = `${currentTokens.toLocaleString()} / ${estimatedTokens.toLocaleString()} tokens`;
                if (timeEl) timeEl.textContent = `⏱️ ${elapsedSec.toFixed(1)}s`;
            }
        }, 100);
    }

    updatePromptProcessingTokens(actualTokens) {
        if (!this.isPromptProcessing || !actualTokens || actualTokens <= 0) return;
        this.promptProcessingEstimatedTokens = actualTokens;
        const speed = this.promptProcessingLearnedSpeed || 70;
        this.promptProcessingExpectedDurationSec = Math.max(2.0, actualTokens / speed);

        const currentIndicator = this.promptProcessingTargetDiv?.querySelector('#loading-indicator');
        if (currentIndicator) {
            const tokensEl = currentIndicator.querySelector('.lpp-tokens');
            if (tokensEl) {
                const percentEl = currentIndicator.querySelector('.lpp-percentage');
                const percent = percentEl ? parseInt(percentEl.textContent) || 0 : 0;
                const currentTokens = Math.min(actualTokens, Math.round(actualTokens * (percent / 100)));
                tokensEl.textContent = `${currentTokens.toLocaleString()} / ${actualTokens.toLocaleString()} tokens`;
            }
        }
    }

    stopPromptProcessingProgress(completedSuccessfully = true) {
        if (!this.isPromptProcessing) return;
        this.isPromptProcessing = false;

        if (this.promptProgressTimer) {
            clearInterval(this.promptProgressTimer);
            this.promptProgressTimer = null;
        }

        if (completedSuccessfully && this.promptProcessingTargetDiv) {
            const elapsedMs = Date.now() - this.promptProcessingStartTime;
            const elapsedSec = Math.max(0.4, elapsedMs / 1000);

            if (this.promptProcessingEstimatedTokens > 30) {
                const actualSpeed = Math.round(this.promptProcessingEstimatedTokens / elapsedSec);
                if (actualSpeed >= 5 && actualSpeed <= 1000) {
                    try {
                        const model = this.models?.find(m => m.id === this.selectedModelId);
                        const modelKey = model ? (model.id || model.label || 'default') : 'default';
                        localStorage.setItem(`lpp_speed_${modelKey}`, actualSpeed);
                    } catch (_) {}
                }
            }

            const indicator = this.promptProcessingTargetDiv.querySelector('#loading-indicator');
            if (indicator) {
                const percentEl = indicator.querySelector('.lpp-percentage');
                const fillEl = indicator.querySelector('.lpp-bar-fill');
                const tokensEl = indicator.querySelector('.lpp-tokens');
                if (percentEl) percentEl.textContent = '100%';
                if (fillEl) {
                    fillEl.style.width = '100%';
                    fillEl.style.background = 'var(--success-color, #10b981)';
                }
                if (tokensEl) tokensEl.textContent = `${this.promptProcessingEstimatedTokens.toLocaleString()} / ${this.promptProcessingEstimatedTokens.toLocaleString()} tokens`;
            }
        }
    }

    handleScroll() {
        const isAtBottom = this.elements.chatArea.scrollHeight - this.elements.chatArea.scrollTop <= this.elements.chatArea.clientHeight + 10;
        if (isAtBottom) {
            this.userScrolledUp = false;
            this.autoScroll = true;
        } else {
            this.userScrolledUp = true;
            this.autoScroll = false;
        }
    }

    async checkContextMenuSelection() {
        const result = await chrome.storage.local.get('contextMenuSelection');
        if (result.contextMenuSelection) {
            this.elements.userInput.value = result.contextMenuSelection;
            this.autoResizeTextarea(this.elements.userInput);
            chrome.storage.local.remove('contextMenuSelection');
            this.elements.userInput.focus();
        }
    }

    loadAndApplyTheme() {
        chrome.storage.local.get('themePreference', (data) => {
            const pref = data.themePreference || 'system';
            this.applyTheme(pref);
        });
        chrome.runtime.onMessage.addListener((message) => {
            if (message.type === 'APPLY_THEME') {
                this.applyTheme(message.payload.theme);
            }
        });
    }

    loadAndApplyFontSize() {
        chrome.storage.local.get('messageFontSize', (data) => {
            const size = data.messageFontSize || 16;
            this.applyFontSize(size);
        });
        chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName === 'local' && changes.messageFontSize) {
                const newSize = changes.messageFontSize.newValue || 16;
                this.applyFontSize(newSize);
            }
        });
    }

    applyFontSize(size) {
        document.documentElement.style.setProperty('--message-font-size', size + 'px');
    }

    applyTheme(preference) {
        // Apply the preference using the global function
        window.applyThemePreference && window.applyThemePreference(document.documentElement, preference);

        // Update body class for backward compatibility
        if (preference === 'dark') {
            document.body.classList.add('dark-theme');
        } else if (preference === 'light') {
            document.body.classList.remove('dark-theme');
        } else {
            // For system, let the CSS media query handle it
            document.body.classList.remove('dark-theme');
        }

        // Update toggle button icon
        if (this.elements.themeToggleButton) {
            if (preference === 'dark') {
                this.elements.themeToggleButton.textContent = '☀️';
            } else if (preference === 'light') {
                this.elements.themeToggleButton.textContent = '🌙';
            } else {
                this.elements.themeToggleButton.textContent = '💻'; // System icon
            }
        }
    }

    toggleThemeAndSave() {
        // Get current preference
        chrome.storage.local.get('themePreference', (data) => {
            const currentPref = data.themePreference || 'system';
            let newPref;

            // Cycle through: system -> light -> dark -> system
            if (currentPref === 'system') {
                newPref = 'light';
            } else if (currentPref === 'light') {
                newPref = 'dark';
            } else {
                newPref = 'system';
            }

            chrome.storage.local.set({ themePreference: newPref }, () => {
                this.applyTheme(newPref);
                chrome.runtime.sendMessage({ type: 'THEME_CHANGED', payload: { theme: newPref } });
            });
        });
    }

    async checkPendingChat() {
        const result = await chrome.storage.local.get('pendingContinueChat');
        if (result.pendingContinueChat) {
            const { messages, modelId } = result.pendingContinueChat;
            await chrome.storage.local.remove('pendingContinueChat');

            // Load models first if needed
            if (!this.models) {
                await this.loadModels();
            }

            // Set model if available
            if (modelId) {
                const modelAvailable = this.models.some(m => m.id === modelId);
                if (modelAvailable) {
                    this.selectedModelId = modelId;
                    this.elements.modelSelector.value = modelId;
                    chrome.storage.local.set({ selectedModelId: modelId });
                } else {
                    // Fallback to first available model
                    this.selectedModelId = this.models[0].id;
                    this.elements.modelSelector.value = this.models[0].id;
                    chrome.storage.local.set({ selectedModelId: this.models[0].id });
                }
            }

            // Clear current chat and load history
            this.clearChat();
            this.conversationHistory = messages;
            messages.forEach(msg => {
                const messageDiv = this.displayMessage(msg.content, msg.role, false, msg.metrics);
                if (msg.role === 'assistant' && msg.webSources && msg.webSources.length > 0) {
                    this.displayWebSources(msg.webSources, messageDiv);
                }
            });
        }
    }

    async loadChat(chat) {
        // Load models first if needed
        if (!this.models) {
            await this.loadModels();
        }

        // Set model if available
        if (chat.modelId) {
            const modelAvailable = this.models.some(m => m.id === chat.modelId);
            if (modelAvailable) {
                this.selectedModelId = chat.modelId;
                this.elements.modelSelector.value = chat.modelId;
                chrome.storage.local.set({ selectedModelId: chat.modelId });
            }
        }

        this.currentChatId = chat.id;
        this.conversationHistory = chat.messages;
        this.elements.chatArea.innerHTML = ''; // Clear existing messages

        chat.messages.forEach(msg => {
            const messageDiv = this.displayMessage(msg.content, msg.role, false, msg.metrics);
            if (msg.role === 'assistant' && msg.webSources && msg.webSources.length > 0) {
                this.displayWebSources(msg.webSources, messageDiv);
            }
            if (msg.role === 'assistant' && msg.followUpQuestions && msg.followUpQuestions.length > 0 && this.enableSuggestedQuestions) {
                this.displayFollowUpQuestions(msg.followUpQuestions, messageDiv);
            }
        });

        this.displayMessage(`Loaded chat: ${chat.title} `, 'system');
    }

    // Add storage listener for pending chat
    setupStorageListener() {
        chrome.storage.onChanged.addListener((changes, namespace) => {
            if (namespace === 'local' && (changes.models || changes.selectedModelId)) {
                this.loadModels();
            }
            if (namespace === 'local' && changes.pendingContinueChat) {
                this.checkPendingChat();
            }
            if (namespace === 'local' && changes.prompts) {
                this.loadPrompts();
            }
            if (namespace === 'local' && changes.ttsModels) {
                this.loadTtsModels();
            }
            if (namespace === 'local' && changes.enableSuggestedQuestions) {
                this.enableSuggestedQuestions = changes.enableSuggestedQuestions.newValue !== false;
            }
            if (namespace === 'local' && changes.autoReadTts !== undefined) {
                this.autoReadTts = !!changes.autoReadTts.newValue;
                if (this.elements.autoReadTtsToggle) {
                    this.elements.autoReadTtsToggle.checked = this.autoReadTts;
                }
            }
        });
    }

    // Input validation function
    validateUserInput(input) {
        // Use the comprehensive InputValidator
        const validation = this.inputValidator.validate(input);

        if (!validation.valid) {
            console.warn('Input validation failed:', validation.error);
            return false;
        }

        // Display warnings if any
        if (validation.warnings && validation.warnings.length > 0) {
            console.warn('Input validation warnings:', validation.warnings);
        }

        return true;
    }

    async extractPageContext() {
        let currentTabId = null;
        let currentTabUrl = null;
        // Get tab info with retry
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const tabs = await new Promise((resolve, reject) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (chrome.runtime.lastError) return reject(chrome.runtime.lastError);
                    resolve(tabs);
                }));
                if (tabs && tabs.length > 0 && tabs[0].id && tabs[0].url) {
                    currentTabId = tabs[0].id;
                    currentTabUrl = tabs[0].url;
                    break;
                }
                if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 200));
            } catch (error) {
                if (attempt === 2) return '';
                await new Promise(resolve => setTimeout(resolve, 200));
            }
        }
        if (!currentTabId) return '';
        // Extract content
        try {
            const response = await chrome.runtime.sendMessage({ type: 'EXTRACT_PAGE_CONTEXT', payload: { tabId: currentTabId, tabUrl: currentTabUrl } });
            return response.success ? response.pageContent : '';
        } catch (error) {
            console.error('Error extracting page context for debate:', error);
            return '';
        }
    }
}

// Add theme listener to receive updates from other parts of the extension
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'APPLY_THEME') {
        // Apply theme without saving (since it's already saved)
        const newTheme = message.payload.theme;
        if (newTheme === 'dark') {
            document.body.classList.add('dark-theme');
        } else {
            document.body.classList.remove('dark-theme');
        }
    } else if (message.type === 'CLEAR_CHAT_AND_REINITIALIZE') {
        const chatControllerInstance = window.chatController;
        if (chatControllerInstance) {
            chatControllerInstance.clearChat();
        }
        sendResponse({ success: true });
    } else if (message.type === 'CONTINUE_CHAT') {
        // Handle continue chat message from history page
        const chatMessages = message.payload.chatMessages;
        const modelId = message.payload.modelId;

        if (chatMessages && chatMessages.length > 0) {
            // Ensure ChatController is initialized
            const initController = () => {
                const chatControllerInstance = window.chatController;
                if (chatControllerInstance && chatControllerInstance.models) {
                    // Set model if available
                    if (modelId) {
                        const modelAvailable = chatControllerInstance.models.some(m => m.id === modelId);
                        if (modelAvailable) {
                            chatControllerInstance.selectedModelId = modelId;
                            chatControllerInstance.elements.modelSelector.value = modelId;
                            chrome.storage.local.set({ selectedModelId: modelId });
                        } else {
                            console.warn(`Model ${modelId} not available.Using current model.`);
                        }
                    }

                    chatControllerInstance.clearChat(); // Clear current chat
                    chatControllerInstance.conversationHistory = chatMessages; // Set history
                    chatMessages.forEach(msg => {
                        chatControllerInstance.displayMessage(msg.content, msg.role);
                    });
                    sendResponse({ success: true });
                } else {
                    // Retry after short delay if controller not ready
                    setTimeout(initController, 100);
                }
            };

            initController();
            return true; // Keep message channel open
        } else {
            sendResponse({ success: false, error: 'No messages to load.' });
            return true;
        }
    } else if (message.type === 'SHOW_RETRY_NOTICE') {
        const chatControllerInstance = window.chatController;
        if (chatControllerInstance) {
            chatControllerInstance.displayRetryNotice(message.payload);
        }
        sendResponse({ success: true });
    }
});

// SVG Icon functions for message actions
function getCopyIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
    </svg>`;
}

function getSuccessIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 6 9 17l-5-5"></path>
    </svg>`;
}

function getRegenerateIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M1 4v6h6"></path>
        <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
    </svg>`;
}

function getPlayIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
    </svg>`;
}

function getPauseIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="6" y="4" width="4" height="16"></rect>
        <rect x="14" y="4" width="4" height="16"></rect>
    </svg>`;
}

function getLoadingIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2v4"></path>
        <path d="M12 18v4"></path>
        <path d="M4.93 4.93l2.83 2.83"></path>
        <path d="M16.24 16.24l2.83 2.83"></path>
        <path d="M2 12h4"></path>
        <path d="M18 12h4"></path>
        <path d="M4.93 19.07l2.83-2.83"></path>
        <path d="M16.24 7.76l2.83-2.83"></path>
    </svg>`;
}

function getSpeedIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
    </svg>`;
}

function getCostIconSvg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="1" x2="12" y2="23"></line>
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
    </svg>`;
}

function formatCost(cost) {
    if (!cost || cost <= 0) return '$0.00';
    if (cost < 0.0001) return `$${cost.toFixed(6)}`;
    if (cost < 0.001) return `$${cost.toFixed(5)}`;
    if (cost < 0.01) return `$${cost.toFixed(4)}`;
    if (cost < 1) return `$${cost.toFixed(3)}`;
    return `$${cost.toFixed(2)}`;
}

function formatSpeed(speed) {
    if (!speed || isNaN(speed) || speed <= 0) return '0.0 t/s';
    return `${speed.toFixed(1)} t/s`;
}

// Export functions for use
window.getCopyIconSvg = getCopyIconSvg;
window.getSuccessIconSvg = getSuccessIconSvg;
window.getRegenerateIconSvg = getRegenerateIconSvg;
window.getPlayIconSvg = getPlayIconSvg;
window.getPauseIconSvg = getPauseIconSvg;
window.getLoadingIconSvg = getLoadingIconSvg;
window.getSpeedIconSvg = getSpeedIconSvg;
window.getCostIconSvg = getCostIconSvg;
window.formatCost = formatCost;
window.formatSpeed = formatSpeed;

window.ChatController = ChatController;

// Theme preference helper - additive, dependency-free
// Usage: applyThemePreference(document.documentElement, preference)
// preference: "system" | "light" | "dark" | null/undefined
function applyThemePreference(rootEl = document.documentElement, preference) {
    let mode = 'system';
    if (preference === 'light') {
        rootEl.setAttribute('data-theme', 'light');
        mode = 'light';
    } else if (preference === 'dark') {
        rootEl.setAttribute('data-theme', 'dark');
        mode = 'dark';
    } else {
        // System (default) - remove explicit override and let media query drive
        rootEl.removeAttribute('data-theme');
        mode = 'system';
    }
    return mode;
}

// Expose helper globally for all pages
window.applyThemePreference = applyThemePreference;
