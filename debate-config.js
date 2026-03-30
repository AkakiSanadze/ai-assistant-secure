// Debate Configuration Manager
// Handles debate setup, model selection, and parameter management

class DebateConfig {
    constructor() {
        this.config = {
            topic: '',
            includePageContext: true,
            pageContext: '',
            pageUrl: '',
            host: null, // { modelId, name }
            debaters: [], // [{ modelId, name,position }]
            rebuttalRounds: 2,
            timestamp: null
        };
    }

    /**
     * Set debate topic
     */
    setTopic(topic) {
        this.config.topic = topic.trim();
    }

    /**
     * Set whether to include page context
     */
    setIncludePageContext(include) {
        this.config.includePageContext = include;
    }

    /**
     * Set page context from active tab
     */
    async extractPageContext() {
        try {
            // Get active tab
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

            if (!tab) {
                console.warn('No active tab found');
                return;
            }

            this.config.pageUrl = tab.url;

            // Extract page content using background script
            const response = await chrome.runtime.sendMessage({
                type: 'EXTRACT_PAGE_CONTEXT',
                tabId: tab.id
            });

            if (response && response.success) {
                this.config.pageContext = response.context || '';
                return response.context;
            } else {
                console.warn('Failed to extract page context');
                this.config.pageContext = '';
            }
        } catch (error) {
            console.error('Error extracting page context:', error);
            this.config.pageContext = '';
        }
    }

    /**
     * Set page title as topic
     */
    async setTopicFromPageTitle() {
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab && tab.title) {
                this.setTopic(tab.title);
                return tab.title;
            }
        } catch (error) {
            console.error('Error getting page title:', error);
        }
        return '';
    }

    /**
     * Set host model
     */
    setHost(modelId, modelName) {
        this.config.host = {
            modelId,
            name: modelName
        };
    }

    /**
     * Add debater
     */
    addDebater(modelId, modelName) {
        // Avoid duplicates
        if (this.config.debaters.some(d => d.modelId === modelId)) {
            return false;
        }

        // Assign position based on order
        const positions = ['Pro', 'Con', 'Alternative 1', 'Alternative 2'];
        const position = positions[this.config.debaters.length] || `Debater ${this.config.debaters.length + 1}`;

        this.config.debaters.push({
            modelId,
            name: modelName,
            position
        });

        return true;
    }

    /**
     * Remove debater
     */
    removeDebater(modelId) {
        this.config.debaters = this.config.debaters.filter(d => d.modelId !== modelId);

        // Reassign positions
        const positions = ['Pro', 'Con', 'Alternative 1', 'Alternative 2'];
        this.config.debaters.forEach((debater, index) => {
            debater.position = positions[index] || `Debater ${index + 1}`;
        });
    }

    /**
     * Set number of rebuttal rounds
     */
    setRebuttalRounds(rounds) {
        this.config.rebuttalRounds = Math.max(1, Math.min(3, parseInt(rounds)));
    }

    /**
     * Validate configuration
     */
    isValid() {
        const errors = [];

        if (!this.config.topic || this.config.topic.trim().length === 0) {
            errors.push('Topic is required');
        }

        if (!this.config.host) {
            errors.push('Host model must be selected');
        }

        if (this.config.debaters.length < 2) {
            errors.push('At least 2 debaters are required');
        }

        if (this.config.debaters.length > 4) {
            errors.push('Maximum 4 debaters allowed');
        }

        return {
            valid: errors.length === 0,
            errors
        };
    }

    /**
     * Get configuration for debate start
     */
    getConfig() {
        this.config.timestamp = new Date().toISOString();
        return { ...this.config };
    }

    /**
     * Load configuration from saved debate
     */
    loadConfig(savedConfig) {
        this.config = {
            ...this.config,
            ...savedConfig
        };
    }

    /**
     * Reset configuration
     */
    reset() {
        this.config = {
            topic: '',
            includePageContext: true,
            pageContext: '',
            pageUrl: '',
            host: null,
            debaters: [],
            rebuttalRounds: 2,
            timestamp: null
        };
    }

    /**
     * Get suggested topic based on page
     */
    getSuggestedTopic(pageTitle, pageUrl) {
        // Extract domain for context
        const domain = new URL(pageUrl).hostname;

        // Suggest a debate-friendly version of the title
        if (pageTitle) {
            // Remove common suffixes
            let topic = pageTitle
                .replace(/\s*[-–|]\s*.+$/, '') // Remove everything after dash/pipe
                .replace(/\s*\(.+\)/, '') // Remove parenthetical
                .trim();

            return topic;
        }

        return '';
    }

    /**
     * Get context preview (truncated for display)
     */
    getContextPreview(maxLength = 150) {
        if (!this.config.pageContext) {
            return '';
        }

        const preview = this.config.pageContext.substring(0, maxLength);
        return preview + (this.config.pageContext.length > maxLength ? '...' : '');
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DebateConfig;
}
