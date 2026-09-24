/**
 * Browser Tab Service (ES Module)
 * Provides high-fidelity content extraction, tab management, and DOM cleaning for AI context.
 */

/**
 * Retrieves current active tab in the current window.
 * @returns {Promise<chrome.tabs.Tab|null>}
 */
export async function getActiveTab() {
    try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        return (tabs && tabs.length > 0) ? tabs[0] : null;
    } catch (err) {
        console.error('[TAB_SERVICE] Error querying active tab:', err);
        return null;
    }
}

/**
 * Returns all open tabs in current window for multi-tab analysis.
 * @returns {Promise<Array<{id: number, title: string, url: string, active: boolean}>>}
 */
export async function getAllTabs() {
    try {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        return (tabs || []).map(t => ({
            id: t.id,
            title: t.title || 'Untitled',
            url: t.url || '',
            active: !!t.active
        }));
    } catch (err) {
        console.error('[TAB_SERVICE] Error querying all tabs:', err);
        return [];
    }
}

/**
 * Clean & extract high-quality text and metadata from a tab using chrome.scripting.
 * Filters out noise (ads, scripts, styles, navigation, footer).
 * @param {number} [tabId] - Optional tab ID. If omitted, uses the active tab.
 * @returns {Promise<{success: boolean, title?: string, url?: string, selectedText?: string, content?: string, error?: string}>}
 */
export async function extractTabContent(tabId = null) {
    try {
        let targetTabId = tabId;
        if (!targetTabId) {
            const activeTab = await getActiveTab();
            if (!activeTab || !activeTab.id) {
                return { success: false, error: 'No active tab found in current window.' };
            }
            targetTabId = activeTab.id;
        }

        const tab = await chrome.tabs.get(targetTabId);
        if (!tab || !tab.url) {
            return { success: false, error: 'Tab has no valid URL.' };
        }

        // Check restricted protocols
        if (/^(chrome|edge|about|chrome-extension|brave|opera):/i.test(tab.url)) {
            return { 
                success: false, 
                error: `Cannot read browser-restricted page (${tab.url}). Please navigate to a standard web page.` 
            };
        }

        // Execute extraction script directly in page context
        const results = await chrome.scripting.executeScript({
            target: { tabId: targetTabId },
            func: () => {
                // Check if user has active text selection
                const selection = window.getSelection()?.toString().trim() || '';

                // Extract meta description
                const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') ||
                                 document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '';

                // Clone body to clean without affecting the visible page
                const clone = document.body.cloneNode(true);

                // Remove unwanted noisy elements
                const selectorsToRemove = [
                    'script', 'style', 'noscript', 'iframe', 'svg', 'canvas',
                    'header', 'footer', 'nav', 'aside',
                    '[role="banner"]', '[role="navigation"]', '[role="contentinfo"]',
                    '.ad', '.ads', '.advertisement', '.popup', '.cookie-banner', '.modal'
                ];

                selectorsToRemove.forEach(selector => {
                    clone.querySelectorAll(selector).forEach(el => el.remove());
                });

                // Heuristic: Prefer main article container if available
                const mainElement = clone.querySelector('main, article, #content, .content, #main, .post-content, .article-content');
                const sourceContainer = mainElement || clone;

                // Extract text with normalized spacing
                let rawText = sourceContainer.innerText || sourceContainer.textContent || '';
                
                // Clean up excessive whitespace and blank lines
                const cleanedText = rawText
                    .split('\n')
                    .map(line => line.trim())
                    .filter(line => line.length > 0)
                    .join('\n');

                return {
                    title: document.title || '',
                    url: window.location.href,
                    selectedText: selection,
                    description: metaDesc,
                    content: cleanedText
                };
            }
        });

        if (!results || !results[0] || !results[0].result) {
            return { success: false, error: 'Failed to extract content from tab.' };
        }

        const data = results[0].result;
        
        // Context safety limit: 30,000 characters (~7,000 tokens)
        const MAX_CHARS = 30000;
        let truncatedContent = data.content;
        let isTruncated = false;
        if (truncatedContent.length > MAX_CHARS) {
            truncatedContent = truncatedContent.substring(0, MAX_CHARS) + '\n\n... [Content truncated for model context limit]';
            isTruncated = true;
        }

        return {
            success: true,
            title: data.title,
            url: data.url,
            selectedText: data.selectedText,
            description: data.description,
            content: truncatedContent,
            isTruncated
        };

    } catch (err) {
        console.error('[TAB_SERVICE] Content extraction failed:', err);
        return { success: false, error: err.message || 'Error extracting tab content' };
    }
}
