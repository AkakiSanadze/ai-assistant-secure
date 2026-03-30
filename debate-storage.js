// Debate Storage Manager
// Handles saving, loading, and managing debate history

class DebateStorage {
    constructor() {
        this.storageKey = 'debate_history';
    }

    /**
     * Save completed debate to storage
     * @param {Object} debate - Debate object with all data
     * @returns {Promise<string>} Debate ID
     */
    async saveDebate(debate) {
        try {
            const debateId = this.generateDebateId();
            const debateRecord = {
                id: debateId,
                topic: debate.topic,
                timestamp: debate.timestamp || new Date().toISOString(),
                pageUrl: debate.pageUrl || '',
                host: debate.host,
                debaters: debate.debaters,
                rebuttalRounds: debate.rebuttalRounds,
                transcript: debate.transcript || [],
                summary: debate.summary || '',
                duration: debate.duration || 0,
                totalTokens: debate.totalTokens || 0,
                totalCost: debate.totalCost || 0,
                phase: debate.phase || 'completed'
            };

            // Get existing debates
            const history = await this.getAllDebates();

            // Add new debate
            history.unshift(debateRecord); // Add to beginning

            // Limit to 50 most recent debates to avoid storage bloat
            const limitedHistory = history.slice(0, 50);

            // Save to chrome.storage.local
            await chrome.storage.local.set({ [this.storageKey]: limitedHistory });

            return debateId;
        } catch (error) {
            console.error('Error saving debate:', error);
            throw error;
        }
    }

    /**
     * Get all debates from storage
     * @returns {Promise<Array>} Array of debate records
     */
    async getAllDebates() {
        try {
            const result = await chrome.storage.local.get(this.storageKey);
            return result[this.storageKey] || [];
        } catch (error) {
            console.error('Error loading debates:', error);
            return [];
        }
    }

    /**
     * Get single debate by ID
     * @param {string} debateId - Debate ID
     * @returns {Promise<Object|null>} Debate record or null
     */
    async getDebate(debateId) {
        try {
            const history = await this.getAllDebates();
            return history.find(d => d.id === debateId) || null;
        } catch (error) {
            console.error('Error loading debate:', error);
            return null;
        }
    }

    /**
     * Delete debate by ID
     * @param {string} debateId - Debate ID
     * @returns {Promise<boolean>} Success status
     */
    async deleteDebate(debateId) {
        try {
            const history = await this.getAllDebates();
            const filtered = history.filter(d => d.id !== debateId);

            await chrome.storage.local.set({ [this.storageKey]: filtered });
            return true;
        } catch (error) {
            console.error('Error deleting debate:', error);
            return false;
        }
    }

    /**
     * Delete all debates
     * @returns {Promise<boolean>} Success status
     */
    async deleteAllDebates() {
        try {
            await chrome.storage.local.set({ [this.storageKey]: [] });
            return true;
        } catch (error) {
            console.error('Error deleting all debates:', error);
            return false;
        }
    }

    /**
     * Search debates by topic
     * @param {string} query - Search query
     * @returns {Promise<Array>} Matching debates
     */
    async searchDebates(query) {
        try {
            const history = await this.getAllDebates();
            const lowerQuery = query.toLowerCase();

            return history.filter(debate =>
                debate.topic.toLowerCase().includes(lowerQuery) ||
                (debate.pageUrl && debate.pageUrl.toLowerCase().includes(lowerQuery))
            );
        } catch (error) {
            console.error('Error searching debates:', error);
            return [];
        }
    }

    /**
     * Export debate as JSON
     * @param {string} debateId - Debate ID
     * @returns {Promise<string>} JSON string
     */
    async exportDebateAsJSON(debateId) {
        const debate = await this.getDebate(debateId);
        if (!debate) {
            throw new Error('Debate not found');
        }

        return JSON.stringify(debate, null, 2);
    }

    /**
     * Export debate as Markdown
     * @param {string} debateId - Debate ID
     * @returns {Promise<string>} Markdown string
     */
    async exportDebateAsMarkdown(debateId) {
        const debate = await this.getDebate(debateId);
        if (!debate) {
            throw new Error('Debate not found');
        }

        let md = `# Debate: ${debate.topic}\n\n`;
        md += `**Date:** ${new Date(debate.timestamp).toLocaleString()}\n`;
        if (debate.pageUrl) {
            md += `**Source:** ${debate.pageUrl}\n`;
        }
        md += `**Host:** ${debate.host.name}\n`;
        md += `**Debaters:** ${debate.debaters.map(d => `${d.name} (${d.position})`).join(', ')}\n\n`;
        md += `---\n\n`;

        // Add transcript
        if (debate.transcript && debate.transcript.length > 0) {
            debate.transcript.forEach(message => {
                md += `## ${message.speaker} (${message.role})\n\n`;
                md += `${message.content}\n\n`;
            });
        }

        // Add summary
        if (debate.summary) {
            md += `---\n\n## Summary\n\n${debate.summary}\n\n`;
        }

        // Add metadata
        md += `---\n\n`;
        md += `**Duration:** ${Math.round(debate.duration / 1000)}s | `;
        md += `**Tokens:** ${debate.totalTokens} | `;
        md += `**Cost:** $${debate.totalCost.toFixed(4)}\n`;

        return md;
    }

    /**
     * Export debate as plain text
     * @param {string} debateId - Debate ID
     * @returns {Promise<string>} Text string
     */
    async exportDebateAsText(debateId) {
        const debate = await this.getDebate(debateId);
        if (!debate) {
            throw new Error('Debate not found');
        }

        let text = `DEBATE: ${debate.topic}\n`;
        text += `Date: ${new Date(debate.timestamp).toLocaleString()}\n`;
        if (debate.pageUrl) {
            text += `Source: ${debate.pageUrl}\n`;
        }
        text += `Host: ${debate.host.name}\n`;
        text += `Debaters: ${debate.debaters.map(d => `${d.name} (${d.position})`).join(', ')}\n`;
        text += `\n${'='.repeat(80)}\n\n`;

        // Add transcript
        if (debate.transcript && debate.transcript.length > 0) {
            debate.transcript.forEach(message => {
                text += `${message.speaker.toUpperCase()} (${message.role}):\n`;
                text += `${message.content}\n\n`;
                text += `${'-'.repeat(80)}\n\n`;
            });
        }

        // Add summary
        if (debate.summary) {
            text += `\nSUMMARY:\n${debate.summary}\n\n`;
        }

        // Add metadata
        text += `${'='.repeat(80)}\n`;
        text += `Duration: ${Math.round(debate.duration / 1000)}s | `;
        text += `Tokens: ${debate.totalTokens} | `;
        text += `Cost: $${debate.totalCost.toFixed(4)}\n`;

        return text;
    }

    /**
     * Export debate as HTML
     * @param {string} debateId - Debate ID
     * @returns {Promise<string>} HTML string
     */
    async exportDebateAsHTML(debateId) {
        const debate = await this.getDebate(debateId);
        if (!debate) {
            throw new Error('Debate not found');
        }

        let html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Debate: ${this.escapeHtml(debate.topic)}</title>
    <style>
        body { font-family: system-ui, -apple-system, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; }
        .header { border-bottom: 3px solid #667eea; padding-bottom: 20px; margin-bottom: 30px; }
        h1 { color: #667eea; margin: 0; }
        .meta { color: #666; font-size: 0.9rem; margin-top: 10px; }
        .message { margin-bottom: 30px; padding: 20px; background: #f9fafb; border-left: 4px solid #667eea; border-radius: 8px; }
        .message.pro { border-left-color: #10b981; }
        .message.con { border-left-color: #ef4444; }
        .speaker { font-weight: 700; font-size: 1.1rem; margin-bottom: 5px; }
        .role { color: #666; font-size: 0.85rem; text-transform: uppercase; }
        .content { margin-top: 15px; }
        .summary { background: #fffbeb; border-left-color: #f59e0b; }
        .footer { border-top: 2px solid #e5e7eb; padding-top: 20px; margin-top: 40px; color: #666; font-size: 0.9rem; }
    </style>
</head>
<body>
    <div class="header">
        <h1>${this.escapeHtml(debate.topic)}</h1>
        <div class="meta">
            <div><strong>Date:</strong> ${new Date(debate.timestamp).toLocaleString()}</div>
            ${debate.pageUrl ? `<div><strong>Source:</strong> <a href="${debate.pageUrl}">${debate.pageUrl}</a></div>` : ''}
            <div><strong>Host:</strong> ${this.escapeHtml(debate.host.name)}</div>
            <div><strong>Debaters:</strong> ${debate.debaters.map(d => this.escapeHtml(`${d.name} (${d.position})`)).join(', ')}</div>
        </div>
    </div>
    <div class="transcript">`;

        // Add transcript
        if (debate.transcript && debate.transcript.length > 0) {
            debate.transcript.forEach(message => {
                const className = message.position === 'Pro' ? 'pro' : message.position === 'Con' ? 'con' : '';
                html += `
        <div class="message ${className}">
            <div class="speaker">${this.escapeHtml(message.speaker)}</div>
            <div class="role">${this.escapeHtml(message.role)}</div>
            <div class="content">${this.escapeHtml(message.content)}</div>
        </div>`;
            });
        }

        html += `
    </div>`;

        // Add summary
        if (debate.summary) {
            html += `
    <div class="message summary">
        <div class="speaker">Summary</div>
        <div class="content">${this.escapeHtml(debate.summary)}</div>
    </div>`;
        }

        html += `
    <div class="footer">
        <strong>Duration:</strong> ${Math.round(debate.duration / 1000)}s | 
        <strong>Tokens:</strong> ${debate.totalTokens} | 
        <strong>Cost:</strong> $${debate.totalCost.toFixed(4)}
    </div>
</body>
</html>`;

        return html;
    }

    /**
     * Download debate export
     * @param {string} debateId - Debate ID
     * @param {string} format - Export format ('json', 'md', 'txt', 'html')
     */
    async downloadDebate(debateId, format = 'md') {
        let content, filename, mimeType;

        const debate = await this.getDebate(debateId);
        if (!debate) {
            throw new Error('Debate not found');
        }

        const safeTopicName = debate.topic.replace(/[^a-z0-9]/gi, '_').substring(0, 50);

        switch (format) {
            case 'json':
                content = await this.exportDebateAsJSON(debateId);
                filename = `debate_${safeTopicName}.json`;
                mimeType = 'application/json';
                break;
            case 'md':
                content = await this.exportDebateAsMarkdown(debateId);
                filename = `debate_${safeTopicName}.md`;
                mimeType = 'text/markdown';
                break;
            case 'txt':
                content = await this.exportDebateAsText(debateId);
                filename = `debate_${safeTopicName}.txt`;
                mimeType = 'text/plain';
                break;
            case 'html':
                content = await this.exportDebateAsHTML(debateId);
                filename = `debate_${safeTopicName}.html`;
                mimeType = 'text/html';
                break;
            default:
                throw new Error('Invalid export format');
        }

        // Create download
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    /**
     * Generate unique debate ID
     * @returns {string} Unique ID
     */
    generateDebateId() {
        const randomBytes = new Uint8Array(8);
        crypto.getRandomValues(randomBytes);
        const randomId = Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
        return `debate_${Date.now()}_${randomId}`;
    }

    /**
     * Escape HTML for safe display
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DebateStorage;
}
