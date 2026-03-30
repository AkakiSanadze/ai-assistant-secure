// Debate Controller - Main orchestration for debate flow
// Manages debate lifecycle, coordinates with background.js for API calls

class DebateController {
    constructor() {
        this.ui = new DebateUI();
        this.config = new DebateConfig();
        this.storage = new DebateStorage();

        this.state = {
            phase: 'idle', // idle, setup, intro, opening, questions, rebuttals, closing, summary, completed
            currentQuestion: 0,
            currentRebuttalRound: 0,
            transcript: [],
            startTime: null,
            totalTokens: 0,
            totalCost: 0,
            isPaused: false
        };

        this.debateId = null;
    }

    /**
     * Initialize controller and UI
     */
    async init() {
        await this.ui.init();
        await this.ui.loadTheme();
        this.bindEventListeners();
        this.ui.showWelcomeScreen();

        // Check for pending topic from context menu
        const result = await chrome.storage.local.get('pendingDebateTopic');
        if (result.pendingDebateTopic) {
            this.ui.elements.topicInput.value = result.pendingDebateTopic;
            this.validateSetup();
            // Clear it
            chrome.storage.local.remove('pendingDebateTopic');
        }
    }

    /**
     * Bind event listeners
     */
    bindEventListeners() {
        // New debate
        this.ui.elements.newDebateBtn.addEventListener('click', () => this.resetDebate());

        // Setup form
        this.ui.elements.topicInput.addEventListener('input', () => this.validateSetup());
        this.ui.elements.usePageTitleBtn.addEventListener('click', () => this.usePageTitle());
        this.ui.elements.includePageContext.addEventListener('change', () => this.validateSetup());

        // Debater selection
        this.ui.elements.debaterList.addEventListener('change', (e) => {
            if (e.target.type === 'checkbox') {
                this.onDebaterToggle(e.target);
            }
        });

        // Host selection
        this.ui.elements.hostSelector.addEventListener('change', () => this.validateSetup());

        // Rebuttal rounds
        this.ui.elements.rebuttalRounds.addEventListener('change', () => this.validateSetup());

        // Start debate
        this.ui.elements.startDebateBtn.addEventListener('click', () => this.startDebate());

        // Controls
        this.ui.elements.pauseDebateBtn?.addEventListener('click', () => this.pauseDebate());
        this.ui.elements.resumeDebateBtn?.addEventListener('click', () => this.resumeDebate());
        this.ui.elements.stopDebateBtn?.addEventListener('click', () => this.stopDebate());
        this.ui.elements.exportDebateBtn?.addEventListener('click', () => this.exportDebate());
    }

    /**
     * Use page title as topic
     */
    async usePageTitle() {
        const title = await this.config.setTopicFromPageTitle();
        if (title) {
            this.ui.elements.topicInput.value = title;
            this.validateSetup();
        }
    }

    /**
     * Handle debater toggle
     */
    onDebaterToggle(checkbox) {
        const modelId = checkbox.value;
        const modelName = checkbox.dataset.modelName;

        if (checkbox.checked) {
            this.config.addDebater(modelId, modelName);
        } else {
            this.config.removeDebater(modelId);
        }

        this.updateDebaterCount();
        this.validateSetup();
    }

    /**
     * Update debater count display
     */
    updateDebaterCount() {
        const count = this.config.config.debaters.length;
        this.ui.elements.debaterCount.textContent = `${count} selected (2-4 required)`;
        this.ui.elements.debaterCount.style.color = (count >= 2 && count <= 4) ? '' : 'var(--error-color)';
    }

    /**
     * Validate setup and enable/disable start button
     */
    validateSetup() {
        this.config.setTopic(this.ui.elements.topicInput.value);
        this.config.setIncludePageContext(this.ui.elements.includePageContext.checked);
        this.config.setHost(
            this.ui.elements.hostSelector.value,
            this.ui.elements.hostSelector.selectedOptions[0]?.textContent
        );
        this.config.setRebuttalRounds(this.ui.elements.rebuttalRounds.value);

        const validation = this.config.isValid();
        this.ui.elements.startDebateBtn.disabled = !validation.valid;

        return validation.valid;
    }

    /**
     * Start debate
     */
    async startDebate() {
        if (!this.validateSetup()) {
            return;
        }

        // Extract page context if needed
        if (this.config.config.includePageContext) {
            await this.config.extractPageContext();
        }

        // Get final config
        const debateConfig = this.config.getConfig();

        // Initialize state
        this.state.phase = 'intro';
        this.state.currentQuestion = 0;
        this.state.currentRebuttalRound = 0;
        this.state.transcript = [];
        this.state.startTime = Date.now();
        this.state.totalTokens = 0;
        this.state.totalCost = 0;
        this.state.isPaused = false;

        // Update UI
        this.ui.showDebateStage(
            debateConfig.topic,
            debateConfig.host,
            debateConfig.debaters
        );

        // Hide setup, show debate
        this.ui.elements.debateSetup.classList.add('hidden');
        this.ui.elements.debateHistory.classList.add('hidden');

        // Start with host introduction
        await this.runIntroPhase(debateConfig);
    }

    /**
     * Run introduction phase
     */
    async runIntroPhase(debateConfig) {
        this.ui.updatePhase('intro', 'Host introducing the debate...');

        const prompt = DebatePrompts.getHostPrompt(
            debateConfig.topic,
            debateConfig.pageContext,
            debateConfig.debaters
        );

        this.ui.addTypingIndicator(debateConfig.host.name);

        try {
            const response = await this.sendMessage(
                debateConfig.host.modelId,
                prompt,
                []
            );

            this.ui.removeTypingIndicator(debateConfig.host.name);

            // Add to UI and transcript
            this.ui.addMessage(
                debateConfig.host.name,
                'Host / Moderator',
                response.content,
                '',
                true
            );

            this.addToTranscript(
                debateConfig.host.name,
                'Host',
                response.content,
                '',
                response.tokens,
                response.cost
            );

            // Extract questions from response
            const questions = this.extractQuestions(response.content);
            this.state.questions = questions;

            // Move to opening statements
            await this.runOpeningPhase(debateConfig);

        } catch (error) {
            console.error('Error in intro phase:', error);
            this.ui.addMessage('System', 'Error', `Failed to start debate: ${error.message}`);
        }
    }

    /**
     * Run opening statements phase
     */
    async runOpeningPhase(debateConfig) {
        this.ui.updatePhase('opening', 'Opening statements...');

        for (const debater of debateConfig.debaters) {
            if (this.state.isPaused) await this.waitForResume();

            const prompt = this.getDebaterPrompt(debater, debateConfig);
            const conversationHistory = this.buildConversationHistory();

            this.ui.addTypingIndicator(debater.name);

            try {
                const response = await this.sendMessage(
                    debater.modelId,
                    prompt,
                    conversationHistory
                );

                this.ui.removeTypingIndicator(debater.name);

                this.ui.addMessage(
                    debater.name,
                    `${debater.position} Debater`,
                    response.content,
                    debater.position,
                    false
                );

                this.addToTranscript(
                    debater.name,
                    `${debater.position} Debater`,
                    response.content,
                    debater.position,
                    response.tokens,
                    response.cost
                );

            } catch (error) {
                console.error(`Error in opening for ${debater.name}:`, error);
                this.ui.addMessage('System', 'Error', `${debater.name} failed to respond: ${error.message}`);
            }
        }

        // Move to questions phase
        await this.runQuestionsPhase(debateConfig);
    }

    /**
     * Run questions & answers phase
     */
    async runQuestionsPhase(debateConfig) {
        this.ui.updatePhase('questions', 'Question & Answer session...');

        const questions = this.state.questions || [];

        for (let i = 0; i < questions.length; i++) {
            if (this.state.isPaused) await this.waitForResume();

            this.state.currentQuestion = i;
            const question = questions[i];

            // Host poses question
            this.ui.addMessage(
                debateConfig.host.name,
                'Host / Question',
                question,
                '',
                true
            );

            // Each debater responds
            for (const debater of debateConfig.debaters) {
                if (this.state.isPaused) await this.waitForResume();

                const prompt = this.getDebaterPrompt(debater, debateConfig);
                const conversationHistory = this.buildConversationHistory();

                this.ui.addTypingIndicator(debater.name);

                try {
                    const response = await this.sendMessage(
                        debater.modelId,
                        prompt,
                        conversationHistory
                    );

                    this.ui.removeTypingIndicator(debater.name);

                    this.ui.addMessage(
                        debater.name,
                        `${debater.position} Response`,
                        response.content,
                        debater.position,
                        false
                    );

                    this.addToTranscript(
                        debater.name,
                        `${debater.position} Response`,
                        response.content,
                        debater.position,
                        response.tokens,
                        response.cost
                    );

                } catch (error) {
                    console.error(`Error in Q&A for ${debater.name}:`, error);
                }
            }
        }

        // Move to rebuttals
        await this.runRebuttalsPhase(debateConfig);
    }

    /**
     * Run rebuttals phase
     */
    async runRebuttalsPhase(debateConfig) {
        this.ui.updatePhase('rebuttals', 'Rebuttal rounds...');

        const rounds = debateConfig.rebuttalRounds;

        for (let round = 0; round < rounds; round++) {
            if (this.state.isPaused) await this.waitForResume();

            this.state.currentRebuttalRound = round + 1;

            // Host announces rebuttal round
            this.ui.addMessage(
                debateConfig.host.name,
                'Host',
                `--- Rebuttal Round ${round + 1} of ${rounds} ---`,
                '',
                true
            );

            // Each debater makes a rebuttal
            for (const debater of debateConfig.debaters) {
                if (this.state.isPaused) await this.waitForResume();

                const prompt = this.getDebaterPrompt(debater, debateConfig);
                const conversationHistory = this.buildConversationHistory();

                this.ui.addTypingIndicator(debater.name);

                try {
                    const response = await this.sendMessage(
                        debater.modelId,
                        prompt,
                        conversationHistory
                    );

                    this.ui.removeTypingIndicator(debater.name);

                    this.ui.addMessage(
                        debater.name,
                        `${debater.position} Rebuttal`,
                        response.content,
                        debater.position,
                        false
                    );

                    this.addToTranscript(
                        debater.name,
                        `${debater.position} Rebuttal`,
                        response.content,
                        debater.position,
                        response.tokens,
                        response.cost
                    );

                } catch (error) {
                    console.error(`Error in rebuttal for ${debater.name}:`, error);
                }
            }
        }

        // Move to closing
        await this.runClosingPhase(debateConfig);
    }

    /**
     * Run closing statements phase
     */
    async runClosingPhase(debateConfig) {
        this.ui.updatePhase('closing', 'Closing statements...');

        for (const debater of debateConfig.debaters) {
            if (this.state.isPaused) await this.waitForResume();

            const prompt = this.getDebaterPrompt(debater, debateConfig);
            const conversationHistory = this.buildConversationHistory();

            this.ui.addTypingIndicator(debater.name);

            try {
                const response = await this.sendMessage(
                    debater.modelId,
                    prompt,
                    conversationHistory
                );

                this.ui.removeTypingIndicator(debater.name);

                this.ui.addMessage(
                    debater.name,
                    `${debater.position} Closing`,
                    response.content,
                    debater.position,
                    false
                );

                this.addToTranscript(
                    debater.name,
                    `${debater.position} Closing`,
                    response.content,
                    debater.position,
                    response.tokens,
                    response.cost
                );

            } catch (error) {
                console.error(`Error in closing for ${debater.name}:`, error);
            }
        }

        // Move to summary
        await this.runSummaryPhase(debateConfig);
    }

    /**
     * Run summary phase (host concludes)
     */
    async runSummaryPhase(debateConfig) {
        this.ui.updatePhase('summary', 'Host providing summary...');

        const summaryPrompt = `Based on the entire debate about "${debateConfig.topic}", provide a balanced summary that:
1. Highlights the strongest arguments from each debater
2. Identifies key areas of agreement and disagreement
3. Acknowledges the complexity of the issue
4. Does NOT declare a winner, but illuminates the different perspectives

Keep it concise (2-3 paragraphs).`;

        const conversationHistory = this.buildConversationHistory();

        this.ui.addTypingIndicator(debateConfig.host.name);

        try {
            const response = await this.sendMessage(
                debateConfig.host.modelId,
                summaryPrompt,
                conversationHistory
            );

            this.ui.removeTypingIndicator(debateConfig.host.name);

            this.ui.addMessage(
                debateConfig.host.name,
                'Host / Summary',
                response.content,
                '',
                true
            );

            this.addToTranscript(
                debateConfig.host.name,
                'Host Summary',
                response.content,
                '',
                response.tokens,
                response.cost
            );

            this.state.summary = response.content;

        } catch (error) {
            console.error('Error in summary:', error);
        }

        // Complete debate
        await this.completeDebate(debateConfig);
    }

    /**
     * Complete debate and save
     */
    async completeDebate(debateConfig) {
        this.state.phase = 'completed';
        this.ui.updatePhase('summary', 'Debate completed!');

        const duration = Date.now() - this.state.startTime;

        const debateRecord = {
            ...debateConfig,
            transcript: this.state.transcript,
            summary: this.state.summary,
            duration,
            totalTokens: this.state.totalTokens,
            totalCost: this.state.totalCost,
            phase: 'completed'
        };

        // Save to storage
        this.debateId = await this.storage.saveDebate(debateRecord);

        // Log activity
        await this.logActivity(debateRecord);

        // Show export button
        this.ui.elements.exportDebateBtn.classList.remove('hidden');
        this.ui.elements.pauseDebateBtn.classList.add('hidden');
        this.ui.elements.stopDebateBtn.classList.add('hidden');
    }

    /**
     * Send message to AI model via background script
     */
    async sendMessage(modelId, systemPrompt, conversationHistory) {
        const response = await chrome.runtime.sendMessage({
            type: 'DEBATE_MESSAGE',
            payload: {
                modelId,
                systemPrompt,
                conversationHistory
            }
        });

        if (!response.success) {
            throw new Error(response.error || 'Failed to get response');
        }

        return response.data;
    }

    /**
     * Get appropriate prompt for debater based on phase
     */
    getDebaterPrompt(debater, debateConfig) {
        if (debater.position === 'Pro') {
            return DebatePrompts.getProDebaterPrompt(
                debateConfig.topic,
                debateConfig.pageContext,
                debater.name
            );
        } else if (debater.position === 'Con') {
            return DebatePrompts.getConDebaterPrompt(
                debateConfig.topic,
                debateConfig.pageContext,
                debater.name
            );
        } else {
            return DebatePrompts.getAdditionalDebaterPrompt(
                debateConfig.topic,
                debateConfig.pageContext,
                debater.name,
                debateConfig.debaters.indexOf(debater)
            );
        }
    }

    /**
     * Build conversation history for context
     */
    buildConversationHistory() {
        return this.state.transcript.map(entry => ({
            role: entry.role.includes('Host') ? 'assistant' : 'user',
            content: `${entry.speaker}: ${entry.content}`
        }));
    }

    /**
     * Add to transcript
     */
    addToTranscript(speaker, role, content, position, tokens, cost) {
        this.state.transcript.push({
            speaker,
            role,
            content,
            position,
            timestamp: new Date().toISOString()
        });

        this.state.totalTokens += tokens || 0;
        this.state.totalCost += cost || 0;
    }

    /**
     * Extract questions from host's intro
     */
    extractQuestions(content) {
        const lines = content.split('\n');
        const questions = [];

        for (const line of lines) {
            // Look for numbered questions (1., 2., etc.) or questions ending with ?
            if (/^\d+\./.test(line.trim()) || line.trim().endsWith('?')) {
                const question = line.replace(/^\d+\.\s*/, '').trim();
                if (question.length > 10) {
                    questions.push(question);
                }
            }
        }

        return questions.slice(0, 5); // Max 5 questions
    }

    /**
     * Pause debate
     */
    pauseDebate() {
        this.state.isPaused = true;
        this.ui.elements.pauseDebateBtn.classList.add('hidden');
        this.ui.elements.resumeDebateBtn.classList.remove('hidden');
    }

    /**
     * Resume debate
     */
    resumeDebate() {
        this.state.isPaused = false;
        this.ui.elements.pauseDebateBtn.classList.remove('hidden');
        this.ui.elements.resumeDebateBtn.classList.add('hidden');
    }

    /**
     * Wait for resume (when paused)
     */
    async waitForResume() {
        while (this.state.isPaused) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }

    /**
     * Stop debate
     */
    async stopDebate() {
        if (confirm('Are you sure you want to stop this debate?')) {
            this.state.phase = 'stopped';
            this.resetDebate();
        }
    }

    /**
     * Export current debate
     */
    exportDebate() {
        if (this.debateId) {
            this.ui.showExportMenu(this.debateId);
        }
    }

    /**
     * Reset to new debate
     */
    resetDebate() {
        this.config.reset();
        this.state = {
            phase: 'idle',
            currentQuestion: 0,
            currentRebuttalRound: 0,
            transcript: [],
            startTime: null,
            totalTokens: 0,
            totalCost: 0,
            isPaused: false
        };

        this.ui.reset();
        this.ui.elements.debateSetup.classList.remove('hidden');
        this.ui.elements.topicInput.value = '';
        this.ui.elements.hostSelector.value = '';
        this.ui.elements.debaterList.querySelectorAll('input[type="checkbox"]').forEach(cb => cb.checked = false);
        this.updateDebaterCount();
        this.validateSetup();
    }

    /**
     * Log activity to activity manager
     */
    async logActivity(debateRecord) {
        await chrome.runtime.sendMessage({
            type: 'LOG_DEBATE_ACTIVITY',
            payload: {
                topic: debateRecord.topic,
                host: debateRecord.host.name,
                debaters: debateRecord.debaters.map(d => d.name).join(', '),
                duration: debateRecord.duration,
                tokens: debateRecord.totalTokens,
                cost: debateRecord.totalCost,
                pageUrl: debateRecord.pageUrl
            }
        });
    }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    const controller = new DebateController();
    controller.init();
});
