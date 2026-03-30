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

// Helper function to convert markdown text to HTML format.
function markdownToHtml(md) {
    if (!md) return '';

    // First, escape HTML characters to prevent XSS (if not already handled by sanitization)
    // Note: markdownToHtml is usually followed by sanitizeHtml.

    // Convert Markdown to HTML (Manual basic implementation)
    let html = escapeHtml(md);

    // Apply markdown transformations
    // Code blocks (e.g., ```javascript
    // code
    // ```)
    html = html.replace(/```(\w+)?\n([\s\S]*?)```/g, (match, lang, code) => {
        const languageClass = lang ? `language-${lang}` : '';
        return `<pre><code class="${languageClass}">${code.trim()}</code></pre>`;
    });

    // Inline code (e.g., `code`)
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold text (e.g., **bold**)
    html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

    // Italic text (e.g., *italic*)
    html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

    // Newlines to <br> tags
    html = html.replace(/\n/g, '<br>');

    return sanitizeHtml(html);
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

        // Throttled rendering for streaming messages
        this.pendingStreamText = null;
        this.pendingStreamDiv = null;
        this.streamRenderScheduled = false;

        // Initialize security validators
        this.inputValidator = new InputValidator();
        this.passwordValidator = new PasswordValidator();

        this.bindElements();
        this.addEventListeners();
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
    }

    async loadSettings() {
        const data = await chrome.storage.local.get('enableSuggestedQuestions');
        this.enableSuggestedQuestions = data.enableSuggestedQuestions !== false;
    }

    async checkAuthStatus() {
        try {
            const response = await chrome.runtime.sendMessage({ type: 'CHECK_AUTH_STATUS' });
            if (response && response.success && !response.isAuthenticated) {
                // If not authenticated, prompt for password immediately
                const password = await this.promptForMasterPassword();
                if (password) {
                    await chrome.runtime.sendMessage({ type: 'SET_MASTER_PASSWORD', payload: { password } });
                }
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
        if (!this.enableSuggestedQuestions) return;
        let container = assistantMessageDiv.querySelector('.follow-up-container');
        if (container) {
            container.remove(); // Remove existing one to prevent duplicates
        }

        container = document.createElement('div');
        container.className = 'follow-up-container';

        const title = document.createElement('h4');
        title.className = 'follow-up-title';
        title.textContent = 'Suggested Questions';
        container.appendChild(title);

        const questionsContainer = document.createElement('div');
        questionsContainer.className = 'follow-up-questions';

        questions.forEach(question => {
            const button = document.createElement('button');
            button.className = 'follow-up-question-btn';
            button.textContent = question;
            button.addEventListener('click', () => {
                this.elements.userInput.value = question;
                this.handleSendMessage();
                // Optional: scroll to bottom and focus input
                this.elements.userInput.focus();
                this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
            });
            questionsContainer.appendChild(button);
        });

        container.appendChild(questionsContainer);

        // Append inside the message div, after the content
        assistantMessageDiv.appendChild(container);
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
                this.isCouncilMode = e.target.checked;
                // Disable Debate Mode if Council Mode is enabled
                if (this.isCouncilMode && this.elements.debateModeToggle && this.elements.debateModeToggle.checked) {
                    this.elements.debateModeToggle.checked = false;
                    this.isDebateMode = false;
                    this.toggleDebateConfig(false);
                }
                this.toggleCouncilConfig(this.isCouncilMode);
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
                this.isDebateMode = e.target.checked;
                // Disable Council Mode if Debate Mode is enabled
                if (this.isDebateMode && this.elements.councilModeToggle && this.elements.councilModeToggle.checked) {
                    this.elements.councilModeToggle.checked = false;
                    this.isCouncilMode = false;
                    this.toggleCouncilConfig(false);
                }
                this.toggleDebateConfig(this.isDebateMode);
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
        this.selectedModelId = data.selectedModelId || (this.models.length > 0 ? this.models.find(m => m.isDefault)?.id || this.models[0].id : null);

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

        // Initialize custom ModelSelector (will hide the select but use its value)
        if (typeof ModelSelector !== 'undefined') {
            this.modelSelectorInstance = new ModelSelector(
                this.elements.modelSelector,
                this.models,
                (modelId) => this.handleModelChange(modelId),
                (modelId) => this.handleToggleFavorite(modelId)
            );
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
        this.conversationHistory = [];
        this.currentChatId = null; // Reset the current chat ID
        this.elements.chatArea.innerHTML = '';
        this.displayMessage('New chat started.', 'system');
        this.elements.userInput.focus();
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

            let streamResponse = await chrome.runtime.sendMessage({ type: 'START_STREAMING', payload });

            // Set active stream ID from response
            if (streamResponse.success && streamResponse.streaming && streamResponse.streamId) {
                this.activeStreamId = streamResponse.streamId;
            } else {
                this.activeStreamId = payload.streamId; // Fallback
            }

            // Handle master password requirement
            if (streamResponse.error && streamResponse.error.includes('Master password not set')) {
                const password = await this.promptForMasterPassword();
                if (password) {
                    await chrome.runtime.sendMessage({ type: 'SET_MASTER_PASSWORD', payload: { password } });
                    // Retry sending the message
                    streamResponse = await chrome.runtime.sendMessage({ type: 'START_STREAMING', payload });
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
            this.displayMessage(`Error: ${error.message}`, 'system');
        } finally {
            this.isGenerating = false;
            this.toggleStopButton(false);
            this.activeStreamId = null; // Clear active stream ID
        }
    }

    autoResizeTextarea(textarea) {
        textarea.style.height = 'auto';
        textarea.style.height = textarea.scrollHeight + 'px';
    }

    async handleStreamingResponse(assistantMessageDiv, initialContent = '') {
        let accumulatedText = initialContent;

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
                    accumulatedText += streamChunk.chunk;
                    this.updateStreamingMessage(assistantMessageDiv, accumulatedText);
                }

                if (streamChunk.done) {
                    streamComplete = true;
                }
            }
        } catch (error) {
            console.error('Error during streaming response:', error);

            // Even if error, finalize what we have so far to ensure proper formatting/rescue
            if (accumulatedText) {
                this.finishStreamingMessage(assistantMessageDiv, accumulatedText);
            }

            this.displayMessage(`Streaming error: ${error.message}`, 'system');
            return; // Exit early on error
        } finally {
            // Always notify the background script to clean up and log the stream.
            if (this.activeStreamId) {
                chrome.runtime.sendMessage({
                    type: 'STOP_STREAMING',
                    payload: { streamId: this.activeStreamId }
                }).catch(e => console.warn("Could not send stop streaming message on completion", e));
            }
        }

        // Process final text for follow-up questions using the updated tryParseFollowUpQuestions
        const parsedResult = this.tryParseFollowUpQuestions(accumulatedText);
        let mainContent = parsedResult.mainContent;
        let followUpQuestions = parsedResult.questions;

        this.finishStreamingMessage(assistantMessageDiv, mainContent);
        if (followUpQuestions.length > 0) {
            this.displayFollowUpQuestions(followUpQuestions, assistantMessageDiv);
        }

        const assistantMessageEntry = { role: 'assistant', content: mainContent };
        this.conversationHistory.push(assistantMessageEntry);
        this.saveChat(); // Save chat history after streaming completes
    }

    tryParseFollowUpQuestions(fullText) {
        let mainContent = fullText;
        let questions = [];

        if (!this.enableSuggestedQuestions) {
            return { mainContent, questions };
        }

        // 1. Try Explicit Separator Strategy (JSON)
        const separator = '---FOLLOW_UP_QUESTIONS---';
        if (fullText.includes(separator)) {
            const parts = fullText.split(separator);
            mainContent = parts[0].trim();
            const jsonPart = parts[1].trim();

            try {
                // Try to clean up any markdown code blocks wrapping the JSON
                const cleanJson = jsonPart.replace(/^```json\s*/, '').replace(/^```\s*/, '').replace(/\s*```$/, '');
                const data = JSON.parse(cleanJson);
                if (data && data.questions && Array.isArray(data.questions)) {
                    questions = data.questions;
                    return { mainContent, questions };
                }
            } catch (e) {
                console.warn('Failed to parse explicit follow-up questions JSON:', e);
                // Fallthrough to heuristic if JSON parse fails (though unlikely to match if it was just messy JSON)
            }
        }

        // 2. Fallback Heuristic Strategy (for models that ignore the JSON instruction)
        const lines = mainContent.split('\n'); // Use mainContent in case we stripped a bad separator
        let questionStartIndex = -1;
        let potentialQuestionLines = [];
        let hasExplicitHeader = false;

        // Iterate from the end to find a block of questions or a question header
        for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i].trim();

            if (line.match(/^(\d+\.|\*|-)\s+(?!\*\*)[^\s]+.*/)) {
                questionStartIndex = i;
                potentialQuestionLines.unshift(line);
            } else if (line.match(/^(Questions|Suggested Questions|Follow-up Questions|Further Questions|Possible Questions):/i)) {
                if (questionStartIndex === -1 || questionStartIndex === i + 1) {
                    questionStartIndex = i;
                    potentialQuestionLines.unshift(line);
                    hasExplicitHeader = true;
                }
                break;
            } else if (line === '' && potentialQuestionLines.length > 0) {
                break;
            } else if (potentialQuestionLines.length > 0) {
                break;
            }
        }

        const isLikelyQuestionBlock = hasExplicitHeader || (potentialQuestionLines.length >= 2 && questionStartIndex > lines.length * 0.7);

        if (questionStartIndex !== -1 && potentialQuestionLines.length > 0 && isLikelyQuestionBlock) {
            const potentialMainContent = lines.slice(0, questionStartIndex).join('\n').trim();

            if (potentialMainContent.length > 10) { // Don't steal everything
                const extractedQuestions = [];
                for (const line of potentialQuestionLines) {
                    const trimmedLine = line.trim();
                    const match = trimmedLine.match(/^(\d+\.|\*|-)\s*(.+)/);
                    if (match && match[2].length > 5) {
                        extractedQuestions.push(match[2].trim());
                    }
                }

                if (extractedQuestions.length > 0) {
                    questions = extractedQuestions;
                    mainContent = potentialMainContent;
                }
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

        // Handle streaming partial think tags (unclosed) at the very end
        // Only if we haven't stripped everything already
        // Strict partial match: must start at begin or new line
        const partialMatch = contentToRender.match(/(?:^|\n)<(think|thinking)\b[^>]*>([\s\S]*?)$/i);

        if (partialMatch) {
            const partialContent = partialMatch[2];
            // Remove the partial block from contentToRender
            contentToRender = contentToRender.replace(partialMatch[0], '').trim();

            // Treat partial content as the last thinking block
            thinkingBlocks.push(partialContent);
        }

        // For final messages, if thinking was started but no complete blocks found, check for unclosed think at end
        if (isFinal && thinkingBlocks.length === 0) {
            const unclosedMatch = contentToRender.match(/(?:^|\n)<(think|thinking)\b[^>]*>([\s\S]*)$/i);
            if (unclosedMatch) {
                const unclosedContent = unclosedMatch[2];
                contentToRender = contentToRender.replace(unclosedMatch[0], '').trim();
                thinkingBlocks.push(unclosedContent);
            }
        }

        if (thinkingBlocks.length > 0) {
            thinkingElement = document.createElement('details');
            thinkingElement.className = 'thinking-details';
            // Open by default if it's the only thing or if streaming and valid content is just starting
            if (!isFinal) thinkingElement.open = true;

            const summary = document.createElement('summary');
            summary.textContent = isFinal ? 'Thinking Process' : 'Thinking...';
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
        // This handles cases where </think> is prepended to content by streaming transformation
        contentToRender = contentToRender.replace(/<\/?(think|thinking)\b[^>]*>/gi, '').trim();

        return {
            html: markdownToHtml(contentToRender),
            thinkingElement: thinkingElement
        };
    }

    handleApiResponse(response, assistantMessageDiv) {
        assistantMessageDiv.classList.remove('loading');
        // Remove loading indicator if present, preserve header
        const loadingIndicator = assistantMessageDiv.querySelector('#loading-indicator');
        if (loadingIndicator) {
            loadingIndicator.remove();
        }

        if (response.success) {
            this.renderMessageContent(assistantMessageDiv, response.data, 'assistant');
            const assistantMessageEntry = { role: 'assistant', content: response.data };
            this.conversationHistory.push(assistantMessageEntry);
            this.saveChat(); // Save chat history after API response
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

    displayMessage(text, sender, isLoading = false) {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message', 'chat-message', `${sender}-message`);

        if (isLoading) {
            messageDiv.innerHTML = '<div id="loading-indicator"><span></span><span></span><span></span></div>';
        } else {
            this.renderMessageContent(messageDiv, text, sender);
        }

        this.elements.chatArea.appendChild(messageDiv);

        const thinkingContainer = messageDiv.querySelector('.thinking-container');
        if (thinkingContainer) {
            thinkingContainer.classList.add('thinking-active');
        }

        if (this.autoScroll) {
            this.elements.chatArea.scrollTop = this.elements.chatArea.scrollHeight;
        }
        return messageDiv;
    }

    renderMessageContent(div, text, sender) {
        // Find or create content wrapper
        let contentWrapper = div.querySelector('.message-content');
        if (!contentWrapper) {
            contentWrapper = document.createElement('div');
            contentWrapper.className = 'message-content';
            div.appendChild(contentWrapper);
        }

        const formatted = this.formatMessageContent(text, true);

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

        // Ensure actions are only added once
        if (!div.querySelector('.message-actions')) {
            this.addMessageActions(div, text, sender);
        }
    }

    addMessageActions(div, text, sender) {
        const actionsDiv = document.createElement('div');
        actionsDiv.className = 'message-actions';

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
        actionsDiv.appendChild(copyBtn);

        if (sender === 'assistant') {
            const regenBtn = document.createElement('button');
            regenBtn.className = 'action-btn regen-btn';
            regenBtn.title = 'Regenerate';
            regenBtn.innerHTML = getRegenerateIconSvg();
            regenBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                this.handleRegenerate(div, text);
            });
            actionsDiv.appendChild(regenBtn);

            const ttsBtn = document.createElement('button');
            ttsBtn.className = 'action-btn tts-btn';
            ttsBtn.title = 'Play TTS';
            ttsBtn.innerHTML = getPlayIconSvg();
            ttsBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                await this.handleTtsPlay(ttsBtn, text);
            });
            actionsDiv.appendChild(ttsBtn);
        }

        div.appendChild(actionsDiv);
    }

    async loadTtsModels() {
        try {
            const result = await chrome.storage.local.get('ttsModels');
            this.ttsModels = result.ttsModels || [];
            this.selectedTtsModelId = this.ttsModels.find(m => m.isDefault)?.id || (this.ttsModels.length > 0 ? this.ttsModels[0].id : null);
        } catch (error) {
            console.error('Error loading TTS models:', error);
            this.ttsModels = [];
            this.selectedTtsModelId = null;
        }
    }

    async handleTtsPlay(button, text) {
        button.disabled = true;
        button.innerHTML = getLoadingIconSvg(); // Optional: show loading

        if (!this.selectedTtsModelId) {
            this.displayMessage('No TTS model configured. Please add one in Options.', 'system');
            button.disabled = false;
            button.innerHTML = getPlayIconSvg();
            return;
        }

        const ttsModel = this.ttsModels.find(m => m.id === this.selectedTtsModelId);
        if (!ttsModel) {
            this.displayMessage('TTS model not found.', 'system');
            button.disabled = false;
            button.innerHTML = getPlayIconSvg();
            return;
        }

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
                payload: { modelId: this.selectedTtsModelId, text: chunk, voice: ttsModel.defaultVoice || 'af_sky' }
            }));

            const responses = await Promise.all(ttsPromises);

            // Check for errors
            for (const response of responses) {
                if (!response.success) {
                    // Check if error is due to missing master password
                    if (response.error && response.error.includes('Master password not set')) {
                        // Prompt user for password
                        const password = await this.promptForMasterPassword(false);
                        if (password) {
                            // Initialize crypto with the password
                            await chrome.runtime.sendMessage({
                                type: 'SET_MASTER_PASSWORD',
                                payload: { password }
                            });

                            // Retry TTS generation
                            return this.handleTtsPlay(button, text);
                        } else {
                            throw new Error('Master password required for TTS');
                        }
                    }
                    throw new Error(response.error || 'Failed to generate TTS');
                }
            }

            // Create audio objects
            const audioUrls = responses.map((response, index) => {
                const audioBlob = new Blob([new Uint8Array(response.audio)], { type: response.contentType || 'audio/mpeg' });
                if (audioBlob.size === 0) {
                    console.error('[CHAT_SHARED] Empty audio blob detected for chunk:', chunks[index]);
                    throw new Error('Received empty audio blob from TTS API');
                }
                return URL.createObjectURL(audioBlob);
            });

            const audioPlayerPopup = new AudioPlayerPopup();
            audioPlayerPopup.load(audioUrls, true);

        } catch (error) {
            console.error('TTS playback error:', error);
            this.displayMessage(`TTS error: ${error.message}`, 'system');
        } finally {
            button.disabled = false;
            button.innerHTML = getPlayIconSvg();
        }
    }

    async promptForMasterPassword(isNewPassword = false) {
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

            const promptContainer = document.createElement('div');
            promptContainer.id = 'master-password-prompt';
            promptContainer.className = 'master-password-prompt-container';

            const promptBox = document.createElement('div');
            promptBox.className = 'master-password-prompt-box';

            const title = document.createElement('h3');
            title.textContent = isNewPassword ? 'Create Master Password' : 'Master Password Required';

            const description = document.createElement('p');
            description.style.fontSize = '0.9em';
            description.style.color = 'var(--text-color-secondary)';
            description.textContent = isNewPassword ?
                'Create a strong password to protect your API keys' :
                'Enter your master password to continue';

            const input = document.createElement('input');
            input.type = 'password';
            input.placeholder = isNewPassword ? 'Create a strong password' : 'Enter your master password';

            // Strength meter for new passwords
            let strengthMeter, strengthLabel, errorMessage, confirmInput;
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

                errorMessage = document.createElement('div');
                errorMessage.className = 'password-errors';
                errorMessage.style.fontSize = '0.85em';
                errorMessage.style.color = 'var(--error-color, #d32f2f)';
                errorMessage.style.marginTop = '8px';

                confirmInput = document.createElement('input');
                confirmInput.type = 'password';
                confirmInput.placeholder = 'Confirm password';
                confirmInput.style.marginTop = '12px';

                // Real-time validation
                input.addEventListener('input', () => {
                    const validation = this.passwordValidator.validate(input.value);

                    // Update strength meter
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

                    // Display errors
                    if (validation.errors.length > 0 && input.value.length > 0) {
                        errorMessage.innerHTML = validation.errors.map(err => `• ${err}`).join('<br>');
                    } else {
                        errorMessage.innerHTML = '';
                    }
                });
            }

            const submitBtn = document.createElement('button');
            submitBtn.textContent = isNewPassword ? 'Create Password' : 'Submit';
            submitBtn.className = 'primary';

            const cancelBtn = document.createElement('button');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.className = 'secondary';

            const handleSubmit = async () => {
                const password = input.value;

                if (!password) {
                    input.focus();
                    return;
                }

                // Validate password strength for new passwords
                if (isNewPassword) {
                    const validation = this.passwordValidator.validate(password);
                    if (!validation.valid) {
                        alert('Password does not meet security requirements:\n' + validation.errors.join('\n'));
                        return;
                    }

                    // Check confirmation
                    if (confirmInput && password !== confirmInput.value) {
                        alert('Passwords do not match');
                        confirmInput.focus();
                        return;
                    }

                    // Reset attempts on successful password creation
                    await this.passwordValidator.resetAttempts();
                } else {
                    // For existing password, just check rate limit was already done
                }

                promptContainer.remove();
                resolve(password);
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
                promptBox.appendChild(errorMessage);
                promptBox.appendChild(confirmInput);
            }

            promptBox.appendChild(submitBtn);
            promptBox.appendChild(cancelBtn);
            promptContainer.appendChild(promptBox);

            this.elements.chatArea.appendChild(promptContainer);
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

        this.streamRenderScheduled = false;

        const text = this.pendingStreamText;
        const messageDiv = this.pendingStreamDiv;

        if (!text || !messageDiv) return;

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

    finishStreamingMessage(messageDiv, text) {
        // Cancel any pending render to prevent race conditions (overwriting final state)
        if (this.streamRenderScheduled) {
            cancelAnimationFrame(this.streamRenderRequestId); // Assuming we save the ID, or we just rely on the flag? 
            // Actually, we need to track the ID to cancel it. 
            // If we don't track ID, we can just clear the pending flag and ensure renderStreamingUpdate checks it.
            this.streamRenderScheduled = false;
        }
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

        // Add actions if they don't exist
        if (!messageDiv.querySelector('.message-actions')) {
            const actionsDiv = document.createElement('div');
            actionsDiv.className = 'message-actions';

            // Copy Button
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
                    setTimeout(() => copyBtn.innerHTML = getCopyIconSvg(), 1500);
                } catch (error) {
                    this.fallbackCopyToClipboard(stripThinkingTags(text));
                }
            });
            actionsDiv.appendChild(copyBtn);

            // Regen/TTS
            const regenBtn = document.createElement('button');
            regenBtn.className = 'action-btn regen-btn';
            regenBtn.title = 'Regenerate';
            regenBtn.innerHTML = getRegenerateIconSvg();
            regenBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handleRegenerate(messageDiv, text);
            });
            actionsDiv.appendChild(regenBtn);

            const ttsBtn = document.createElement('button');
            ttsBtn.className = 'action-btn tts-btn';
            ttsBtn.title = 'Play TTS';
            ttsBtn.innerHTML = getPlayIconSvg();
            ttsBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handleTtsPlay(ttsBtn, text);
            });
            actionsDiv.appendChild(ttsBtn);

            messageDiv.appendChild(actionsDiv);
        }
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

        try {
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

            // Handle master password requirement
            if (response.error && response.error.includes('Master password not set')) {
                const password = await this.promptForMasterPassword();
                if (password) {
                    await chrome.runtime.sendMessage({
                        type: 'SET_MASTER_PASSWORD',
                        payload: { password }
                    });
                    // Retry regeneration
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

            let newContent = '';
            if (response.streaming) {
                this.activeStreamId = response.regenerationStreamId; // Track the specific stream ID for regeneration
                let streamComplete = false;
                while (!streamComplete && !this.stopGeneration) {
                    const streamChunk = await chrome.runtime.sendMessage({
                        type: 'FETCH_NEXT_REGEN_CHUNK',
                        payload: { regenerationStreamId: response.regenerationStreamId }
                    });

                    if (streamChunk.done) {
                        streamComplete = true;
                    } else if (streamChunk.chunk) {
                        newContent += streamChunk.chunk;
                        this.updateStreamingMessage(messageDiv, newContent);
                    }

                    if (!streamChunk.success && !streamComplete) {
                        throw new Error(streamChunk.error || 'Streaming error');
                    }
                }
            } else {
                newContent = response.data;
            }

            // Process final text for follow-up questions
            const separator = 'FOLLOW_UP_QUESTIONS---';
            let mainContent = newContent;
            let followUpQuestions = [];

            if (newContent.includes(separator)) {
                const parts = newContent.split(separator);
                mainContent = parts[0].replace(/---$/, '').trim();
                const followUpJson = parts[1];
                try {
                    const followUpData = JSON.parse(followUpJson);
                    if (followUpData.questions && Array.isArray(followUpData.questions)) {
                        followUpQuestions = followUpData.questions;
                    }
                } catch (e) {
                    console.warn('Could not parse follow-up questions JSON:', followUpJson);
                }
            }

            // Update history and UI with the final content
            this.conversationHistory.splice(assistantMsgIndex, 1, { role: 'assistant', content: mainContent });
            this.finishStreamingMessage(messageDiv, mainContent);
            if (followUpQuestions.length > 0 && this.enableSuggestedQuestions) {
                this.displayFollowUpQuestions(followUpQuestions, messageDiv);
            }

        } catch (error) {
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
                this.displayMessage(msg.content, msg.role);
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
            this.displayMessage(msg.content, msg.role);
        });

        this.displayMessage(`Loaded chat: ${chat.title} `, 'system');
    }

    // Add storage listener for pending chat
    setupStorageListener() {
        chrome.storage.onChanged.addListener((changes, namespace) => {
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

// Export functions for use
window.getCopyIconSvg = getCopyIconSvg;
window.getSuccessIconSvg = getSuccessIconSvg;
window.getRegenerateIconSvg = getRegenerateIconSvg;
window.getPlayIconSvg = getPlayIconSvg;
window.getPauseIconSvg = getPauseIconSvg;
window.getLoadingIconSvg = getLoadingIconSvg;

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
