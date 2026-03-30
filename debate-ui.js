// Debate UI Manager
// Handles all UI updates and interactions for the debate view

class DebateUI {
    constructor() {
        this.elements = {};
        this.currentDebateId = null;
        this.debaterColors = ['#10b981', '#ef4444', '#8b5cf6', '#f59e0b'];
    }

    /**
     * Initialize UI and bind elements
     */
    init() {
        this.bindElements();
        this.addEventListeners();
        this.loadModels();
        this.updatePageContextPreview();
    }

    /**
     * Bind DOM elements
     */
    bindElements() {
        // Setup panel
        this.elements.debateSetup = document.getElementById('debate-setup');
        this.elements.topicInput = document.getElementById('debate-topic');
        this.elements.usePageTitleBtn = document.getElementById('use-page-title-btn');
        this.elements.includePageContext = document.getElementById('include-page-context');
        this.elements.pageContextPreview = document.getElementById('page-context-preview');
        this.elements.debaterList = document.getElementById('debater-list');
        this.elements.debaterCount = document.getElementById('debater-count');
        this.elements.hostSelector = document.getElementById('host-selector');
        this.elements.rebuttalRounds = document.getElementById('rebuttal-rounds');
        this.elements.startDebateBtn = document.getElementById('start-debate-btn');

        // History
        this.elements.debateHistory = document.getElementById('debate-history');
        this.elements.debateSearch = document.getElementById('debate-search');
        this.elements.historyList = document.getElementById('history-list');

        // Main area
        this.elements.debateStage = document.getElementById('debate-stage');
        this.elements.debateTopicDisplay = document.getElementById('debate-topic-display');
        this.elements.debatePhase = document.getElementById('debate-phase');
        this.elements.debateProgress = document.getElementById('debate-progress');
        this.elements.participantsBar = document.getElementById('participants-bar');
        this.elements.hostName = document.getElementById('host-name');
        this.elements.debatersList = document.getElementById('debaters-list');

        // Controls
        this.elements.newDebateBtn = document.getElementById('new-debate-btn');
        this.elements.pauseDebateBtn = document.getElementById('pause-debate-btn');
        this.elements.resumeDebateBtn = document.getElementById('resume-debate-btn');
        this.elements.stopDebateBtn = document.getElementById('stop-debate-btn');
        this.elements.exportDebateBtn = document.getElementById('export-debate-btn');
        this.elements.themeToggleBtn = document.getElementById('theme-toggle-btn');
    }

    /**
     * Add event listeners
     */
    addEventListeners() {
        // Setup listeners will be added by controller
        // Back button
        const backBtn = document.getElementById('back-to-chat-btn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                window.location.href = 'sidepanel.html';
            });
        }

        // Theme toggle
        if (this.elements.themeToggleBtn) {
            this.elements.themeToggleBtn.addEventListener('click', () => this.toggleTheme());
        }
    }

    /**
     * Load models from storage and populate selectors
     */
    async loadModels() {
        try {
            const result = await chrome.storage.local.get('modelConfigs');
            const models = result.modelConfigs || [];

            // Populate debater checkboxes
            this.elements.debaterList.innerHTML = '';
            models.forEach(model => {
                const label = document.createElement('label');
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.value = model.id;
                checkbox.dataset.modelName = model.name;

                label.appendChild(checkbox);
                label.appendChild(document.createTextNode(model.name));
                this.elements.debaterList.appendChild(label);
            });

            // Populate host dropdown
            this.elements.hostSelector.innerHTML = '<option value="">Select host...</option>';
            models.forEach(model => {
                const option = document.createElement('option');
                option.value = model.id;
                option.textContent = model.name;
                this.elements.hostSelector.appendChild(option);
            });

        } catch (error) {
            console.error('Error loading models:', error);
        }
    }

    /**
     * Update page context preview
     */
    async updatePageContextPreview() {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab) {
                const preview = `From: ${tab.title}`;
                this.elements.pageContextPreview.textContent = preview;
            }
        } catch (error) {
            console.error('Error updating context preview:', error);
        }
    }

    /**
     * Show welcome screen
     */
    showWelcomeScreen() {
        this.elements.debateStage.innerHTML = `
            <div class="welcome-screen">
                <div class="welcome-icon">⚖️</div>
                <h2>Welcome to AI Debate Arena</h2>
                <p>Configure your debate in the sidebar and click "Start Debate" to begin.</p>
                <p class="text-secondary">Multiple AI models will engage in structured debates, 
                   moderated by a host AI that generates questions based on your topic.</p>
            </div>
        `;
    }

    /**
     * Show debate stage
     */
    showDebateStage(topic, host, debaters) {
        this.elements.debateTopicDisplay.textContent = topic;
        this.elements.debateStage.innerHTML = '';

        // Show progress bar
        this.elements.debateProgress.classList.remove('hidden');

        // Show participants bar
        this.elements.participantsBar.classList.remove('hidden');
        this.elements.hostName.textContent = host.name;

        // Show debaters
        this.elements.debatersList.innerHTML = '';
        debaters.forEach((debater, index) => {
            const chip = document.createElement('div');
            chip.className = 'participant';
            chip.innerHTML = `
                <span class="participant-role">${debater.position}</span>
                <span class="participant-name">${debater.name}</span>
            `;
            this.elements.debatersList.appendChild(chip);
        });

        // Show controls
        this.elements.pauseDebateBtn.classList.remove('hidden');
        this.elements.stopDebateBtn.classList.remove('hidden');
    }

    /**
     * Add message to debate stage
     */
    addMessage(speaker, role, content, position = '', isHost = false) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'debate-message';

        if (isHost) {
            messageDiv.classList.add('host-message');
        } else if (position === 'Pro') {
            messageDiv.classList.add('pro-message');
        } else if (position === 'Con') {
            messageDiv.classList.add('con-message');
        }

        // Create avatar with color
        const avatarColor = this.getColorForSpeaker(speaker, position, isHost);
        const initials = speaker.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();

        messageDiv.innerHTML = `
            <div class="message-header">
                <div class="message-avatar" style="background: ${avatarColor};">
                    ${initials}
                </div>
                <div class="message-info">
                    <div class="message-speaker">${this.escapeHtml(speaker)}</div>
                    <div class="message-role">${this.escapeHtml(role)}</div>
                </div>
            </div>
            <div class="message-content">
                ${this.formatContent(content)}
            </div>
        `;

        this.elements.debateStage.appendChild(messageDiv);

        // Scroll to bottom
        this.scrollToBottom();

        return messageDiv;
    }

    /**
     * Add typing indicator
     */
    addTypingIndicator(speaker) {
        const typingDiv = document.createElement('div');
        typingDiv.className = 'debate-message typing-message';
        typingDiv.id = `typing-${speaker.replace(/\s/g, '_')}`;

        typingDiv.innerHTML = `
            <div class="message-header">
                <div class="message-speaker">${this.escapeHtml(speaker)}</div>
            </div>
            <div class="message-content">
                <div class="typing-indicator">
                    <span class="typing-dot"></span>
                    <span class="typing-dot"></span>
                    <span class="typing-dot"></span>
                </div>
            </div>
        `;

        this.elements.debateStage.appendChild(typingDiv);
        this.scrollToBottom();

        return typingDiv;
    }

    /**
     * Remove typing indicator
     */
    removeTypingIndicator(speaker) {
        const typingId = `typing-${speaker.replace(/\s/g, '_')}`;
        const typingDiv = document.getElementById(typingId);
        if (typingDiv) {
            typingDiv.remove();
        }
    }

    /**
     * Update debate phase
     */
    updatePhase(phase, description) {
        this.elements.debatePhase.textContent = description;

        // Update progress bar
        const steps = this.elements.debateProgress.querySelectorAll('.progress-step');
        steps.forEach(step => {
            const stepPhase = step.dataset.phase;
            step.classList.remove('active', 'completed');

            if (stepPhase === phase) {
                step.classList.add('active');
            } else if (this.isPhaseCompleted(stepPhase, phase)) {
                step.classList.add('completed');
            }
        });
    }

    /**
     * Check if a phase is completed relative to current phase
     */
    isPhaseCompleted(stepPhase, currentPhase) {
        const phases = ['setup', 'intro', 'opening', 'questions', 'rebuttals', 'closing', 'summary'];
        const stepIndex = phases.indexOf(stepPhase);
        const currentIndex = phases.indexOf(currentPhase);
        return stepIndex < currentIndex;
    }

    /**
     * Get color for speaker
     */
    getColorForSpeaker(speaker, position, isHost) {
        if (isHost) {
            return 'linear-gradient(135deg, #667eea, #764ba2)';
        }

        if (position === 'Pro') {
            return 'linear-gradient(135deg, #10b981, #059669)';
        }

        if (position === 'Con') {
            return 'linear-gradient(135deg, #ef4444, #dc2626)';
        }

        // Additional debaters get purple/orange gradients
        const colorIndex = (speaker.length % this.debaterColors.length);
        const color = this.debaterColors[colorIndex];
        return `linear-gradient(135deg, ${color}, ${color}dd)`;
    }

    /**
     * Format message content
     */
    formatContent(content) {
        // Basic markdown-like formatting
        let formatted = this.escapeHtml(content);

        // Bold
        formatted = formatted.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

        // Italic
        formatted = formatted.replace(/\*(.+?)\*/g, '<em>$1</em>');

        // Line breaks
        formatted = formatted.replace(/\n/g, '<br>');

        return formatted;
    }

    /**
     * Escape HTML
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Scroll to bottom of debate stage
     */
    scrollToBottom() {
        this.elements.debateStage.scrollTop = this.elements.debateStage.scrollHeight;
    }

    /**
     * Show export menu
     */
    showExportMenu(debateId) {
        const menu = document.createElement('div');
        menu.className = 'export-menu';
        menu.innerHTML = `
            <button data-format="md">Markdown</button>
            <button data-format="txt">Text</button>
            <button data-format="html">HTML</button>
            <button data-format="json">JSON</button>
        `;

        // Position near export button
        const rect = this.elements.exportDebateBtn.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${rect.bottom + 5}px`;
        menu.style.right = `${window.innerWidth - rect.right}px`;

        document.body.appendChild(menu);

        // Add click handlers
        menu.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', async () => {
                const format = btn.dataset.format;
                const storage = new DebateStorage();
                await storage.downloadDebate(debateId, format);
                menu.remove();
            });
        });

        // Close on outside click
        setTimeout(() => {
            const closeMenu = (e) => {
                if (!menu.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            };
            document.addEventListener('click', closeMenu);
        }, 100);
    }

    /**
     * Toggle theme
     */
    toggleTheme() {
        const html = document.documentElement;
        const currentTheme = html.getAttribute('data-theme');
        const newTheme = currentTheme === 'light' ? 'dark' : 'light';
        html.setAttribute('data-theme', newTheme);

        // Save preference
        chrome.storage.local.set({ debateTheme: newTheme });
    }

    /**
     * Load theme preference
     */
    async loadTheme() {
        try {
            const result = await chrome.storage.local.get('debateTheme');
            const theme = result.debateTheme || 'dark';
            document.documentElement.setAttribute('data-theme', theme);
        } catch (error) {
            console.error('Error loading theme:', error);
        }
    }

    /**
     * Reset UI to initial state
     */
    reset() {
        this.showWelcomeScreen();
        this.elements.debateProgress.classList.add('hidden');
        this.elements.participantsBar.classList.add('hidden');
        this.elements.pauseDebateBtn.classList.add('hidden');
        this.elements.resumeDebateBtn.classList.add('hidden');
        this.elements.stopDebateBtn.classList.add('hidden');
        this.elements.exportDebateBtn.classList.add('hidden');
        this.elements.debateTopicDisplay.textContent = 'Debate Arena';
        this.elements.debatePhase.textContent = 'Ready to begin';
    }
}

// Export for use in other modules  
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DebateUI;
}
