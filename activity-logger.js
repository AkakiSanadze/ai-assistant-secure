/**
 * activity-logger.js
 * 
 * This module is responsible for logging API call activity to chrome.storage.
 */

/**
 * Logs a single API call activity.
 * 
 * @param {object} logData - The data to log for the API call.
 * @param {string} logData.timestamp - The ISO 8601 timestamp of the call.
 * @param {string} logData.model - The name of the model used.
 * @param {number} logData.promptTokens - The number of tokens in the prompt.
 * @param {number} logData.completionTokens - The number of tokens in the completion.
 * @param {number} logData.cost - The calculated cost of the call.
 * @param {number} logData.speed - The speed of the call in tokens per second.
 * @param {string} logData.finishReason - The reason the API call finished.
 * @param {boolean} [logData.webSearchUsed] - Whether Web Search was used.
 * @param {boolean} [logData.webScrapingUsed] - Whether Web Scraping was used.
 * @param {number} [logData.webSearchCost] - Cost of Web Search if used.
 * @param {number} [logData.webScrapingCost] - Cost of Web Scraping if used.
 */
async function logApiCall(logData) {
    try {
        const result = await chrome.storage.local.get('activityLog');
        const log = result.activityLog || [];

        log.unshift(logData); // Add to the beginning of the array

        const MAX_LOG_ENTRIES = 1000;
        if (log.length > MAX_LOG_ENTRIES) {
            log.length = MAX_LOG_ENTRIES; // Trim the array
        }

        await chrome.storage.local.set({ activityLog: log });

    } catch (error) {
        console.error('Error logging API call activity:', error);
    }
}

/**
 * Logs a debate session activity.
 * 
 * @param {object} logData - The data to log for the debate.
 */
async function logDebateActivity(logData) {
    try {
        const result = await chrome.storage.local.get('activityLog');
        const log = result.activityLog || [];

        // Format for activity log
        const entry = {
            timestamp: logData.timestamp || new Date().toISOString(),
            model: `Debate: ${logData.host} (Host)`,
            promptTokens: 0, // Aggregate or N/A
            completionTokens: logData.tokens || 0,
            cost: logData.cost || 0,
            speed: 0,
            finishReason: 'debate_completed',
            isDebate: true,
            debateTopic: logData.topic,
            debateDebaters: logData.debaters,
            debatePageUrl: logData.pageUrl
        };

        log.unshift(entry);

        const MAX_LOG_ENTRIES = 1000;
        if (log.length > MAX_LOG_ENTRIES) {
            log.length = MAX_LOG_ENTRIES;
        }

        await chrome.storage.local.set({ activityLog: log });

    } catch (error) {
        console.error('Error logging debate activity:', error);
    }
}

// Expose functions globally for importScripts
self.logApiCall = logApiCall;
self.ActivityLogger = {
    logActivity: async (data) => {
        if (data.type === 'DEBATE') {
            return logDebateActivity(data);
        } else {
            return logApiCall(data);
        }
    }
};
