// Background Service Worker (ES Module)
import './config.js';
import './crypto-utils.js';
import './activity-logger.js';
import './lib/pdf.min.js';
import './rate-limiter.js';
import './input-validator.js';

import { getCryptoUtils, initializeCrypto, lockCryptoSession } from './src/core/crypto.js';
import { extractTabContent, getAllTabs, getActiveTab } from './src/services/tab-service.js';
import { searchWeb } from './src/services/web-search.js';
import { registerStream, getStream, cancelStream } from './src/services/stream-service.js';
import { callLlmApi } from './src/services/llm-provider.js';
import { AGENT_SYSTEM_PROMPT, parseToolAction, executeTool, BROWSER_TOOLS, runAgentTask } from './src/agent/agent-engine.js';

// Initialize rate limiter manager
let rateLimiterManager;

// Load security settings from storage
async function loadSecuritySettings() {
    const settings = await chrome.storage.local.get([
        'ratelimitEnabled',
        'ratelimitApiCalls',
        'ratelimitGlobal',
        'ratelimitWebsearch',
        'ratelimitTts'
    ]);

    // Rate limiting settings
    const ratelimitEnabled = settings.ratelimitEnabled !== false; // Default: enabled

    if (ratelimitEnabled) {
        rateLimiterManager = new RateLimiterManager();

        // Apply custom limits if set
        const apiCalls = settings.ratelimitApiCalls || 20;
        const global = settings.ratelimitGlobal || 100;
        const websearch = settings.ratelimitWebsearch || 5;
        const tts = settings.ratelimitTts || 10;

        rateLimiterManager.setLimiter('api_calls', apiCalls, 60000); // per minute
        rateLimiterManager.setLimiter('api_global', global, 3600000); // per hour
        rateLimiterManager.setLimiter('web_search', websearch, 60000);
        rateLimiterManager.setLimiter('tts', tts, 60000);

        console.log(`⚡ Rate limiting enabled: API ${apiCalls}/min, Global ${global}/hr, Search ${websearch}/min, TTS ${tts}/min`);
    } else {
        console.log('⚡ Rate limiting disabled');
        rateLimiterManager = null;
    }
}

// Initialize on startup
loadSecuritySettings();

// Preload crypto utils from derived session material
getCryptoUtils().catch(() => {});

// Initialize input validator
const inputValidator = new InputValidator();



// Storage for active streams (streamId -> stream state)
const activeStreams = {};
// Track when each stream was created for stale-stream cleanup
const streamTimestamps = {};

// Orphaned stream cleanup — runs every 60 s, removes streams older than 5 minutes.
const STREAM_TIMEOUT_MS = 5 * 60 * 1000;
setInterval(() => {
    const now = Date.now();
    for (const [streamId, ts] of Object.entries(streamTimestamps)) {
        // Handle both primitive timestamps and object {created, lastAccessed} formats
        const timestamp = typeof ts === 'object' ? (ts.lastAccessed || ts.created) : ts;
        if (now - timestamp > STREAM_TIMEOUT_MS) {
            console.warn(`[STREAM_CLEANUP] Removing orphaned stream: ${streamId}`);
            try { activeStreams[streamId]?.reader?.cancel(); } catch (_) {}
            delete activeStreams[streamId];
            delete streamTimestamps[streamId];
        }
    }
}, 60000);



// Helper to create offscreen document
async function createOffscreenDocument(path) {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
        url: path,
        reasons: [chrome.offscreen.Reason.DOM_PARSER],
        justification: 'Parse PDF files'
    });
}

// Helper to close offscreen document
async function closeOffscreenDocument() {
    if (!(await chrome.offscreen.hasDocument())) return;
    await chrome.offscreen.closeDocument();
}

// Function to extract text from PDF using offscreen document
async function extractPdfText(url, tabId) {
    try {
        // 1. Fetch PDF data as ArrayBuffer (works for both remote and local file:// if permissions allowed)
        // For local files, we might still need the injection trick if fetch fails in background?
        // Actually, with <all_urls>, fetch in background should work for file:// if user allowed access.
        // Let's try direct fetch first.

        let arrayBuffer;
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);
            arrayBuffer = await response.arrayBuffer();
        } catch (fetchError) {
            console.log("Direct fetch failed, trying injection fallback for local file...", fetchError);
            // Fallback: Inject script to fetch data (useful for file:// if direct fetch behaves oddly)
            if (url.startsWith('file://')) {
                const injectionResults = await chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    func: async () => {
                        try {
                            const response = await fetch(window.location.href);
                            const blob = await response.blob();
                            return new Promise((resolve, reject) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve(reader.result);
                                reader.onerror = reject;
                                reader.readAsDataURL(blob);
                            });
                        } catch (e) {
                            return { error: e.message };
                        }
                    }
                });

                if (injectionResults && injectionResults[0] && injectionResults[0].result && !injectionResults[0].result.error) {
                    const base64Data = injectionResults[0].result.split(',')[1];
                    const binaryString = atob(base64Data);
                    const len = binaryString.length;
                    const bytes = new Uint8Array(len);
                    for (let i = 0; i < len; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    arrayBuffer = bytes.buffer;
                } else {
                    throw fetchError; // Re-throw original if fallback fails
                }
            } else {
                throw fetchError;
            }
        }

        // 2. Create offscreen document
        await createOffscreenDocument('offscreen.html');

        // 3. Send data to offscreen document for parsing
        // We need to transfer the arrayBuffer to avoid copying if possible, but message passing copies anyway.
        // Convert ArrayBuffer to regular array for JSON serialization if needed, but chrome.runtime.sendMessage handles ArrayBuffers.
        // Actually, let's send it as is.

        // We need to convert ArrayBuffer to a format that can be sent via sendMessage if it's not supported directly?
        // Chrome messaging supports structured clone, so ArrayBuffer is fine.

        // However, we need to target the offscreen document. runtime.sendMessage goes to all extension parts.
        // The offscreen script listens to runtime.onMessage.

        const response = await chrome.runtime.sendMessage({
            type: 'EXTRACT_PDF_TEXT',
            data: Array.from(new Uint8Array(arrayBuffer)) // Serialize to array to be safe across contexts
        });

        // 4. Close offscreen document (optional, but good practice to save resources)
        await closeOffscreenDocument();

        if (response && response.success) {
            return response.text;
        } else {
            throw new Error(response?.error || 'Unknown error from offscreen document');
        }

    } catch (error) {
        console.error('Error extracting PDF text:', error);
        // Ensure offscreen doc is closed on error
        closeOffscreenDocument().catch(() => { });

        if (error.message && (error.message.includes('file origin does not match') || error.message.includes('Failed to retrieve PDF data'))) {
            throw new Error('Could not load PDF. For local files, please ensure "Allow access to file URLs" is enabled for this extension.');
        }
        throw error;
    }
}

// Function to set default side panel options for a tab
async function configureSidePanelForTab(tabId) {
    try {
        await chrome.sidePanel.setOptions({
            tabId: tabId,
            path: chrome.runtime.getURL("sidepanel.html"),
            enabled: true
        });
    } catch (error) {
        if (error.message.includes("No current window")) {
            console.warn(`Could not set side panel for tab ${tabId} in a window without focus.`);
        } else {
            console.error(`Failed to set side panel for tab ${tabId}:`, error);
        }
    }
}

// Creates a context menu item and sets up initial side panel configurations
chrome.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === 'update') {
        // Remove the old, insecurely stored master password
        chrome.storage.local.remove('masterPassword', () => {
            if (chrome.runtime.lastError) {
                console.error('Error removing masterPassword:', chrome.runtime.lastError);
            } else {
                console.log('Old masterPassword removed from storage.');
            }
        });
    }

    console.log("Extension installed or updated.");
    try {
        const stored = await chrome.storage.local.get('ttsModels');
        if (!stored.ttsModels || stored.ttsModels.length === 0) {
            await chrome.storage.local.set({ ttsModels: getDefaultSmartReaderModels() });
            console.log("Default Smart Reader Pro TTS models initialized.");
        } else if (!stored.ttsModels.some(m => m.id === 'srp_auto' || (m.defaultVoice === 'auto' && m.provider === 'smart-reader-pro'))) {
            const autoModel = getDefaultSmartReaderModels()[0];
            const updated = [autoModel, ...stored.ttsModels];
            await chrome.storage.local.set({ ttsModels: updated });
            console.log("Smart Reader Pro Auto TTS model added on update.");
        }
    } catch (e) {
        console.warn("Could not check/initialize default TTS models:", e);
    }
    chrome.contextMenus.create({
        id: "sendToAI",
        title: "Send selected text to AI Assistant",
        contexts: ["selection"]
    });

    chrome.contextMenus.create({
        id: "openInNewTab",
        title: "Open in New Tab",
        contexts: ["action"]
    });

    chrome.contextMenus.create({
        id: "debateTopic",
        title: "Debate this topic",
        contexts: ["selection", "page"]
    });

    try {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
            if (tab.id) {
                await configureSidePanelForTab(tab.id);
            }
        }
    } catch (error) {
        console.error("Error configuring side panel for existing tabs:", error);
    }
});

// ... (existing code)

// Listener for context menu item click
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "sendToAI" && info.selectionText) {
        await chrome.storage.local.set({ "contextMenuSelection": info.selectionText });
        if (tab && tab.windowId) {
            chrome.sidePanel.open({ windowId: tab.windowId });
        } else {
            // Fallback or error if tab context is not available as expected
            console.warn("Could not open side panel for sendToAI, tab context unavailable.");
        }
    } else if (info.menuItemId === "openInNewTab") {
        chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
    } else if (info.menuItemId === "debateTopic") {
        // Open debate.html
        chrome.tabs.create({ url: chrome.runtime.getURL('debate.html') }, (newTab) => {
            // If there's selected text, we might want to pass it as the topic
            // We can store it in local storage temporarily
            if (info.selectionText) {
                chrome.storage.local.set({ 'pendingDebateTopic': info.selectionText });
            } else if (tab && tab.title) {
                // Use page title if no selection (handled by debate.html checking page title or pending topic)
                chrome.storage.local.set({ 'pendingDebateTopic': tab.title });
            }
        });
    }
});

// Open side panel on action click
chrome.action.onClicked.addListener(async (tab) => {
    if (tab && typeof tab.id !== 'undefined' && typeof tab.windowId !== 'undefined') {
        console.log(`Action clicked for tab ${tab.id}`);
        try {
            // DO NOT call configureSidePanelForTab here to avoid losing user gesture context
            await chrome.sidePanel.open({ windowId: tab.windowId });
            console.log(`Side panel open requested for window ${tab.windowId}`);
        } catch (error) {
            console.error(`Error trying to open side panel on action click (tab: ${tab.id}):`, error.message);
        }
    } else {
        console.warn("Action clicked on a tab without a valid ID or windowId.");
    }
});

const MessageType = {
    SEND_CHAT_MESSAGE: 'SEND_CHAT_MESSAGE',
    REGENERATE_ASSISTANT_RESPONSE: 'REGENERATE_ASSISTANT_RESPONSE',
    CLEAR_CHAT_AND_REINITIALIZE: 'CLEAR_CHAT_AND_REINITIALIZE',
    CLOSE_SIDE_PANEL: 'CLOSE_SIDE_PANEL',
    THEME_CHANGED: 'THEME_CHANGED',
    FETCH_NEXT_REGEN_CHUNK: 'FETCH_NEXT_REGEN_CHUNK',
    FETCH_NEXT_STREAM_CHUNK: 'FETCH_NEXT_STREAM_CHUNK',
    START_STREAMING: 'START_STREAMING',
    STOP_STREAMING: 'STOP_STREAMING', // To manually stop a stream
    SAVE_CHAT_HISTORY: 'SAVE_CHAT_HISTORY',
    CONTINUE_CHAT: 'CONTINUE_CHAT',
    OPEN_SIDE_PANEL: 'OPEN_SIDE_PANEL',
    SET_MASTER_PASSWORD: 'SET_MASTER_PASSWORD', // New message type
    GENERATE_TTS: 'GENERATE_TTS', // For TTS requests
    DEBATE_MESSAGE: 'DEBATE_MESSAGE', // For debate model interactions
    EXTRACT_PAGE_CONTEXT: 'EXTRACT_PAGE_CONTEXT', // For extracting page content for debate
    LOG_DEBATE_ACTIVITY: 'LOG_DEBATE_ACTIVITY', // For logging debate sessions
    // SOTA Autonomous Agent Messages
    AGENT_RUN_TASK: 'AGENT_RUN_TASK',
    AGENT_EXTRACT_TAB: 'AGENT_EXTRACT_TAB',
    AGENT_SEARCH_WEB: 'AGENT_SEARCH_WEB',
    AGENT_LIST_TABS: 'AGENT_LIST_TABS',
    AGENT_EXECUTE_TOOL: 'AGENT_EXECUTE_TOOL'
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    try {
        switch (message.type) {
            case MessageType.SEND_CHAT_MESSAGE:
                handleSendChatMessage(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in SEND_CHAT_MESSAGE handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error during chat message processing' });
                    });
                return true;

            case MessageType.REGENERATE_ASSISTANT_RESPONSE:
                handleRegenerateAssistantResponse(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in REGENERATE_ASSISTANT_RESPONSE handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error during response regeneration' });
                    });
                return true;

            case MessageType.CLOSE_SIDE_PANEL:
                try {
                    if (sender.tab && sender.tab.id) {
                        const tabId = sender.tab.id;
                        chrome.sidePanel.setOptions({
                            tabId: tabId,
                            enabled: false
                        }, () => {
                            if (chrome.runtime.lastError) {
                                console.error(`Error disabling side panel for tab ${tabId}:`, chrome.runtime.lastError.message);
                                sendResponse({ success: false, error: chrome.runtime.lastError.message });
                            } else {
                                sendResponse({ success: true, message: `Side panel disabled for tab ${tabId}` });
                            }
                        });
                    } else {
                        sendResponse({ success: false, error: "No tab ID available from sender." });
                    }
                } catch (error) {
                    console.error('[BACKGROUND_SCRIPT] Unexpected error in CLOSE_SIDE_PANEL:', error);
                    sendResponse({ success: false, error: 'Unexpected error closing side panel' });
                }
                return true;

            case 'FETCH_MODELS_FROM_ENDPOINT':
                handleFetchModelsFromEndpoint(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in FETCH_MODELS_FROM_ENDPOINT:', error);
                        sendResponse({ success: false, error: error.message || 'Failed to fetch models' });
                    });
                return true;

            case 'TEST_MODEL_ENDPOINT':
                handleTestModelEndpoint(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in TEST_MODEL_ENDPOINT:', error);
                        sendResponse({ success: false, error: error.message || 'Failed to test model endpoint' });
                    });
                return true;

            case 'DETECT_ACTIVE_LMSTUDIO_PORT':
                handleDetectActiveLMStudioPort()
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in DETECT_ACTIVE_LMSTUDIO_PORT:', error);
                        sendResponse({ success: false, port: 1234 });
                    });
                return true;

            case MessageType.OPEN_SIDE_PANEL:
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    try {
                        if (chrome.runtime.lastError) {
                            console.error("Error querying for active tab to open side panel:", chrome.runtime.lastError.message);
                            sendResponse({ success: false, error: chrome.runtime.lastError.message });
                            return;
                        }
                        if (tabs && tabs.length > 0 && tabs[0].id) {
                            const activeTabId = tabs[0].id;
                            chrome.sidePanel.open({
                                tabId: activeTabId
                            }, () => {
                                if (chrome.runtime.lastError) {
                                    console.error(`Error opening side panel for tab ${activeTabId}:`, chrome.runtime.lastError.message);
                                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                                } else {
                                    sendResponse({ success: true, message: `Side panel should be open for tab ${activeTabId}` });
                                }
                            });
                        } else {
                            sendResponse({ success: false, error: "No active tab found." });
                        }
                    } catch (error) {
                        console.error('[BACKGROUND_SCRIPT] Unexpected error in OPEN_SIDE_PANEL:', error);
                        sendResponse({ success: false, error: 'Unexpected error opening side panel' });
                    }
                });
                return true;

            case MessageType.THEME_CHANGED:
                chrome.runtime.sendMessage({
                    type: 'APPLY_THEME',
                    payload: { theme: message.payload.theme }
                }).catch(() => { });
                sendResponse({ success: true });
                return true;

            case MessageType.FETCH_NEXT_REGEN_CHUNK:
                handleRegenerationChunk(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in FETCH_NEXT_REGEN_CHUNK:', error);
                        sendResponse({ success: false, error: error.message || 'Error fetching regeneration chunk' });
                    });
                return true;

            case MessageType.FETCH_NEXT_STREAM_CHUNK:
                handleStreamChunk({ streamId: message.payload.streamId })
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in FETCH_NEXT_STREAM_CHUNK:', error);
                        sendResponse({ success: false, error: error.message || 'Error fetching stream chunk' });
                    });
                return true;

            case MessageType.START_STREAMING:
                handleStartStreaming(message.payload)
                    .then(response => {
                        // Add streamId to response for frontend to use
                        if (response.success && response.streaming) {
                            response.streamId = message.payload.streamId;
                        }
                        sendResponse(response);
                    })
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in START_STREAMING handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error starting stream' });
                    });
                return true;

            case MessageType.STOP_STREAMING:
                handleStopStreaming({ streamId: message.payload.streamId })
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in STOP_STREAMING handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error stopping stream' });
                    });
                return true;

            case 'OFFSCREEN_NANO_DELTA': {
                const { streamId: sId, delta } = message.payload || {};
                const streamInfo = activeStreams[sId];
                if (streamInfo && delta) {
                    streamInfo.pendingContent = (streamInfo.pendingContent || '') + delta;
                    streamInfo.totalChars = (streamInfo.totalChars || 0) + delta.length;
                    streamInfo.completionTokens = Math.max(1, Math.round(streamInfo.totalChars / 4));
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
                sendResponse({ success: true });
                return true;
            }

            case 'OFFSCREEN_NANO_DONE': {
                const { streamId: sId } = message.payload || {};
                const streamInfo = activeStreams[sId];
                if (streamInfo) {
                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
                sendResponse({ success: true });
                return true;
            }

            case 'OFFSCREEN_NANO_ERROR': {
                const { streamId: sId, error: nanoErr } = message.payload || {};
                const streamInfo = activeStreams[sId];
                if (streamInfo) {
                    streamInfo.error = nanoErr;
                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
                sendResponse({ success: true });
                return true;
            }

            case MessageType.SAVE_CHAT_HISTORY:
                saveChatHistory(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error saving chat history:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error saving chat history' });
                    });
                return true;

            case MessageType.CONTINUE_CHAT:
                // Forward continue chat request to side panel
                const { chatMessages, modelId } = message.payload;

                // Send to all side panels (only the active one will handle it)
                chrome.runtime.sendMessage({
                    type: 'CONTINUE_CHAT',
                    payload: { chatMessages, modelId }
                }).then(() => {
                    sendResponse({ success: true });
                }).catch(error => {
                    console.error('Error forwarding CONTINUE_CHAT:', error);
                    sendResponse({ success: false, error: 'Failed to forward message to side panel' });
                });
                return true; // Keep message channel open

            case MessageType.GENERATE_TTS:
                const { modelId: ttsModelId, text, voice } = message.payload;
                chrome.storage.local.get('ttsModels', async (data) => {
                    let ttsModels = data.ttsModels || [];
                    if (ttsModels.length === 0) {
                        ttsModels = getDefaultSmartReaderModels();
                        await chrome.storage.local.set({ ttsModels });
                    }
                    let model = ttsModels.find(m => m.id === ttsModelId);
                    if (!model) {
                        model = ttsModels.find(m => m.isDefault) || ttsModels[0] || getDefaultSmartReaderModels()[0];
                    }
                    const ttsResult = await generateSpeech(model, text, voice);
                    if (ttsResult.success) {
                        const arrayBuffer = await ttsResult.audioBlob.arrayBuffer();
                        const audioData = Array.from(new Uint8Array(arrayBuffer));
                        sendResponse({ success: true, audio: audioData, contentType: ttsResult.contentType, resolvedVoice: ttsResult.resolvedVoice });
                    } else {
                        sendResponse({ success: false, error: ttsResult.error });
                    }
                });
                return true;

            case 'CHECK_AUTH_STATUS':
                getCryptoUtils().then(utils => {
                    sendResponse({ success: true, isAuthenticated: !!(utils && utils.masterPassword) });
                }).catch(err => {
                    sendResponse({ success: false, isAuthenticated: false, error: err.message });
                });
                return true;

            case MessageType.DEBATE_MESSAGE:
                handleDebateMessage(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in DEBATE_MESSAGE handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error during debate message processing' });
                    });
                return true;

            case MessageType.EXTRACT_PAGE_CONTEXT:
                handleExtractPageContext(message.tabId)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in EXTRACT_PAGE_CONTEXT handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error extracting page context' });
                    });
                return true;

            case 'ANALYZE_PAGE_CONTENT':
                analyzePageContent(message.payload?.tabId, message.payload?.tabUrl)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in ANALYZE_PAGE_CONTENT handler:', error);
                        sendResponse({ success: false, error: error.message || 'Error analyzing page content' });
                    });
                return true;

            case MessageType.LOG_DEBATE_ACTIVITY:
                // Log debate activity
                if (typeof ActivityLogger !== 'undefined') {
                    ActivityLogger.logActivity({
                        type: 'DEBATE',
                        ...message.payload,
                        timestamp: new Date().toISOString()
                    }).then(() => sendResponse({ success: true }))
                        .catch(err => sendResponse({ success: false, error: err.message }));
                } else {
                    sendResponse({ success: true }); // Fail silently if logger not available
                }
                return true;

            case 'AGENT_EXTRACT_TAB':
            case MessageType.AGENT_EXTRACT_TAB:
                extractTabContent(message.payload?.tabId)
                    .then(sendResponse)
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'AGENT_SEARCH_WEB':
            case MessageType.AGENT_SEARCH_WEB:
                searchWeb(message.payload?.query, message.payload?.maxResults || 5)
                    .then(sendResponse)
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'AGENT_LIST_TABS':
            case MessageType.AGENT_LIST_TABS:
                getAllTabs()
                    .then(tabs => sendResponse({ success: true, tabs }))
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'AGENT_EXECUTE_TOOL':
            case MessageType.AGENT_EXECUTE_TOOL:
                executeTool(message.payload?.tool, message.payload?.args)
                    .then(sendResponse)
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'AGENT_RUN_TASK':
                handleAgentRunTask(message.payload)
                    .then(sendResponse)
                    .catch(err => {
                        console.error('[BACKGROUND_SCRIPT] Error in AGENT_RUN_TASK:', err);
                        sendResponse({ success: false, error: err.message || 'Agent task execution failed' });
                    });
                return true;

            case 'SET_MASTER_PASSWORD':
            case MessageType.SET_MASTER_PASSWORD:
                initializeCrypto(message.payload?.password, message.payload?.isNew)
                    .then(result => {
                        sendResponse(result);
                    })
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'LOCK_SESSION':
                lockCryptoSession()
                    .then(() => sendResponse({ success: true }))
                    .catch(err => sendResponse({ success: false, error: err.message }));
                return true;

            case 'UPDATE_SECURITY_SETTINGS':
                loadSecuritySettings();
                sendResponse({ success: true });
                return false;

            case 'CHECK_PROMPT_API_AVAILABILITY':
            case 'START_OFFSCREEN_NANO_STREAM':
            case 'STOP_OFFSCREEN_NANO_STREAM':
            case 'STOP_ALL_OFFSCREEN_NANO':
                // Handled by offscreen document, ignore in background
                return;

            default:
                // Do not return false as it can abort other extension context listeners
                return;
        }
    } catch (error) {
        console.error('[BACKGROUND_SCRIPT] Unexpected error in message listener:', error);
        sendResponse({ success: false, error: 'Unexpected error processing message' });
    }
});

/**
 * Autonomous Browser Agent Session Handler
 * Uses runAgentTask with ReAct loop, browser tools and live event streaming.
 */
async function handleAgentRunTask(payload) {
    const { modelId, userPrompt, conversationHistory } = payload;

    const storageResult = await chrome.storage.local.get('models');
    const allModels = storageResult.models || [];
    let selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel && allModels.length > 0) {
        selectedModel = allModels.find(m => m.isDefault) || allModels[0];
    }

    if (!selectedModel) {
        return { success: false, error: 'No model configured for Autonomous Agent execution.' };
    }

    const callLlmFn = async (messages) => {
        return await makeApiCall(selectedModel, messages, false, false, false);
    };

    const onStepUpdate = async (stepEvent) => {
        chrome.runtime.sendMessage({
            type: 'AGENT_STEP_EVENT',
            payload: stepEvent
        }).catch(() => {});
    };

    return await runAgentTask({
        modelConfig: selectedModel,
        userPrompt,
        conversationHistory,
        callLlmFn,
        onStepUpdate,
        maxSteps: 5
    });
}

async function handleStopStreaming(payload) {
    const { streamId } = payload;
    if (!streamId) {
        return { success: false, error: 'No streamId provided to stop stream.' };
    }

    if (activeStreams[streamId]) {
        const streamInfo = activeStreams[streamId];
        const reader = streamInfo.reader;
        if (streamInfo.session) {
            try { streamInfo.session.destroy?.(); } catch (_) {}
        }
        chrome.runtime.sendMessage({ type: 'STOP_OFFSCREEN_NANO_STREAM', payload: { streamId } }).catch(() => {});

        // Log the stream activity and calculate metrics before closing it
        const metrics = await finalizeAndLogStream(streamId);

        try {
            console.log(`[BACKGROUND_SCRIPT] Attempting to cancel stream for streamId: ${streamId}`);
            if (reader && typeof reader.cancel === 'function') {
                await reader.cancel();
                console.log(`[BACKGROUND_SCRIPT] Stream cancelled for streamId: ${streamId}`);
            }
        } catch (error) {
            console.warn(`[BACKGROUND_SCRIPT] Error cancelling stream for streamId ${streamId}:`, error);
        } finally {
            delete activeStreams[streamId];
        }
        return { success: true, metrics };
    } else {
        // Stream has already completed and finalized normally
        return { success: true, alreadyFinalized: true };
    }
}

async function healModelEndpoint(modelId, newEndpoint) {
    try {
        const { models } = await chrome.storage.local.get('models');
        if (Array.isArray(models)) {
            let changed = false;
            for (const m of models) {
                if (m.id === modelId && m.serverEndpoint !== newEndpoint) {
                    m.serverEndpoint = newEndpoint;
                    changed = true;
                }
            }
            if (changed) {
                await chrome.storage.local.set({ models });
                console.log(`[BACKGROUND_SCRIPT] Healed model ${modelId} endpoint to ${newEndpoint}`);
            }
        }
    } catch (_) {}
}

async function saveChatHistory(chatData) {
    const MAX_CHATS = 100;
    try {
        const result = await chrome.storage.local.get('chatHistory');
        const chatHistory = result.chatHistory || [];
        const { id, messages, title } = chatData;

        let existingChatId = id;
        const chatIndex = existingChatId ? chatHistory.findIndex(c => c.id === existingChatId) : -1;

        if (chatIndex !== -1) {
            // Update existing chat
            chatHistory[chatIndex].messages = messages;
            chatHistory[chatIndex].timestamp = new Date().toISOString();
            // Move the updated chat to the top of the history
            const updatedChat = chatHistory.splice(chatIndex, 1)[0];
            chatHistory.unshift(updatedChat);
            console.log('Chat history updated:', existingChatId);
        } else {
            // Create new chat
            const randomBytes = new Uint8Array(8);
            crypto.getRandomValues(randomBytes);
            const randomId = Array.from(randomBytes).map(b => b.toString(16).padStart(2, '0')).join('');
            existingChatId = `chat_${Date.now()}_${randomId}`;
            const newChat = {
                id: existingChatId,
                title: title || messages[0]?.content.substring(0, 50) + '...' || 'New Chat',
                timestamp: new Date().toISOString(),
                messages: messages,
            };
            chatHistory.unshift(newChat);
            console.log('New chat history saved:', existingChatId);
        }

        // Trim oldest chats to enforce the size limit
        if (chatHistory.length > MAX_CHATS) {
            chatHistory.length = MAX_CHATS;
        }

        await chrome.storage.local.set({ chatHistory });
        return { success: true, chatId: existingChatId };
    } catch (error) {
        console.error('Failed to save chat history:', error);
        return { success: false, error: error.message };
    }
}

async function handleSendChatMessage(payload) {
    const { modelId, userPrompt, shouldAnalyzePageContent, tabId, tabUrl, conversationHistory, enableWebSearch, enableWebScraping, isCouncilSession } = payload;

    console.log('[BACKGROUND_SCRIPT] handleSendChatMessage received payload:', payload);

    if (isCouncilSession) {
        return await handleCouncilSession(payload);
    }

    if (!modelId || !userPrompt) {
        console.error('[BACKGROUND_SCRIPT] Missing modelId or userPrompt');
        return { success: false, error: 'Missing modelId or userPrompt in payload' };
    }

    const storageResult = await chrome.storage.local.get(['models', 'enableSuggestedQuestions']);
    const allModels = storageResult.models || [];
    console.log('[BACKGROUND_SCRIPT] All models from local storage:', allModels);
    console.log(`[BACKGROUND_SCRIPT] Searching for modelId: ${modelId}`);

    let selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel && isGeminiNanoModel(modelId)) {
        selectedModel = DEFAULT_GEMINI_NANO_MODEL;
    }

    if (!selectedModel && allModels.length > 0) {
        console.warn(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found. Falling back to default or first available model.`);
        selectedModel = allModels.find(m => m.isDefault) || allModels[0];
        // Heal stored selectedModelId so UI and storage are in sync
        chrome.storage.local.set({ selectedModelId: selectedModel.id }).catch(() => {});
    }

    if (!selectedModel) {
        console.error(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found, and no other models available.`);
        return { success: false, error: 'No AI models found. Please configure a model in Settings.' };
    }

    if (isGeminiNanoModel(selectedModel)) {
        return await handleGeminiNanoNonStreaming(payload, selectedModel);
    }

    console.log(`[BACKGROUND_SCRIPT] Selected model: ${selectedModel.label}, thinkSupport: ${selectedModel.thinkSupport}, modelRequestName: ${selectedModel.modelRequestName}`);

    const isLocal = isLocalEndpoint(selectedModel.serverEndpoint);
    if (!selectedModel.serverEndpoint || (!isLocal && !selectedModel.apiKey)) {
        return { success: false, error: `Model configuration incomplete for ${selectedModel.label}. Missing endpoint or API key.` };
    }

    let messagesForAPI = [];
    let systemPromptContent = selectedModel.systemPrompt || "You are a helpful assistant.";
    // Add instruction for Markdown response to the system prompt
    systemPromptContent += "\n\nPlease format your entire response strictly in Markdown.";

    const enableSuggestedQuestions = storageResult.enableSuggestedQuestions !== false;

    if (enableSuggestedQuestions) {
        systemPromptContent += "\n\nAfter providing your main response, suggest up to three relevant follow-up questions a user might ask. Introduce them with the header \"Suggested Questions:\" followed by a concise bullet list (e.g. • Question 1?). Do not add questions if not relevant.";
    }

    // Add think instruction if the model supports it
    if (selectedModel.thinkSupport) {
        // Standardize on <think> tags for all reasoning models
        systemPromptContent += `

If you need to think through a complex problem, please do so by wrapping your thinking process with <think> and </think> tags. You may use plain text inside the tags.`;

        // Add model-specific instructions for Qwen
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("qwen")) {
            systemPromptContent += "\n\nSpecifically for Qwen models: You can also use Thought: ... or <answer>final answer</answer> format for your thinking process if the standard format doesn't work.";
        }

        // Add standardized instructions for Deepseek
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("deepseek")) {
            systemPromptContent += "\n\nCRITICAL INSTRUCTION: Please output your entire thought process, step-by-step, inside <think> XML tags. After the closing </think> tag, write the final answer. Example: <think>The user wants the capital of France. I know this is Paris.</think>The capital of France is Paris.\nIMPORTANT: Do not describe or mention the tags in your response. Just use them.";
        }
    }

    if (shouldAnalyzePageContent) {
        if (!tabId || !tabUrl) {
            return { success: false, error: 'A valid tab is required for page analysis.' };
        }

        const analysisResult = await analyzePageContent(tabId, tabUrl);
        if (!analysisResult.success) {
            return analysisResult;
        }

        const pageContentToAnalyze = analysisResult.content;

        // Construct messages for page analysis: System Prompt, then User Prompt with page content
        messagesForAPI.push({ role: "system", content: systemPromptContent });
        const combinedUserMessage = `User Prompt: \"${userPrompt}\"\n\nAnalyze the following content from the webpage (${tabUrl}):\n\n---\n${pageContentToAnalyze.substring(0, (selectedModel.contextSize || 4000) * 2)} \n---`;

        // Visual Analysis: Capture screenshot if model supports vision
        let screenshotDataUrl = null;
        if (selectedModel.visionSupport) {
            try {
                // Capture visible tab
                screenshotDataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 80 });
            } catch (e) {
                console.warn("Failed to capture screenshot for visual analysis:", e);
            }
        }

        if (screenshotDataUrl) {
            const userContent = [
                { type: "text", text: combinedUserMessage }
            ];

            if (selectedModel.serverEndpoint.includes('anthropic')) {
                // Anthropic format
                const base64Data = screenshotDataUrl.split(',')[1];
                userContent.push({
                    type: "image",
                    source: {
                        type: "base64",
                        media_type: "image/jpeg",
                        data: base64Data
                    }
                });
            } else {
                // OpenAI format
                userContent.push({
                    type: "image_url",
                    image_url: {
                        url: screenshotDataUrl
                    }
                });
            }
            messagesForAPI.push({ role: "user", content: userContent });
        } else {
            messagesForAPI.push({ role: "user", content: combinedUserMessage });
        }

    } else {
        // Standard chat: System prompt (if not already in history), then conversation history, then new user prompt
        messagesForAPI.push({ role: "system", content: systemPromptContent });
        // Append conversation history (excluding any prior system messages if we always want the model's default)
        conversationHistory.forEach(msg => {
            if (msg.role !== 'system') { // Avoid duplicating system messages or allow overriding
                messagesForAPI.push(msg);
            }
        });
        messagesForAPI.push({ role: "user", content: userPrompt });
    }

    let webSources = [];
    if (enableWebSearch) {
        const hasNativeSearch = selectedModel.webSearchSupport && (
            (selectedModel.serverEndpoint && selectedModel.serverEndpoint.includes('venice.ai')) ||
            (selectedModel.serverEndpoint && selectedModel.serverEndpoint.includes('openrouter.ai'))
        );

        if (!hasNativeSearch) {
            console.log('[BACKGROUND_SCRIPT] Performing Universal Web Search RAG for:', userPrompt);
            try {
                const searchRes = await searchWeb(userPrompt, 4);
                if (searchRes && searchRes.success && Array.isArray(searchRes.results) && searchRes.results.length > 0) {
                    webSources = searchRes.results.map(r => {
                        let domain = '';
                        try { domain = new URL(r.url).hostname.replace(/^www\./, ''); } catch (_) {}
                        return {
                            title: r.title,
                            url: r.url,
                            snippet: r.snippet,
                            domain: domain || 'web'
                        };
                    });

                    const groundedPrompt = `\n\n[REAL-TIME WEB SEARCH RESULTS - CURRENT GROUNDING]:\n` +
                        webSources.map((s, idx) => `[${idx + 1}] "${s.title}" (${s.url})\nSummary: ${s.snippet}`).join('\n\n') +
                        `\n\nInstructions: Answer the user's question accurately using the live web search findings above. Cite relevant sources with [1], [2], etc.`;

                    if (messagesForAPI.length > 0 && messagesForAPI[0].role === 'system') {
                        messagesForAPI[0].content += groundedPrompt;
                    } else {
                        messagesForAPI.unshift({ role: 'system', content: groundedPrompt });
                    }
                }
            } catch (searchErr) {
                console.warn('[BACKGROUND_SCRIPT] Universal Web Search failed:', searchErr);
            }
        }
    }

    const apiResponse = await makeApiCall(selectedModel, messagesForAPI, enableWebSearch, enableWebScraping);
    apiResponse.webSources = webSources;

    // Calculate accurate prompt tokens from all messages sent to API (including page content / transcript / system prompt)
    let totalPromptChars = 0;
    for (const msg of messagesForAPI) {
        if (typeof msg.content === 'string') {
            totalPromptChars += msg.content.length;
        } else if (Array.isArray(msg.content)) {
            for (const part of msg.content) {
                if (part && part.text) totalPromptChars += part.text.length;
            }
        }
    }
    const actualPromptTokens = Math.max(10, Math.round(totalPromptChars / 4));

    // If it's a streaming response, we need to include streaming: true in the response
    if (apiResponse.success && apiResponse.streaming) {
        // Return streaming info to the caller
        return {
            success: true,
            streaming: true,
            stream: apiResponse.stream, // Make sure to pass the stream object
            promptTokens: actualPromptTokens,
            webSources: webSources
        };
    }

    if (apiResponse.success) {
        apiResponse.promptTokens = actualPromptTokens;
    }

    // Return regular response for non-streaming
    return apiResponse;
}

// Retry configuration
const MAX_RETRIES = 4;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000; // Cap at 30 seconds to avoid multi-minute waits

function isLocalEndpoint(urlStr) {
    if (!urlStr) return false;
    if (urlStr === 'chrome://ai' || urlStr.startsWith('chrome://')) return true;
    try {
        const url = new URL(urlStr);
        return url.hostname === 'localhost' ||
               url.hostname === '127.0.0.1' ||
               url.hostname === '[::1]' ||
               url.hostname.endsWith('.local');
    } catch (_) {
        const lower = urlStr.toLowerCase();
        return lower.includes('localhost') || lower.includes('127.0.0.1');
    }
}

function normalizeChatEndpoint(urlStr) {
    if (!urlStr) return urlStr;
    let url = urlStr.trim();
    if (url.endsWith('/chat/completions')) return url;
    if (url.endsWith('/v1') || url.endsWith('/v1/')) {
        return url.replace(/\/+$/, '') + '/chat/completions';
    }
    if (/:(1234|1235|11434)\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/chat/completions';
    }
    if (/^https?:\/\/[^/]+:\d+\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/chat/completions';
    }
    return url;
}

function normalizeModelsEndpoint(urlStr) {
    if (!urlStr) return urlStr;
    let url = urlStr.trim();
    if (url.endsWith('/models')) return url;
    if (url.includes('/chat/completions')) {
        return url.replace('/chat/completions', '/models');
    }
    if (url.endsWith('/v1') || url.endsWith('/v1/')) {
        return url.replace(/\/+$/, '') + '/models';
    }
    if (/:(1234|1235|11434)\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/models';
    }
    if (/^https?:\/\/[^/]+:\d+\/?$/.test(url)) {
        return url.replace(/\/+$/, '') + '/v1/models';
    }
    return url.replace(/\/+$/, '') + '/models';
}

function getCounterpartLocalPortUrl(urlStr) {
    try {
        const url = new URL(urlStr);
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
            if (url.port === '1234') {
                url.port = '1235';
                return { altUrl: url.toString(), altPort: 1235, origPort: 1234 };
            }
            if (url.port === '1235') {
                url.port = '1234';
                return { altUrl: url.toString(), altPort: 1234, origPort: 1235 };
            }
        }
    } catch (_) {}
    return null;
}

async function checkLocalPortAlive(port) {
    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 800);
        const res = await fetch(`http://localhost:${port}/v1/models`, {
            method: 'GET',
            headers: { 'Accept': 'application/json' },
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        return res.ok;
    } catch (_) {
        return false;
    }
}

async function handleDetectActiveLMStudioPort() {
    const [alive1235, alive1234] = await Promise.all([
        checkLocalPortAlive(1235),
        checkLocalPortAlive(1234)
    ]);
    if (alive1235) return { success: true, port: 1235 };
    if (alive1234) return { success: true, port: 1234 };
    return { success: false, port: 1235 };
}

async function handleFetchModelsFromEndpoint({ endpoint, apiKey }) {
    if (!endpoint) throw new Error('Endpoint URL is required');
    const modelsUrl = normalizeModelsEndpoint(endpoint);

    const headers = { 'Accept': 'application/json' };
    if (apiKey && apiKey !== 'not-needed') {
        headers['Authorization'] = `Bearer ${apiKey}`;
    }

    async function executeFetch(targetUrl) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        try {
            const response = await fetch(targetUrl, {
                method: 'GET',
                headers: headers,
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            let modelIds = [];
            if (Array.isArray(data.data)) {
                modelIds = data.data.map(m => m.id || m.name).filter(Boolean);
            } else if (Array.isArray(data.models)) {
                modelIds = data.models.map(m => m.name || m.id || m.model).filter(Boolean);
            } else if (Array.isArray(data)) {
                modelIds = data.map(m => typeof m === 'string' ? m : (m.id || m.name)).filter(Boolean);
            }
            return modelIds;
        } catch (err) {
            clearTimeout(timeoutId);
            throw err;
        }
    }

    let modelIds = [];
    let switchedPort = null;
    let newChatEndpoint = null;

    try {
        modelIds = await executeFetch(modelsUrl);
    } catch (primaryErr) {
        // Fallback between LM Studio ports 1234 and 1235 if network connection failed
        const counterpart = getCounterpartLocalPortUrl(modelsUrl);
        if (counterpart) {
            try {
                modelIds = await executeFetch(counterpart.altUrl);
                switchedPort = counterpart.altPort;
                newChatEndpoint = endpoint.replace(`:${counterpart.origPort}`, `:${counterpart.altPort}`);
            } catch (_) {
                throw primaryErr;
            }
        } else {
            throw primaryErr;
        }
    }

    return { 
        success: true, 
        models: modelIds, 
        count: modelIds.length,
        switchedPort: switchedPort,
        newEndpoint: newChatEndpoint
    };
}

async function handleTestModelEndpoint({ endpoint, modelName, apiKey }) {
    if (!endpoint) throw new Error('Endpoint URL is required');
    if (!modelName) throw new Error('Model name is required');
    const chatUrl = normalizeChatEndpoint(endpoint);

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey && apiKey !== 'not-needed') {
        headers['Authorization'] = `Bearer ${apiKey}`;
    }

    async function executeTest(targetUrl) {
        const startTime = Date.now();
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);

        try {
            const response = await fetch(targetUrl, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({
                    model: modelName,
                    messages: [{ role: 'user', content: 'Say OK' }],
                    max_tokens: 5,
                    stream: false
                }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);

            const latency = Date.now() - startTime;
            if (!response.ok) {
                let errDetail = `HTTP ${response.status}`;
                try {
                    const errJson = await response.json();
                    if (errJson?.error?.message) errDetail += `: ${errJson.error.message}`;
                } catch (_) {}
                return { success: false, error: errDetail, latency };
            }

            return { success: true, latency };
        } catch (err) {
            clearTimeout(timeoutId);
            throw err;
        }
    }

    try {
        const result = await executeTest(chatUrl);
        return result;
    } catch (primaryErr) {
        const counterpart = getCounterpartLocalPortUrl(chatUrl);
        if (counterpart) {
            try {
                const altResult = await executeTest(counterpart.altUrl);
                if (altResult.success) {
                    altResult.switchedPort = counterpart.altPort;
                    altResult.newEndpoint = endpoint.replace(`:${counterpart.origPort}`, `:${counterpart.altPort}`);
                }
                return altResult;
            } catch (_) {
                throw primaryErr;
            }
        }
        throw primaryErr;
    }
}

async function makeApiCall(modelConfig, messages, enableWebSearch, enableWebScraping, isStreaming = true) {
    // Check rate limits first (if enabled)
    if (rateLimiterManager) {
        try {
            const apiLimit = await rateLimiterManager.checkLimit('api_calls');
            const globalLimit = await rateLimiterManager.checkLimit('api_global');

            // Show warning if approaching limit
            if (apiLimit.warning) {
                chrome.runtime.sendMessage({
                    type: 'RATE_LIMIT_WARNING',
                    payload: { message: apiLimit.warning }
                }).catch(() => { });
            }

            // Check web search rate limit if enabled
            if (enableWebSearch) {
                await rateLimiterManager.checkLimit('web_search');
            }
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    const isLocal = isLocalEndpoint(modelConfig.serverEndpoint);
    let decryptedApiKey = null;

    if (modelConfig.apiKey && typeof modelConfig.apiKey === 'string' && modelConfig.apiKey.startsWith('enc::')) {
        const cryptoUtils = await getCryptoUtils();
        if (!cryptoUtils) {
            return { success: false, error: 'Master password not set for this session. Please set it in the chat window.' };
        }
        try {
            decryptedApiKey = await cryptoUtils.decryptApiKey(modelConfig.apiKey);
        } catch (error) {
            console.error('Failed to decrypt API key before making API call:', error);
            await lockCryptoSession();
            return {
                success: false,
                error: 'API key decryption failed. The master password may be incorrect. Please try again.',
                authError: true
            };
        }
    } else if (modelConfig.apiKey && modelConfig.apiKey !== 'not-needed') {
        decryptedApiKey = modelConfig.apiKey;
    } else if (isLocal) {
        decryptedApiKey = 'not-needed';
    } else {
        return { success: false, error: 'API key is required for cloud models.' };
    }

    const apiRequestBody = {
        model: modelConfig.modelRequestName,
        messages: messages,
        stream: isStreaming
    };

    if (modelConfig.maxCompletionTokens) {
        apiRequestBody.max_tokens = modelConfig.maxCompletionTokens;
    }

    // Include usage in streaming responses for supported providers
    if (modelConfig.serverEndpoint.includes('openai.com') || modelConfig.serverEndpoint.includes('openrouter.ai')) {
        apiRequestBody.stream_options = { include_usage: true };
    }

    if (modelConfig.temperature !== undefined) apiRequestBody.temperature = modelConfig.temperature;
    if (modelConfig.topP !== undefined) apiRequestBody.top_p = modelConfig.topP;
    if (modelConfig.topK !== undefined) apiRequestBody.top_k = modelConfig.topK;

    if (modelConfig.serverEndpoint.includes('venice.ai')) {
        apiRequestBody.venice_parameters = {
            include_venice_system_prompt: false,
            strip_thinking_response: false
        };
    }

    if (enableWebSearch && modelConfig.webSearchSupport && !isLocalEndpoint(modelConfig.serverEndpoint)) {
        if (modelConfig.serverEndpoint.includes('openrouter.ai')) {
            apiRequestBody.web_search = {};
        } else if (modelConfig.serverEndpoint.includes('venice.ai')) {
            apiRequestBody.venice_parameters.enable_web_search = "on";
        }
    }

    if (enableWebScraping && modelConfig.webScrapingSupport) {
        if (modelConfig.serverEndpoint.includes('venice.ai')) {
            apiRequestBody.venice_parameters.enable_web_scraping = true;
        }
    }

    let lastError = null;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const startTime = Date.now();
            let targetEndpoint = normalizeChatEndpoint(modelConfig.serverEndpoint);
            const headers = {
                'Content-Type': 'application/json'
            };
            if (decryptedApiKey && decryptedApiKey !== 'not-needed') {
                headers['Authorization'] = `Bearer ${decryptedApiKey}`;
            }

            let response;
            try {
                response = await fetch(targetEndpoint, {
                    method: 'POST',
                    headers: headers,
                    body: JSON.stringify(apiRequestBody)
                });
            } catch (netErr) {
                const counterpart = getCounterpartLocalPortUrl(targetEndpoint);
                if (counterpart) {
                    try {
                        console.log(`[BACKGROUND_SCRIPT] Connecting to ${targetEndpoint} failed, attempting counterpart ${counterpart.altUrl}...`);
                        response = await fetch(counterpart.altUrl, {
                            method: 'POST',
                            headers: headers,
                            body: JSON.stringify(apiRequestBody)
                        });
                        if (response) {
                            healModelEndpoint(modelConfig.id, counterpart.altUrl).catch(() => {});
                        }
                    } catch (_) {
                        throw netErr;
                    }
                } else {
                    throw netErr;
                }
            }

            if (response.ok) {
                if (apiRequestBody.stream) {
                    return await handleStreamingResponse(response);
                } else {
                    const responseData = await response.json();
                    const assistantReply = responseData.choices?.[0]?.message?.content?.trim() || 'No content in response.';
                    const durationInSeconds = Math.max(0.1, (Date.now() - startTime) / 1000);
                    const usage = responseData.usage || {};
                    const promptTokens = usage.prompt_tokens || messages.reduce((acc, m) => acc + Math.ceil((typeof m.content === 'string' ? m.content.length : 10) / 4), 0);
                    const completionTokens = usage.completion_tokens || Math.max(1, Math.round(assistantReply.length / 4));
                    const speed = durationInSeconds > 0 ? (completionTokens / durationInSeconds) : 0;

                    let cost = 0;
                    if (modelConfig.promptTokenCost || modelConfig.completionTokenCost) {
                        cost = ((promptTokens / 1000000) * (modelConfig.promptTokenCost || 0)) +
                               ((completionTokens / 1000000) * (modelConfig.completionTokenCost || 0));
                    }
                    if (enableWebSearch && modelConfig.webSearchSupport) {
                        cost += ((modelConfig.webSearchPrice !== undefined && modelConfig.webSearchPrice !== null ? modelConfig.webSearchPrice : 10) / 1000);
                    }
                    if (enableWebScraping && modelConfig.webScrapingSupport) {
                        cost += ((modelConfig.webScrapingPrice !== undefined && modelConfig.webScrapingPrice !== null ? modelConfig.webScrapingPrice : 10) / 1000);
                    }

                    const metrics = {
                        cost: cost,
                        speed: speed,
                        promptTokens: promptTokens,
                        completionTokens: completionTokens,
                        totalTokens: promptTokens + completionTokens,
                        durationInSeconds: durationInSeconds
                    };

                    await logApiCall({
                        timestamp: new Date(startTime).toISOString(),
                        modelId: modelConfig.id,
                        promptTokens: promptTokens,
                        completionTokens: completionTokens,
                        cost: cost,
                        speed: speed,
                        finishReason: responseData.choices?.[0]?.finish_reason || 'stop'
                    });

                    return { success: true, data: assistantReply, metrics: metrics };
                }
            }

            // Handle non-successful HTTP responses
            lastError = `API request failed: ${response.status} ${response.statusText}`;
            const isRetryable = response.status === 429 || (response.status >= 500 && response.status <= 599);

            if (isRetryable) {
                const delay = Math.min(INITIAL_BACKOFF_MS * Math.pow(2, attempt), MAX_BACKOFF_MS);
                const jitter = delay * 0.2 * Math.random();
                const waitTime = delay + jitter;

                console.warn(`Attempt ${attempt + 1} failed with status ${response.status}. Retrying in ${waitTime.toFixed(0)}ms...`);
                // Notify frontend of the retry attempt
                chrome.runtime.sendMessage({
                    type: 'SHOW_RETRY_NOTICE',
                    payload: {
                        attempt: attempt + 1,
                        maxRetries: MAX_RETRIES,
                        waitTime: waitTime.toFixed(0)
                    }
                }).catch(e => console.warn("Could not send retry notice to frontend", e));

                await new Promise(resolve => setTimeout(resolve, waitTime));
                continue; // Move to the next attempt
            } else {
                // For non-retryable client errors (4xx), fail immediately
                try {
                    const errorData = await response.json();
                    if (errorData && errorData.error && errorData.error.message) {
                        lastError += `. ${errorData.error.message}`;
                    } else {
                        lastError += `. ${JSON.stringify(errorData)}`;
                    }
                } catch (e) { /* Ignore if parsing error body fails */ }
                return { success: false, error: lastError };
            }

        } catch (error) {
            lastError = error.message || 'Network error.';
            console.warn(`Attempt ${attempt + 1} failed with network error: ${lastError}. Retrying...`);
            if (attempt + 1 < MAX_RETRIES) {
                const delay = Math.min(INITIAL_BACKOFF_MS * Math.pow(2, attempt), MAX_BACKOFF_MS);
                const jitter = delay * 0.2 * Math.random();
                const waitTime = delay + jitter;

                // Notify frontend of the retry attempt
                chrome.runtime.sendMessage({
                    type: 'SHOW_RETRY_NOTICE',
                    payload: {
                        attempt: attempt + 1,
                        maxRetries: MAX_RETRIES,
                        waitTime: waitTime.toFixed(0)
                    }
                }).catch(e => console.warn("Could not send retry notice to frontend", e));

                await new Promise(resolve => setTimeout(resolve, waitTime));
            } else {
                return { success: false, error: `Network error after ${MAX_RETRIES} attempts: ${lastError}` };
            }
        }
    }

    // If all retries fail
    return { success: false, error: `API request failed after ${MAX_RETRIES} attempts. Last error: ${lastError}` };
}

async function handleStreamingResponse(response) {
    if (!response.body) {
        return { success: false, error: "Streaming response has no body." };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");

    return {
        success: true,
        streaming: true,
        stream: { reader, decoder }
    };
}

async function handleRegenerateAssistantResponse(payload) {
    const {
        modelId,
        conversationHistory, // This is the history *before* the user prompt that led to the response being regenerated
        originalUserPrompt, // The user prompt that we are regenerating a response for
        shouldAnalyzePageContentForRegen,
        tabIdForRegen,
        tabUrlForRegen,
        enableWebSearch
    } = payload;

    console.log('[BACKGROUND_SCRIPT] handleRegenerateAssistantResponse received payload:', payload);

    if (!modelId || !originalUserPrompt) {
        console.error('[BACKGROUND_SCRIPT] Missing modelId or originalUserPrompt for regeneration');
        return { success: false, error: 'Missing modelId or originalUserPrompt for regeneration' };
    }

    const storageResult = await chrome.storage.local.get(['models', 'enableSuggestedQuestions']);
    const allModels = storageResult.models || [];
    console.log('[BACKGROUND_SCRIPT] All models from local storage (for regen):', allModels);
    console.log(`[BACKGROUND_SCRIPT] Searching for modelId (for regen): ${modelId}`);

    let selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel && allModels.length > 0) {
        console.warn(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found for regeneration. Falling back to default or first available model.`);
        selectedModel = allModels.find(m => m.isDefault) || allModels[0];
        chrome.storage.local.set({ selectedModelId: selectedModel.id }).catch(() => {});
    }

    if (!selectedModel) {
        console.error(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found for regeneration.`);
        return { success: false, error: 'No AI models are configured for regeneration.' };
    }

    const isLocal = isLocalEndpoint(selectedModel.serverEndpoint);
    if (!selectedModel.serverEndpoint || (!isLocal && !selectedModel.apiKey)) {
        return { success: false, error: `Model configuration incomplete for ${selectedModel.label} during regeneration. Missing endpoint or API key.` };
    }

    console.log(`[BACKGROUND_SCRIPT] Regenerating response for model: ${selectedModel.label}, User Prompt: \"${originalUserPrompt.substring(0, 50)}...\"`);

    let messagesForAPI = [];
    let systemPromptContent = selectedModel.systemPrompt || "You are a helpful assistant.";
    systemPromptContent += "\n\nPlease format your entire response strictly in Markdown.";

    // Fix: Only add suggested questions instruction if enabled
    // Note: We already fetched 'models' above, but we need 'enableSuggestedQuestions' too. 
    // Optimization: We can just use the generic get call earlier or here.
    // The previous code fetched 'models' at line 409. 

    if (storageResult.enableSuggestedQuestions !== false) {
        systemPromptContent += "\n\nAfter providing your main response, suggest up to three relevant follow-up questions a user might ask. Introduce them with the header \"Suggested Questions:\" followed by a concise bullet list (e.g. • Question 1?). Do not add questions if not relevant.";
    }

    // Add think instruction if the model supports it
    if (selectedModel.thinkSupport) {
        // Standardize on <think> tags for all reasoning models
        systemPromptContent += `

If you need to think through a complex problem, please do so by wrapping your thinking process with <think> and </think> tags. You may use plain text inside the tags.`;

        // Add model-specific instructions for Qwen
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("qwen")) {
            systemPromptContent += "\n\nSpecifically for Qwen models: You can also use Thought: ... or <answer>final answer</answer> format for your thinking process if the standard format doesn't work.";
        }

        // Add standardized instructions for DeepSeek
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("deepseek")) {
            systemPromptContent += "\n\nCRITICAL INSTRUCTION: Please output your entire thought process, step-by-step, inside <think> XML tags. After the closing </think> tag, write the final answer. Example: <think>The user wants the capital of France. I know this is Paris.</think>The capital of France is Paris.";
        }
    }

    if (shouldAnalyzePageContentForRegen) {
        if (!tabIdForRegen || !tabUrlForRegen) {
            return { success: false, error: 'A valid tab is required for page analysis during regeneration.' };
        }
        // Logic for fetching page content (similar to handleSendChatMessage)
        let pageContentToAnalyze = null;
        const isYouTubeVideoPage = tabUrlForRegen.includes("youtube.com/watch");
        const isPdf = tabUrlForRegen.toLowerCase().endsWith('.pdf');

        try {
            if (isPdf) {
                console.log("ANALYZE_PAGE (Regen): PDF detected. Attempting text extraction.");
                pageContentToAnalyze = await extractPdfText(tabUrlForRegen, tabIdForRegen);
            } else if (isYouTubeVideoPage) {
                // Extract transcript directly in the background service worker
                pageContentToAnalyze = await extractYouTubeTranscript(tabUrlForRegen, tabIdForRegen);
            } else {
                // Extract text from non-YT pages
                const injectionResults = await chrome.scripting.executeScript({
                    target: { tabId: tabIdForRegen },
                    func: () => {
                        return document.body.innerText;
                    }
                });
                if (injectionResults && injectionResults[0] && injectionResults[0].result) {
                    pageContentToAnalyze = injectionResults[0].result;
                }
            }
        } catch (err) {
            console.error("Error extracting page content for regeneration:", err);
        }
        if (!pageContentToAnalyze) {
            if (!tabUrlForRegen.startsWith('http:') && !tabUrlForRegen.startsWith('https://')) {
                console.warn(`ANALYZE_PAGE (Regen): Attempted to access a restricted URL: ${tabUrlForRegen}`);
                return { success: false, error: 'Cannot analyze content from this page for regeneration. Extension cannot access chrome://, file://, or other restricted URLs.' };
            }
            try {
                const results = await chrome.scripting.executeScript({
                    target: { tabId: tabIdForRegen },
                    func: () => document.body.innerText
                });
                if (results && results[0] && results[0].result) {
                    pageContentToAnalyze = results[0].result;
                }
            } catch (err) { console.error("Error extracting body text for regen:", err); }
        }

        if (!pageContentToAnalyze || pageContentToAnalyze.trim().length === 0) {
            return { success: false, error: 'Extracted page content for regeneration is empty or could not be read.' };
        }

        messagesForAPI.push({ role: "system", content: systemPromptContent });
        const combinedUserMessage = `User Prompt: \"${originalUserPrompt}\"\n\nAnalyze the following content from the webpage (${tabUrlForRegen}):\n\n---\n${pageContentToAnalyze.substring(0, (selectedModel.contextSize || 4000) * 2)}\n---`;

        // Visual Analysis (Regen): Capture screenshot if model supports vision
        let screenshotDataUrl = null;
        if (selectedModel.visionSupport) {
            try {
                screenshotDataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 80 });
            } catch (e) {
                console.warn("Failed to capture screenshot for visual analysis (regen):", e);
            }
        }

        if (screenshotDataUrl) {
            const userContent = [
                { type: "text", text: combinedUserMessage }
            ];

            if (selectedModel.serverEndpoint.includes('anthropic')) {
                const base64Data = screenshotDataUrl.split(',')[1];
                userContent.push({
                    type: "image",
                    source: {
                        type: "base64",
                        media_type: "image/jpeg",
                        data: base64Data
                    }
                });
            } else {
                userContent.push({
                    type: "image_url",
                    image_url: {
                        url: screenshotDataUrl
                    }
                });
            }
            messagesForAPI.push({ role: "user", content: userContent });
        } else {
            messagesForAPI.push({ role: "user", content: combinedUserMessage });
        }

    } else {
        messagesForAPI.push({ role: "system", content: systemPromptContent });
        // Append previous conversation history (if any)
        conversationHistory.forEach(msg => {
            if (msg.role !== 'system') { messagesForAPI.push(msg); }
        });
        messagesForAPI.push({ role: "user", content: originalUserPrompt });
    }

    // Make API call with streaming support
    const apiResponse = await makeApiCall(selectedModel, messagesForAPI, enableWebSearch);

    // For regeneration, we also want to use streaming if available
    if (apiResponse.success && apiResponse.streaming) {
        // Store the stream for regeneration - use tabId for uniqueness
        const regenerationStreamId = `regen_${tabIdForRegen || 'no-tab'}_${Date.now()}`;
        const estimatedPromptTokens = messagesForAPI.reduce((acc, m) => acc + Math.ceil((typeof m.content === 'string' ? m.content.length : 10) / 4), 0);
        activeStreams[regenerationStreamId] = {
            reader: apiResponse.stream.reader,
            decoder: apiResponse.stream.decoder,
            buffer: apiResponse.stream.initialContent || '',
            initialContent: apiResponse.stream.initialContent || '',
            startTime: Date.now(),
            modelId: selectedModel.id,
            totalChars: 0,
            completionTokens: 0,
            enableWebSearch: enableWebSearch,
            estimatedPromptTokens: estimatedPromptTokens,
            pendingContent: '',
            isDone: false,
            error: null,
            resolveWait: null,
            thinkingStarted: false,
            thinkingEnded: false,
            usage: null
        };
        streamTimestamps[regenerationStreamId] = Date.now();
        startBackgroundStreamPump(regenerationStreamId);

        return {
            success: true,
            streaming: true,
            regenerationStreamId: regenerationStreamId,
            initialContent: apiResponse.stream.initialContent || '', // Send initial content back immediately
            promptTokens: estimatedPromptTokens
        };
    }

    // Return regular response for non-streaming
    return apiResponse;
}

async function handleRegenerationChunk({ regenerationStreamId }) {
    return await handleStreamChunk({ streamId: regenerationStreamId });
}

/**
 * Processes complete SSE lines from the buffer and appends extracted tokens
 * to streamInfo.pendingContent.
 */
function processSseBuffer(streamInfo, isFinal = false) {
    let content = '';
    let buffer_ = streamInfo.buffer;
    let newlineIndex;

    while ((newlineIndex = buffer_.indexOf('\n')) !== -1) {
        const line = buffer_.slice(0, newlineIndex).trim();
        buffer_ = buffer_.slice(newlineIndex + 1);

        if (line.startsWith('data:')) {
            const jsonStr = line.substring(5).trim();
            if (jsonStr === '[DONE]') {
                streamInfo.isDone = true;
                continue;
            }
            try {
                const parsed = JSON.parse(jsonStr);
                if (parsed.choices && parsed.choices[0]) {
                    const delta = parsed.choices[0].delta;

                    // Handle reasoning content (Venice/Deepseek)
                    if (delta && delta.reasoning_content) {
                        if (!streamInfo.thinkingStarted) {
                            content += '<think>';
                            streamInfo.thinkingStarted = true;
                        }
                        content += delta.reasoning_content;
                        streamInfo.completionTokens += 1;
                    } else if (delta && delta.content) {
                        if (streamInfo.thinkingStarted && !streamInfo.thinkingEnded) {
                            content += '</think>';
                            streamInfo.thinkingEnded = true;
                        }
                        content += delta.content;
                        streamInfo.completionTokens += 1;
                    }

                    if (parsed.choices[0].finish_reason) {
                        if (!streamInfo.usage) streamInfo.usage = {};
                        streamInfo.usage.finish_reason = parsed.choices[0].finish_reason;
                        if (streamInfo.thinkingStarted && !streamInfo.thinkingEnded) {
                            content += '</think>';
                            streamInfo.thinkingEnded = true;
                        }
                    }
                }
                if (parsed.usage) {
                    streamInfo.usage = { ...streamInfo.usage, ...parsed.usage };
                }
            } catch (e) {
                // Ignore parsing errors for partial or malformed lines
            }
        }
    }

    // Process any trailing partial data line if stream is terminating
    if (isFinal && buffer_.trim().startsWith('data:')) {
        const jsonStr = buffer_.trim().substring(5).trim();
        if (jsonStr && jsonStr !== '[DONE]') {
            let delta = null;
            try {
                const parsed = JSON.parse(jsonStr);
                if (parsed.choices && parsed.choices[0]) {
                    delta = parsed.choices[0].delta;
                }
            } catch (e) {
                const match = jsonStr.match(/"content"\s*:\s*"((?:[^"\\]|\\.)*)/);
                if (match) {
                    try {
                        delta = { content: JSON.parse('"' + match[1] + '"') };
                    } catch (err) {
                        delta = { content: match[1] };
                    }
                }
            }
            if (delta) {
                if (delta.reasoning_content) {
                    if (!streamInfo.thinkingStarted) {
                        content += '<think>';
                        streamInfo.thinkingStarted = true;
                    }
                    content += delta.reasoning_content;
                    streamInfo.completionTokens += 1;
                } else if (delta && delta.content) {
                    if (streamInfo.thinkingStarted && !streamInfo.thinkingEnded) {
                        content += '</think>';
                        streamInfo.thinkingEnded = true;
                    }
                    content += delta.content;
                    streamInfo.completionTokens += 1;
                }
            }
        }
        buffer_ = '';
    }

    streamInfo.buffer = buffer_;
    streamInfo.totalChars = (streamInfo.totalChars || 0) + content.length;
    streamInfo.pendingContent = (streamInfo.pendingContent || '') + content;
}

/**
 * Continuously reads from the network stream in the background as fast as TCP allows,
 * buffering tokens in memory so the client can pull them in batches without backpressure.
 */
function startBackgroundStreamPump(streamId) {
    const streamInfo = activeStreams[streamId];
    if (!streamInfo || !streamInfo.reader) return;

    (async () => {
        try {
            const { reader, decoder } = streamInfo;
            while (true) {
                if (!activeStreams[streamId]) break; // Stream stopped or deleted

                const { value, done } = await reader.read();
                if (done) {
                    if (decoder) {
                        const pending = decoder.decode();
                        if (pending) streamInfo.buffer += pending;
                    }
                    processSseBuffer(streamInfo, true);

                    if (streamInfo.thinkingStarted && !streamInfo.thinkingEnded) {
                        streamInfo.pendingContent = (streamInfo.pendingContent || '') + '</think>';
                        streamInfo.thinkingEnded = true;
                    }

                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                    break;
                }

                const chunk = decoder.decode(value, { stream: true });
                streamInfo.buffer += chunk;
                processSseBuffer(streamInfo, false);

                if (streamInfo.pendingContent && streamInfo.resolveWait) {
                    streamInfo.resolveWait();
                    streamInfo.resolveWait = null;
                }
            }
        } catch (err) {
            console.warn(`[STREAM_PUMP] Stream pump stopped for ${streamId}:`, err.message);
            if (activeStreams[streamId]) {
                streamInfo.error = err.message;
                streamInfo.isDone = true;
                if (streamInfo.resolveWait) {
                    streamInfo.resolveWait();
                    streamInfo.resolveWait = null;
                }
            }
        }
    })();
}

// Function to handle reading the next chunk from the stream
async function handleStreamChunk({ streamId }) {
    const streamInfo = activeStreams[streamId];
    if (!streamInfo) {
        return { success: false, error: 'No active stream found for this streamId', done: true };
    }

    // Refresh last accessed timestamp
    streamTimestamps[streamId] = Date.now();

    // If there is no pending content and stream pump is still active, wait for data or completion
    if (!streamInfo.pendingContent && !streamInfo.isDone && !streamInfo.error) {
        await new Promise(resolve => {
            streamInfo.resolveWait = resolve;
            setTimeout(resolve, 15000); // 15-second safety timeout
        });
    }

    const chunk = streamInfo.pendingContent || '';
    streamInfo.pendingContent = '';

    if (streamInfo.isDone) {
        const metrics = await finalizeAndLogStream(streamId);
        return {
            success: !streamInfo.error,
            error: streamInfo.error,
            done: true,
            chunk: chunk,
            metrics: metrics,
            webSources: streamInfo.webSources || []
        };
    }

    return {
        success: true,
        done: false,
        chunk: chunk
    };
}

async function finalizeAndLogStream(streamId) {
    const streamInfo = activeStreams[streamId];
    if (!streamInfo) return null; // Already cleaned up or never existed

    try {
        const { startTime, modelId, completionTokens, usage, totalChars, estimatedPromptTokens } = streamInfo;
        const endTime = Date.now();
        const durationInSeconds = Math.max(0.1, (endTime - startTime) / 1000);

        const finalUsage = usage || {};
        const promptTokens = finalUsage.prompt_tokens || estimatedPromptTokens || 0;
        
        let finalCompletionTokens = finalUsage.completion_tokens;
        if (!finalCompletionTokens) {
            finalCompletionTokens = totalChars ? Math.max(1, Math.round(totalChars / 4)) : (completionTokens || 0);
        }

        const speed = durationInSeconds > 0 ? finalCompletionTokens / durationInSeconds : 0;

        // Get model costs
        const result = await chrome.storage.local.get('models');
        const models = result.models || [];
        const model = models.find(m => m.id === modelId);

        let cost = 0;
        if (model && (model.promptTokenCost || model.completionTokenCost)) {
            const promptCost = ((promptTokens || 0) / 1000000) * (model.promptTokenCost || 0);
            const completionCost = ((finalCompletionTokens || 0) / 1000000) * (model.completionTokenCost || 0);
            cost = promptCost + completionCost;
        }

        // Calculate Web Search and Web Scraping costs based on model configuration
        let webSearchCost = 0;
        let webScrapingCost = 0;

        if (streamInfo.enableWebSearch && model) {
            webSearchCost = (model.webSearchPrice !== undefined && model.webSearchPrice !== null ? model.webSearchPrice : 10) / 1000; // Convert per 1K to per call
            cost += webSearchCost;
        }
        if (streamInfo.enableWebScraping && model) {
            webScrapingCost = (model.webScrapingPrice !== undefined && model.webScrapingPrice !== null ? model.webScrapingPrice : 10) / 1000; // Convert per 1K to per call
            cost += webScrapingCost;
        }

        const metrics = {
            cost: cost,
            speed: speed,
            promptTokens: promptTokens,
            completionTokens: finalCompletionTokens,
            totalTokens: promptTokens + finalCompletionTokens,
            durationInSeconds: durationInSeconds
        };

        const logData = {
            timestamp: new Date(startTime).toISOString(),
            modelId: modelId,
            promptTokens: promptTokens,
            completionTokens: finalCompletionTokens,
            cost: cost,
            speed: speed,
            finishReason: finalUsage.finish_reason || 'unknown',
            webSearchUsed: streamInfo.enableWebSearch || false,
            webScrapingUsed: streamInfo.enableWebScraping || false,
            webSearchCost: webSearchCost,
            webScrapingCost: webScrapingCost
        };

        await logApiCall(logData);
        return metrics;
    } catch (error) {
        console.error('Error during stream finalization and logging:', error);
        return null;
    } finally {
        delete activeStreams[streamId];
    }
}

const DEFAULT_GEMINI_NANO_MODEL = {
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

function isGeminiNanoModel(modelOrId) {
    if (!modelOrId) return false;
    if (typeof modelOrId === 'string') {
        const id = modelOrId.toLowerCase();
        return id === 'gemini-nano' || id.includes('gemini-nano');
    }
    const id = (modelOrId.id || '').toLowerCase();
    const endpoint = (modelOrId.serverEndpoint || '').toLowerCase();
    const reqName = (modelOrId.modelRequestName || '').toLowerCase();
    return id === 'gemini-nano' || endpoint === 'chrome://ai' || reqName === 'gemini-nano' || !!modelOrId.isBuiltIn;
}

async function getWorkerPromptApiAvailability() {
    try {
        const langOptions = {
            expectedInputs: [{ type: 'text', languages: ['en'] }],
            expectedOutputs: [{ type: 'text', languages: ['en'] }]
        };
        if (typeof globalThis.LanguageModel !== 'undefined' && typeof globalThis.LanguageModel.availability === 'function') {
            try { return await globalThis.LanguageModel.availability(langOptions); } catch (_) {
                return await globalThis.LanguageModel.availability();
            }
        }
        if (typeof globalThis.ai?.languageModel !== 'undefined') {
            if (typeof globalThis.ai.languageModel.capabilities === 'function') {
                try {
                    const caps = await globalThis.ai.languageModel.capabilities(langOptions);
                    return caps.available;
                } catch (_) {
                    const caps = await globalThis.ai.languageModel.capabilities();
                    return caps.available;
                }
            }
            if (typeof globalThis.ai.languageModel.availability === 'function') {
                try { return await globalThis.ai.languageModel.availability(langOptions); } catch (_) {
                    return await globalThis.ai.languageModel.availability();
                }
            }
        }
    } catch (e) {
        console.warn('[BACKGROUND_SCRIPT] Worker Prompt API check:', e.message);
    }
    return null;
}

async function checkAnyPromptApiAvailability() {
    const workerAvail = await getWorkerPromptApiAvailability();
    if (workerAvail && workerAvail !== 'unavailable' && workerAvail !== 'no') {
        return { context: 'worker', availability: workerAvail };
    }

    try {
        await createOffscreenDocument('offscreen.html');
        // Give offscreen document 150ms to boot up its listeners if freshly created
        await new Promise(r => setTimeout(r, 150));
        const offscreenRes = await chrome.runtime.sendMessage({ type: 'CHECK_PROMPT_API_AVAILABILITY' });
        if (offscreenRes && offscreenRes.success && offscreenRes.availability) {
            return { context: 'offscreen', availability: offscreenRes.availability };
        }
    } catch (e) {
        console.warn('[BACKGROUND_SCRIPT] Offscreen Prompt API check:', e.message);
    }

    if (workerAvail) {
        return { context: 'worker', availability: workerAvail };
    }

    return { context: 'none', availability: 'unavailable' };
}

async function startGeminiNanoStream(payload, modelConfig) {
    const { streamId, userPrompt, shouldAnalyzePageContent, tabId, tabUrl, conversationHistory } = payload;
    const model = modelConfig || DEFAULT_GEMINI_NANO_MODEL;

    // Check availability
    const { context, availability } = await checkAnyPromptApiAvailability();

    if (availability === 'unavailable' || availability === 'no' || context === 'none') {
        return {
            success: false,
            error: 'Gemini Nano (Prompt API) მიუწვდომელია თქვენს ბრაუზერში.\n\n' +
                   'გასააქტიურებლად:\n' +
                   '1. chrome://flags/#prompt-api-for-gemini-nano -> Enabled\n' +
                   '2. chrome://flags/#optimization-guide-on-device-model -> Enabled BypassPerfRequirement\n' +
                   '3. გადატვირთეთ Chrome (Relaunch) და chrome://components-ში შეამოწმეთ Optimization Guide On Device Model.'
        };
    }

    // Sliding window prompt construction (Nano context limit is ~4,096 tokens)
    const systemPrompt = model.systemPrompt || 'You are a helpful on-device assistant powered by Chrome Gemini Nano. Please format your response in clean Markdown.';

    let pageContextText = '';
    if (shouldAnalyzePageContent && tabId && tabUrl) {
        try {
            const analysisResult = await analyzePageContent(tabId, tabUrl);
            if (analysisResult && analysisResult.success && analysisResult.content) {
                pageContextText = analysisResult.content.substring(0, 5000);
            }
        } catch (err) {
            console.warn('[GEMINI_NANO] Error analyzing page for Nano:', err);
        }
    }

    let historyText = '';
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
        const recentMessages = conversationHistory.slice(-6);
        const historyParts = [];
        let runningChars = 0;
        for (let i = recentMessages.length - 1; i >= 0; i--) {
            const msg = recentMessages[i];
            if (!msg || !msg.content || msg.role === 'system') continue;
            const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
            if (runningChars + text.length > 5000) break;
            runningChars += text.length;
            historyParts.unshift(`${msg.role === 'user' ? 'User' : 'Assistant'}: ${text}`);
        }
        historyText = historyParts.join('\n\n');
    }

    let fullPrompt = '';
    if (pageContextText) {
        fullPrompt += `[Webpage Context from ${tabUrl}]\n${pageContextText}\n\n`;
    }
    if (historyText) {
        fullPrompt += `[Conversation History]\n${historyText}\n\n`;
    }
    fullPrompt += `[User Request]\n${userPrompt}`;

    const promptTokens = Math.max(10, Math.ceil(fullPrompt.length / 4));

    // Register stream
    activeStreams[streamId] = {
        startTime: Date.now(),
        modelId: model.id,
        completionTokens: 0,
        totalChars: 0,
        estimatedPromptTokens: promptTokens,
        pendingContent: '',
        isDone: false,
        error: null,
        resolveWait: null,
        session: null,
        webSources: []
    };
    streamTimestamps[streamId] = Date.now();

    if (context === 'worker') {
        (async () => {
            const streamInfo = activeStreams[streamId];
            let session = null;
            try {
                const monitorFn = (m) => {
                    if (m && typeof m.addEventListener === 'function') {
                        m.addEventListener('downloadprogress', (e) => {
                            const percent = (e.total && e.total > 0) ? Math.round((e.loaded / e.total) * 100) : 0;
                            chrome.runtime.sendMessage({
                                type: 'GEMINI_NANO_DOWNLOAD_PROGRESS',
                                payload: { streamId, loaded: e.loaded, total: e.total, percent }
                            }).catch(() => {});
                        });
                    }
                };

                const workerPromptApi = globalThis.LanguageModel || globalThis.ai?.languageModel;
                if (!workerPromptApi) {
                    throw new Error('Prompt API LanguageModel not found in worker');
                }

                // Attempt 1: Modern API with initialPrompts ONLY
                try {
                    session = await workerPromptApi.create({
                        expectedInputs: [{ type: 'text' }],
                        expectedOutputs: [{ type: 'text', languages: ['en'] }],
                        initialPrompts: [{ role: 'system', content: systemPrompt }],
                        monitor: monitorFn
                    });
                } catch (err1) {
                    console.warn('[BACKGROUND_SCRIPT] Worker initialPrompts create failed, trying systemPrompt only:', err1);
                    // Attempt 2: Legacy API with systemPrompt ONLY
                    try {
                        session = await workerPromptApi.create({
                            expectedOutputs: [{ type: 'text', languages: ['en'] }],
                            systemPrompt: systemPrompt,
                            monitor: monitorFn
                        });
                    } catch (err2) {
                        session = await workerPromptApi.create({ monitor: monitorFn });
                    }
                }

                if (streamInfo) streamInfo.session = session;

                let stream = null;
                try {
                    if (typeof session.promptStreaming === 'function') {
                        stream = session.promptStreaming(fullPrompt);
                    }
                } catch (e) {
                    console.warn('[GEMINI_NANO] promptStreaming failed, using prompt:', e);
                }

                let previousText = '';

                if (stream && typeof stream.getReader === 'function') {
                    const reader = stream.getReader();
                    while (true) {
                        if (!activeStreams[streamId]) break;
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

                        if (delta && streamInfo) {
                            streamInfo.pendingContent = (streamInfo.pendingContent || '') + delta;
                            streamInfo.totalChars = (streamInfo.totalChars || 0) + delta.length;
                            streamInfo.completionTokens = Math.max(1, Math.round(streamInfo.totalChars / 4));
                            if (streamInfo.resolveWait) {
                                streamInfo.resolveWait();
                                streamInfo.resolveWait = null;
                            }
                        }
                    }
                } else if (stream) {
                    for await (const chunk of stream) {
                        if (!activeStreams[streamId]) break;

                        let delta = '';
                        if (chunk.startsWith(previousText)) {
                            delta = chunk.slice(previousText.length);
                            previousText = chunk;
                        } else {
                            delta = chunk;
                            previousText += chunk;
                        }

                        if (delta && streamInfo) {
                            streamInfo.pendingContent = (streamInfo.pendingContent || '') + delta;
                            streamInfo.totalChars = (streamInfo.totalChars || 0) + delta.length;
                            streamInfo.completionTokens = Math.max(1, Math.round(streamInfo.totalChars / 4));
                            if (streamInfo.resolveWait) {
                                streamInfo.resolveWait();
                                streamInfo.resolveWait = null;
                            }
                        }
                    }
                } else {
                    const res = await session.prompt(fullPrompt);
                    if (streamInfo) {
                        streamInfo.pendingContent = res || '';
                        streamInfo.totalChars = (res || '').length;
                        streamInfo.completionTokens = Math.max(1, Math.round(streamInfo.totalChars / 4));
                        if (streamInfo.resolveWait) {
                            streamInfo.resolveWait();
                            streamInfo.resolveWait = null;
                        }
                    }
                }

                if (streamInfo) {
                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
            } catch (err) {
                console.error('[GEMINI_NANO] Worker stream pump error:', err);
                if (streamInfo) {
                    streamInfo.error = err.message || 'Gemini Nano processing error';
                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
            } finally {
                try { session?.destroy?.(); } catch (_) {}
            }
        })();
    } else {
        // Offscreen execution
        (async () => {
            const streamInfo = activeStreams[streamId];
            try {
                await createOffscreenDocument('offscreen.html');
                const startRes = await chrome.runtime.sendMessage({
                    type: 'START_OFFSCREEN_NANO_STREAM',
                    payload: { streamId, prompt: fullPrompt, systemPrompt }
                });
                if (!startRes || !startRes.success) {
                    throw new Error(startRes?.error || 'Failed to start offscreen Gemini Nano stream');
                }
            } catch (err) {
                console.error('[GEMINI_NANO] Offscreen delegate error:', err);
                if (streamInfo) {
                    streamInfo.error = err.message || 'Offscreen Gemini Nano error';
                    streamInfo.isDone = true;
                    if (streamInfo.resolveWait) {
                        streamInfo.resolveWait();
                        streamInfo.resolveWait = null;
                    }
                }
            }
        })();
    }

    return {
        success: true,
        streaming: true,
        streamId: streamId,
        promptTokens: promptTokens,
        webSources: []
    };
}

async function handleGeminiNanoNonStreaming(payload, modelConfig) {
    const streamId = payload.streamId || `nano_sync_${Date.now()}`;
    const streamRes = await startGeminiNanoStream({ ...payload, streamId }, modelConfig);
    if (!streamRes.success) return streamRes;

    let fullText = '';
    while (true) {
        const chunkRes = await handleStreamChunk({ streamId });
        if (chunkRes.chunk) fullText += chunkRes.chunk;
        if (chunkRes.done) {
            return {
                success: chunkRes.success,
                error: chunkRes.error,
                data: fullText,
                metrics: chunkRes.metrics
            };
        }
    }
}

async function handleStartStreaming(payload) {
    const { streamId, modelId } = payload;

    if (activeStreams[streamId]) {
        try {
            if (activeStreams[streamId].reader) await activeStreams[streamId].reader.cancel();
            if (activeStreams[streamId].session) activeStreams[streamId].session.destroy?.();
        } catch (error) {
            console.warn(`[BACKGROUND_SCRIPT] Error cancelling existing reader/session: ${error.message}`);
        }
        delete activeStreams[streamId];
    }

    try {
        // Check if requested model is Gemini Nano
        const storageResult = await chrome.storage.local.get('models');
        const allModels = storageResult.models || [];
        const targetModel = allModels.find(m => m.id === modelId);

        if (isGeminiNanoModel(modelId) || (targetModel && isGeminiNanoModel(targetModel))) {
            return await startGeminiNanoStream(payload, targetModel);
        }

        const response = await handleSendChatMessage(payload);

        if (response.success && response.streaming && response.stream) {
            let promptTokens = response.promptTokens;
            if (!promptTokens) {
                promptTokens = 50;
                if (payload.userPrompt) {
                    promptTokens += Math.ceil(payload.userPrompt.length / 4);
                }
                if (payload.conversationHistory && Array.isArray(payload.conversationHistory)) {
                    payload.conversationHistory.forEach(m => {
                        if (m && m.content) {
                            const len = typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length;
                            promptTokens += Math.ceil(len / 4);
                        }
                    });
                }
            }

            activeStreams[streamId] = {
                reader: response.stream.reader,
                decoder: response.stream.decoder,
                buffer: response.stream.initialContent || '', // Initialize buffer with initial content if present
                startTime: Date.now(), // Store start time for speed calculation
                modelId: modelId, // Store modelId for logging
                completionTokens: 0, // Initialize token counter
                totalChars: 0,
                estimatedPromptTokens: promptTokens,
                enableWebSearch: payload.enableWebSearch,
                enableWebScraping: payload.enableWebScraping,
                webSources: response.webSources || [],
                pendingContent: '',
                isDone: false,
                error: null,
                resolveWait: null,
                thinkingStarted: false,
                thinkingEnded: false,
                usage: null
            };
            // Register stream for orphan cleanup
            streamTimestamps[streamId] = Date.now();
            startBackgroundStreamPump(streamId);
            return { success: true, streaming: true, promptTokens: promptTokens, webSources: response.webSources || [] };
        } else {
            return response;
        }
    } catch (error) {
        return { success: false, error: error.message || 'Unknown error in stream initialization' };
    }
}

/**
 * Strip markdown formatting from text before sending to TTS engine.
 * Prevents the TTS from vocalizing asterisks, hashes, code fences, etc.
 */
function stripMarkdown(text) {
    return text
        // Remove XML/HTML tags
        .replace(/<[^>]*>/g, '')
        // Headers
        .replace(/#{1,6}\s*/g, '')
        // Bold
        .replace(/\*\*(.*?)\*\*/g, '$1')
        // Italic
        .replace(/\*(.*?)\*/g, '$1')
        // Code blocks
        .replace(/```[\s\S]*?```/g, '')
        // Inline code
        .replace(/`(.*?)`/g, '$1')
        // Links
        .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
        // Lists
        .replace(/^\s*[-*+]\s+/gm, '')
        // Numbered lists
        .replace(/^\s*\d+\.\s+/gm, '')
        // Multiple newlines to space
        .replace(/\n+/g, ' ')
        // Trim
        .trim();
}

function isSmartReaderProModel(modelConfig) {
    if (!modelConfig) return false;
    const ep = (modelConfig.serverEndpoint || '').toLowerCase();
    const mdl = (modelConfig.model || '').toLowerCase();
    const prv = (modelConfig.provider || '').toLowerCase();
    const id = (modelConfig.id || '').toLowerCase();
    const lbl = (modelConfig.label || '').toLowerCase();
    return prv === 'smart-reader-pro' ||
           ep.includes('smart-reader-pro') ||
           ep.includes('/api/tts') ||
           mdl.includes('edge-tts') ||
           mdl.includes('smart-reader') ||
           lbl.includes('smart reader') ||
           id.startsWith('srp_');
}

function detectLanguage(text) {
    if (!text || !text.trim()) return 'ka';
    const kaCount = (text.match(/[\u10A0-\u10FF]/g) || []).length;
    const ruCount = (text.match(/[\u0400-\u04FF]/g) || []).length;
    const latinCount = (text.match(/[a-zA-Z]/g) || []).length;
    const deCount = (text.match(/[äöüßÄÖÜ]/g) || []).length;
    const frCount = (text.match(/[éèêëàâùûçœæÉÈÊËÀÂÙÛÇŒÆ]/g) || []).length;
    const esCount = (text.match(/[áéíóúüñ¿¡ÁÉÍÓÚÜÑ]/g) || []).length;

    if (kaCount > 0 && kaCount >= ruCount && kaCount >= latinCount) return 'ka';
    if (ruCount > 0 && ruCount > kaCount && ruCount >= latinCount) return 'ru';
    if (deCount >= 2) return 'de';
    if (frCount >= 2) return 'fr';
    if (esCount >= 2) return 'es';
    if (latinCount > 0) return 'en';
    return 'ka';
}

function resolveSmartReaderVoice(text, requestedVoice) {
    const lang = detectLanguage(text);

    // If 'auto' was explicitly requested or left empty:
    if (!requestedVoice || requestedVoice === 'auto') {
        switch (lang) {
            case 'ka': return 'ka-GE-EkaNeural';
            case 'ru': return 'ru-RU-SvetlanaNeural';
            case 'en': return 'en-US-JennyNeural';
            case 'de': return 'de-DE-KatjaNeural';
            case 'fr': return 'fr-FR-DeniseNeural';
            case 'es': return 'es-ES-ElviraNeural';
            default: return 'ka-GE-EkaNeural';
        }
    }

    // Intelligent fallback for language mismatch:
    // If the chosen voice is Georgian (Eka / Giorgi), but the text has NO Georgian letters at all
    // and is predominantly English or Russian, automatically pick the native voice for that language!
    const kaCount = (text.match(/[\u10A0-\u10FF]/g) || []).length;
    if (requestedVoice.startsWith('ka-') && kaCount === 0) {
        const isMale = requestedVoice.includes('Giorgi');
        if (lang === 'en') return isMale ? 'en-US-GuyNeural' : 'en-US-JennyNeural';
        if (lang === 'ru') return isMale ? 'ru-RU-DmitryNeural' : 'ru-RU-SvetlanaNeural';
        if (lang === 'de') return 'de-DE-KatjaNeural';
        if (lang === 'fr') return 'fr-FR-DeniseNeural';
        if (lang === 'es') return 'es-ES-ElviraNeural';
    }

    // Fallback for Russian voice when text has NO Cyrillic letters:
    const ruCount = (text.match(/[\u0400-\u04FF]/g) || []).length;
    if (requestedVoice.startsWith('ru-') && ruCount === 0) {
        if (lang === 'ka') return 'ka-GE-EkaNeural';
        if (lang === 'en') return 'en-US-JennyNeural';
    }

    return requestedVoice;
}

function getDefaultSmartReaderModels() {
    return [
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
}

async function generateSpeech(modelConfig, text, voice = 'auto', model = 'tts-kokoro', response_format = 'mp3', speed = 1.0) {
    // Strip markdown formatting before sending to TTS engine
    const cleanText = stripMarkdown(text);
    if (!cleanText || !cleanText.trim()) {
        return { success: false, error: 'Text is empty after stripping markdown.' };
    }

    // Direct Smart Reader Pro (Edge Neural) engine handler - No API Key or Master Password required!
    if (isSmartReaderProModel(modelConfig)) {
        const startTime = Date.now();
        const initialVoice = voice || modelConfig.defaultVoice || 'auto';
        const selectedVoice = resolveSmartReaderVoice(cleanText, initialVoice);
        const playbackSpeed = modelConfig.speed || speed || 1.0;

        let baseEndpoint = modelConfig.serverEndpoint || 'https://smart-reader-pro.vercel.app/api/tts';
        if (!baseEndpoint.includes('/api/tts')) {
            baseEndpoint = baseEndpoint.replace(/\/+$/, '') + '/api/tts';
        }

        const buildUrl = (ep) => `${ep}?text=${encodeURIComponent(cleanText)}&voice=${encodeURIComponent(selectedVoice)}&rate=${encodeURIComponent(playbackSpeed)}`;

        let response = null;
        let remoteErr = null;
        try {
            response = await fetch(buildUrl(baseEndpoint));
        } catch (err) {
            remoteErr = err;
            console.warn('[TTS] Smart Reader Pro remote endpoint failed with network error:', err);
        }

        // If remote failed (network error or non-ok response) and target is vercel, try local server fallback (localhost:8080)
        if ((!response || !response.ok) && baseEndpoint.includes('smart-reader-pro.vercel.app')) {
            console.warn('[TTS] Remote Smart Reader Pro returned error or failed, attempting local fallback http://localhost:8080/api/tts ...');
            try {
                const localResp = await fetch(buildUrl('http://localhost:8080/api/tts'));
                if (localResp && localResp.ok) {
                    response = localResp;
                }
            } catch (localErr) {
                console.warn('[TTS] Local fallback also failed:', localErr);
            }
        }

        if (response && response.ok) {
            const audioBlob = await response.blob();
            const contentType = response.headers.get('Content-Type') || 'audio/mpeg';

            const endTime = Date.now();
            const durationInSeconds = (endTime - startTime) / 1000;
            const charCount = cleanText.length;
            const logData = {
                timestamp: new Date(startTime).toISOString(),
                modelId: modelConfig.id,
                promptTokens: charCount,
                completionTokens: 0,
                cost: 0,
                speed: durationInSeconds > 0 ? charCount / durationInSeconds : 0,
                finishReason: 'completed'
            };
            try {
                await logApiCall(logData);
            } catch (_) {}

            return { success: true, audioBlob, contentType, resolvedVoice: selectedVoice };
        } else {
            let errorText = `Smart Reader Pro TTS error: ${response ? response.status : 'No response'} ${response ? response.statusText : ''}`;
            if (response) {
                try {
                    const textBody = await response.text();
                    try {
                        const errJson = JSON.parse(textBody);
                        errorText += ` - ${errJson.error || errJson.message || textBody}`;
                    } catch (_) {
                        errorText += ` - ${textBody}`;
                    }
                } catch (_) {}
            } else if (remoteErr) {
                errorText += ` - ${remoteErr.message || remoteErr}`;
            }
            return { success: false, error: errorText, isSrp: true };
        }
    }

    const cryptoUtils = await getCryptoUtils();
    if (!cryptoUtils) {
        return { success: false, error: 'Master password not set for this session. Please set it in the chat window.' };
    }

    let decryptedApiKey;
    try {
        decryptedApiKey = await cryptoUtils.decryptApiKey(modelConfig.apiKey);
    } catch (error) {
        console.error('Failed to decrypt API key for TTS:', error);
        await lockCryptoSession();
        return {
            success: false,
            error: 'API key decryption failed. The master password may be incorrect. Please try again.',
            authError: true
        };
    }

    const apiRequestBody = {
        input: cleanText,
        model: modelConfig.model || model,
        voice: voice,
        response_format: modelConfig.responseFormat || response_format,
        speed: modelConfig.speed || speed,
        streaming: false
    };

    console.log('TTS Request Body:', apiRequestBody);

    const endpoint = modelConfig.serverEndpoint.includes('/v1/audio/speech') ? modelConfig.serverEndpoint : modelConfig.serverEndpoint + '/v1/audio/speech';

    try {
        const startTime = Date.now();
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${decryptedApiKey}`
            },
            body: JSON.stringify(apiRequestBody)
        });

        if (response.ok) {
            const audioBlob = await response.blob();
            const contentType = response.headers.get('Content-Type') || 'audio/mp3';
            console.log('TTS Response Content-Type:', contentType);
            console.log('Audio Blob Size:', audioBlob.size);

            // Log activity
            const endTime = Date.now();
            const durationInSeconds = (endTime - startTime) / 1000;
            const charCount = text.length;

            let cost = 0;
            if (modelConfig.price) {
                cost = (charCount / 1000000) * modelConfig.price;
            }

            const speed = durationInSeconds > 0 ? charCount / durationInSeconds : 0;

            const logData = {
                timestamp: new Date(startTime).toISOString(),
                modelId: modelConfig.id,
                promptTokens: charCount, // Using promptTokens field for char count
                completionTokens: 0,
                cost: cost,
                speed: speed,
                finishReason: 'completed'
            };

            await logApiCall(logData);

            return { success: true, audioBlob, contentType };
        } else {
            let errorMessage = `TTS API error: ${response.status} ${response.statusText}`;
            try {
                const errorData = await response.json();
                errorMessage += ` - ${errorData.error?.message || errorData.message || JSON.stringify(errorData)}`;
            } catch (e) {
                errorMessage += ' - Unable to parse error response';
            }
            return { success: false, error: errorMessage };
        }
    } catch (error) {
        console.error('[API_HANDLER] TTS request failed:', error);
        return { success: false, error: error.message || 'Failed to generate speech' };
    }
}

async function handleDebateMessage(payload) {
    const { modelId, systemPrompt, conversationHistory } = payload;

    if (!modelId) {
        return { success: false, error: 'Missing modelId' };
    }

    // Get model config
    const storageResult = await chrome.storage.local.get('models');
    const allModels = storageResult.models || [];
    let selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel && allModels.length > 0) {
        selectedModel = allModels.find(m => m.isDefault) || allModels[0];
    }

    if (!selectedModel) {
        return { success: false, error: `Model with ID ${modelId} not found` };
    }

    // Construct messages
    const messages = [
        { role: "system", content: systemPrompt },
        ...conversationHistory
    ];

    // Make API call
    // Note: We force stream: false for debate messages to simplify handling for now,
    // or we consume the stream here if makeApiCall forces streaming.
    // makeApiCall currently forces stream: true. We need to handle that.

    const apiResponse = await makeApiCall(selectedModel, messages, false, false);

    if (!apiResponse.success) {
        return apiResponse;
    }

    // If streaming, consume the stream to get full text
    if (apiResponse.streaming && apiResponse.stream) {
        try {
            const reader = apiResponse.stream.reader;
            const decoder = apiResponse.stream.decoder;
            let fullText = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                // Parse chunk for content (similar to how frontend does it, but simplified)
                // API handlers usually return raw chunks or SSE lines. 
                // makeApiCall -> handleStreamingResponse returns the raw response body reader.
                // We need to parse the SSE format (data: {...})

                const lines = chunk.split('\n');
                for (const line of lines) {
                    if (line.startsWith('data: ') && line !== 'data: [DONE]') {
                        try {
                            const data = JSON.parse(line.slice(6));
                            const content = data.choices?.[0]?.delta?.content || '';
                            fullText += content;
                        } catch (e) {
                            // Ignore parse errors for partial lines
                        }
                    }
                }
            }

            // Estimate tokens (rough approximation: 4 chars per token)
            const tokens = Math.ceil(fullText.length / 4);

            // Calculate cost (needs model pricing, placeholder for now)
            const inputTokens = JSON.stringify(messages).length / 4;
            const cost = calculateCost(selectedModel.id, inputTokens, tokens);

            return {
                success: true,
                data: {
                    content: fullText,
                    tokens: tokens + inputTokens,
                    cost: cost
                }
            };
        } catch (error) {
            console.error('Error consuming stream for debate:', error);
            return { success: false, error: 'Failed to process stream' };
        }
    } else {
        // Non-streaming response
        const content = apiResponse.data;
        const tokens = Math.ceil(content.length / 4);
        const inputTokens = JSON.stringify(messages).length / 4;
        const cost = calculateCost(selectedModel.id, inputTokens, tokens);

        return {
            success: true,
            data: {
                content,
                tokens: tokens + inputTokens,
                cost
            }
        };
    }
}

async function handleExtractPageContext(tabId) {
    try {
        const res = await extractTabContent(tabId);
        if (res.success) {
            return { success: true, context: res.content, title: res.title, url: res.url };
        } else {
            return { success: false, error: res.error };
        }
    } catch (error) {
        console.error('Error extracting page context:', error);
        return { success: false, error: error.message };
    }
}

function calculateCost(modelId, inputTokens, outputTokens) {
    // Placeholder pricing (per 1k tokens)
    // In a real app, this should come from model config
    const pricing = {
        'gpt-4o': { input: 0.005, output: 0.015 },
        'gpt-4o-mini': { input: 0.00015, output: 0.0006 },
        'claude-3-5-sonnet': { input: 0.003, output: 0.015 },
        'claude-3-haiku': { input: 0.00025, output: 0.00125 }
    };

    // Find matching pricing or default
    let modelPricing = { input: 0.001, output: 0.002 }; // Default

    for (const [key, price] of Object.entries(pricing)) {
        if (modelId.includes(key)) {
            modelPricing = price;
            break;
        }
    }

    return (inputTokens * modelPricing.input / 1000) + (outputTokens * modelPricing.output / 1000);
}


// YouTube transcript extraction — multi-step synchronous approach.
// YouTube 2026 uses `transcript-segment-view-model` elements (not the old `ytd-transcript-segment-renderer`).
// We also fall back to reading the engagement panel's innerText directly.
async function extractYouTubeTranscript(videoUrl, tabId) {
    try {


        // Helper: run a synchronous function in the tab's MAIN world
        async function runInTab(fn, args = []) {
            const results = await chrome.scripting.executeScript({
                target: { tabId: tabId },
                world: 'MAIN',
                func: fn,
                args: args
            });
            return results?.[0]?.result ?? null;
        }

        // Helper: background delay
        const delay = ms => new Promise(r => setTimeout(r, ms));

        // ── Scrape function (reused in Steps 1 and 3) ──
        function scrapeTranscript() {
            try {
                // Method 1: New YouTube elements (2026) — transcript-segment-view-model
                const newSegments = document.querySelectorAll('transcript-segment-view-model');
                if (newSegments.length > 0) {
                    const lines = [];
                    newSegments.forEach(s => {
                        // Get text, stripping timestamp prefix
                        const text = s.textContent.replace(/^\s*\d+:\d+(:\d+)?\s*/, '').trim();
                        if (text) lines.push(text);
                    });
                    if (lines.length > 0) return lines.join('\n');
                }

                // Method 2: Old YouTube elements (pre-2026) — ytd-transcript-segment-renderer
                const oldSegments = document.querySelectorAll('ytd-transcript-segment-renderer');
                if (oldSegments.length > 0) {
                    const lines = [];
                    oldSegments.forEach(s => {
                        const textEl = s.querySelector('yt-formatted-string.segment-text')
                                    || s.querySelector('.segment-text')
                                    || s.querySelector('.yt-core-attributed-string');
                        if (textEl) {
                            const t = textEl.textContent.trim();
                            if (t) lines.push(t);
                        } else {
                            const raw = s.textContent.replace(/\d+:\d+/g, '').trim();
                            if (raw) lines.push(raw);
                        }
                    });
                    if (lines.length > 0) return lines.join('\n');
                }

                // Method 3: Engagement panel innerText fallback
                const panel = document.querySelector(
                    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"]'
                );
                if (panel) {
                    const text = panel.innerText;
                    if (text && text.trim().length > 50) {
                        // Strip header lines ("Transcript", "Search transcript"), timestamps, and empty lines
                        const cleaned = text.split('\n')
                            .filter(l => !/^\s*\d+:\d+(:\d+)?\s*$/.test(l))   // timestamps
                            .filter(l => !/^\s*(Transcript|Search transcript|Follow along)\s*$/i.test(l)) // headers
                            .map(l => l.trim())
                            .filter(l => l)
                            .join('\n');
                        if (cleaned.length > 50) return cleaned;
                    }
                }

                return null;
            } catch (e) { return null; }
        }

        // ── Step 1: Try to scrape transcript that's already visible ──
        let transcript = await runInTab(scrapeTranscript);

        if (transcript) {

            return transcript;
        }

        // ── Step 2: Click "Show transcript" button ──
        const clicked = await runInTab(() => {
            try {
                // Method A: Engagement panel buttons (description area)
                const engBtns = document.querySelectorAll(
                    'ytd-video-description-transcript-section-renderer button, button[aria-label*="transcript" i], button[aria-label*="ტრანსკრიპტ" i], button[aria-label*="სუბტიტრ" i], [target-id="engagement-panel-searchable-transcript"] button'
                );
                for (const btn of engBtns) {
                    const t = (btn.textContent || '').toLowerCase();
                    const a = (btn.getAttribute('aria-label') || '').toLowerCase();
                    if (t.includes('transcript') || a.includes('transcript') || t.includes('ტრანსკრიპტ') || a.includes('ტრანსკრიპტ') || t.includes('სუბტიტრ')) {
                        btn.click();
                        return 'clicked_engagement';
                    }
                }

                // Method B: "...more" description expand + Show transcript
                const expandBtn = document.querySelector('tp-yt-paper-button#expand, ytd-text-inline-expander #expand, #expand-sizer, button#expand');
                if (expandBtn) expandBtn.click();

                const allBtns = document.querySelectorAll('button, ytd-button-renderer button, ytd-button-renderer a');
                for (const btn of allBtns) {
                    const t = (btn.textContent || '').toLowerCase();
                    const a = (btn.getAttribute('aria-label') || '').toLowerCase();
                    if (t.includes('show transcript') || t.includes('transcript') || t.includes('ტრანსკრიპტ') || t.includes('სუბტიტრ') || t.includes('текст') || a.includes('transcript') || a.includes('ტრანსკრიპტ')) {
                        btn.click();
                        return 'clicked_show_transcript';
                    }
                }

                // Method C: Three-dot menu
                const menuBtns = document.querySelectorAll('ytd-menu-renderer yt-icon-button button, ytd-menu-renderer button[aria-label]');
                for (const btn of menuBtns) {
                    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
                    if (label.includes('more actions') || label.includes('more') || label.includes('სხვა') || label.includes('ещё')) {
                        btn.click();
                        return 'clicked_menu';
                    }
                }
                return null;
            } catch (e) { return null; }
        });

        if (!clicked) {
            console.warn('YOUTUBE_TRANSCRIPT: Could not find any transcript button');
            return null;
        }

        // If we opened the three-dot menu, click the transcript item
        if (clicked === 'clicked_menu') {
            await delay(500);
            const menuClicked = await runInTab(() => {
                try {
                    const items = document.querySelectorAll(
                        'tp-yt-paper-listbox ytd-menu-service-item-renderer, tp-yt-paper-listbox tp-yt-paper-item'
                    );
                    for (const item of items) {
                        const t = (item.textContent || '').toLowerCase();
                        if (t.includes('transcript') || t.includes('ტრანსკრიპტ') || t.includes('სუბტიტრ') || t.includes('текст')) {
                            item.click();
                            return true;
                        }
                    }
                    document.body.click();
                    return false;
                } catch (e) { return false; }
            });
            if (!menuClicked) {
                console.warn('YOUTUBE_TRANSCRIPT: Transcript not in three-dot menu');
                return null;
            }
        }

        // ── Step 3: Wait for transcript to load, then scrape (fast 4x800ms) ──
        for (let attempt = 1; attempt <= 4; attempt++) {
            await delay(800);

            transcript = await runInTab(scrapeTranscript);
            if (transcript) {
                return transcript;
            }
        }

        console.warn('YOUTUBE_TRANSCRIPT: All scrape attempts returned null');
        return null;
    } catch (err) {
        console.error('YOUTUBE_TRANSCRIPT: Error:', err);
        return null;
    }
}

// Helper function to analyze page content
async function analyzePageContent(tabId, tabUrl) {
    let pageContentToAnalyze = null;
    const isYouTubeVideoPage = tabUrl.includes("youtube.com/watch");
    const isPdf = tabUrl.toLowerCase().endsWith('.pdf');

    try {
        if (isPdf) {

            pageContentToAnalyze = await extractPdfText(tabUrl, tabId);
        } else if (isYouTubeVideoPage) {

            pageContentToAnalyze = await extractYouTubeTranscript(tabUrl, tabId);
            if (!pageContentToAnalyze) {
                return { success: false, error: 'YouTube transcript could not be found. Please make sure the transcript is available and the page is fully loaded.' };
            }
        } else {
            // Fallback for non-YouTube pages
            if (!tabUrl.startsWith('http:') && !tabUrl.startsWith('https://')) {
                console.warn(`ANALYZE_PAGE: Attempted to access a restricted URL: ${tabUrl}`);
                return { success: false, error: 'Cannot analyze content from this page. Extension cannot access chrome://, file://, or other restricted URLs.' };
            }

            const results = await chrome.scripting.executeScript({
                target: { tabId: tabId },
                func: () => document.body.innerText
            });
            if (results && results[0] && results[0].result) {
                pageContentToAnalyze = results[0].result;
            }
        }
    } catch (error) {
        console.error("ANALYZE_PAGE: Error extracting content:", error);
        return { success: false, error: `Error analyzing page: ${error.message}` };
    }

    if (!pageContentToAnalyze || pageContentToAnalyze.trim().length === 0) {
        return { success: false, error: 'Extracted page content is empty or could not be read.' };
    }

    return { success: true, content: pageContentToAnalyze };
}

// Helper to consume a stream fully and return text
async function consumeStream(streamObj) {
    const reader = streamObj.reader;
    const decoder = streamObj.decoder || new TextDecoder();
    let fullText = '';
    let buffer = '';

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            let newlineIndex;
            while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, newlineIndex).trim();
                buffer = buffer.slice(newlineIndex + 1);

                if (line.startsWith('data:')) {
                    const jsonStr = line.slice(5).trim();
                    if (jsonStr === '[DONE]') continue;

                    try {
                        const data = JSON.parse(jsonStr);
                        if (data.choices && data.choices[0] && data.choices[0].delta && data.choices[0].delta.content) {
                            fullText += data.choices[0].delta.content;
                        }
                    } catch (e) {
                        // Ignore parsing errors
                    }
                }
            }
        }
    } catch (e) {
        console.error("Error consuming stream:", e);
    }

    return fullText;
}

async function handleCouncilSession(payload) {
    const { councilMembers, councilChairman, userPrompt, enableWebSearch, enableWebScraping, shouldAnalyzePageContent, tabId, tabUrl, conversationHistory } = payload;

    console.log('[BACKGROUND_SCRIPT] Starting Council Session', { members: councilMembers, chairman: councilChairman });

    const storageResult = await chrome.storage.local.get('models');
    const allModels = storageResult.models || [];

    // 1. Prepare Page Context (if enabled)
    let pageContextMessage = null;
    let screenshotDataUrl = null;

    if (shouldAnalyzePageContent && tabId && tabUrl) {
        const analysisResult = await analyzePageContent(tabId, tabUrl);
        if (analysisResult.success) {
            const pageContentToAnalyze = analysisResult.content;
            // We use a generic context size limit here (e.g. 8000 chars) as we don't know each model's limit yet.
            // Or we can truncate per model inside the loop. Let's prepare the base message here.
            pageContextMessage = `User Prompt: \"${userPrompt}\"\n\nAnalyze the following content from the webpage (${tabUrl}):\n\n---\n${pageContentToAnalyze.substring(0, 16000)} \n---`;

            // Visual Analysis: Capture screenshot ONCE
            try {
                screenshotDataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 80 });
            } catch (e) {
                console.warn("Failed to capture screenshot for visual analysis:", e);
            }
        } else {
            console.warn("Council Session: Failed to analyze page content:", analysisResult.error);
            // Fallback to normal prompt if analysis fails? Or maybe append error?
            // Let's just proceed with normal prompt but warn.
        }
    }

    // 2. Fetch Responses from Council Members
    const memberPromises = councilMembers.map(async (memberId) => {
        const model = allModels.find(m => m.id === memberId);
        if (!model) return { modelName: 'Unknown', text: 'Error: Model not found' };

        // Construct messages for member
        let messages = [];
        let systemPromptContent = model.systemPrompt || "You are a helpful assistant.";

        if (pageContextMessage) {
            // Use page context message
            // Truncate if needed based on model context size? 
            // For simplicity, we used a safe 16000 chars above.

            if (screenshotDataUrl && model.visionSupport) {
                const userContent = [
                    { type: "text", text: pageContextMessage }
                ];

                if (model.serverEndpoint.includes('anthropic')) {
                    const base64Data = screenshotDataUrl.split(',')[1];
                    userContent.push({
                        type: "image",
                        source: {
                            type: "base64",
                            media_type: "image/jpeg",
                            data: base64Data
                        }
                    });
                } else {
                    userContent.push({
                        type: "image_url",
                        image_url: {
                            url: screenshotDataUrl
                        }
                    });
                }
                messages = [
                    { role: "system", content: systemPromptContent },
                    { role: "user", content: userContent }
                ];
            } else {
                messages = [
                    { role: "system", content: systemPromptContent },
                    { role: "user", content: pageContextMessage }
                ];
            }
        } else {
            // Standard prompt
            messages = [
                { role: "system", content: systemPromptContent },
                { role: "user", content: userPrompt }
            ];
        }

        const startTime = Date.now();
        try {
            const response = await makeApiCall(model, messages, enableWebSearch, enableWebScraping);

            let text = '';
            let completionTokens = 0; // Estimate

            if (response.success) {
                if (response.streaming) {
                    text = await consumeStream(response.stream);
                } else {
                    text = response.data;
                }
                completionTokens = Math.ceil(text.length / 4); // Rough estimate
            } else {
                text = `Error: ${response.error}`;
            }

            // Log Activity for Member
            const endTime = Date.now();
            const durationInSeconds = (endTime - startTime) / 1000;
            const promptTokens = Math.ceil(JSON.stringify(messages).length / 4); // Rough estimate

            let cost = 0;
            if (model.promptTokenCost && model.completionTokenCost) {
                const promptCost = (promptTokens / 1000000) * model.promptTokenCost;
                const completionCost = (completionTokens / 1000000) * model.completionTokenCost;
                cost = promptCost + completionCost;
            }

            // Add web search/scraping costs if used (though makeApiCall might not have triggered them if we didn't pass flags? 
            // Wait, we passed enableWebSearch/Scraping to makeApiCall.
            // makeApiCall handles rate limits but doesn't log cost unless it's a stream handled by handleStreamChunk.
            // Since we consume stream manually, we must log here.
            // Note: makeApiCall might have triggered web search.
            let webSearchCost = 0;
            let webScrapingCost = 0;
            if (enableWebSearch && model.webSearchSupport) {
                webSearchCost = (model.webSearchPrice !== undefined && model.webSearchPrice !== null ? model.webSearchPrice : 10) / 1000;
                cost += webSearchCost;
            }
            if (enableWebScraping && model.webScrapingSupport) {
                webScrapingCost = (model.webScrapingPrice !== undefined && model.webScrapingPrice !== null ? model.webScrapingPrice : 10) / 1000;
                cost += webScrapingCost;
            }

            const logData = {
                timestamp: new Date(startTime).toISOString(),
                modelId: model.id,
                promptTokens: promptTokens,
                completionTokens: completionTokens,
                cost: cost,
                speed: durationInSeconds > 0 ? completionTokens / durationInSeconds : 0,
                finishReason: 'council_member',
                webSearchUsed: enableWebSearch && model.webSearchSupport,
                webScrapingUsed: enableWebScraping && model.webScrapingSupport,
                webSearchCost: webSearchCost,
                webScrapingCost: webScrapingCost
            };
            await logApiCall(logData);

            return { modelName: model.label, text: text };

        } catch (e) {
            return { modelName: model.label, text: `Error: ${e.message}` };
        }
    });

    // Wait for all members
    const memberResults = await Promise.all(memberPromises);

    // 2. Prepare Synthesis Context and UI Display
    let synthesisContext = `The user asked: "${userPrompt}"\n\nHere are the responses from the Council Members:\n\n`;
    let memberDisplayMarkdown = ""; // This will be prepended to the stream

    memberResults.forEach(res => {
        synthesisContext += `--- Member: ${res.modelName} ---\n${res.text}\n\n`;
        // Use collapsible details for clean UI
        memberDisplayMarkdown += `<details><summary><strong>${res.modelName}</strong></summary>\n\n${res.text}\n\n</details>\n\n`;
    });

    synthesisContext += "As the Chairman, please synthesize these responses into a single, comprehensive answer. Highlight agreements, disagreements, and unique insights. Conclude with your own final recommendation.";

    // 3. Call Chairman for Synthesis
    const chairmanModel = allModels.find(m => m.id === councilChairman);
    if (!chairmanModel) {
        return { success: false, error: "Chairman model not found" };
    }

    const chairmanMessages = [
        { role: "system", content: "You are the Chairman of an AI Council. Your goal is to synthesize answers from multiple models into a cohesive, comprehensive response." },
        { role: "user", content: synthesisContext }
    ];

    const chairmanResponse = await makeApiCall(chairmanModel, chairmanMessages, enableWebSearch, enableWebScraping);

    if (chairmanResponse.success) {
        if (chairmanResponse.streaming) {
            // Return stream with initial content (member responses)
            return {
                success: true,
                streaming: true,
                stream: {
                    reader: chairmanResponse.stream.reader,
                    decoder: chairmanResponse.stream.decoder,
                    initialContent: memberDisplayMarkdown + "### Council Synthesis\n\n"
                }
            };
        } else {
            // Return combined text
            return {
                success: true,
                data: memberDisplayMarkdown + "### Council Synthesis\n\n" + chairmanResponse.data
            };
        }
    }

    return chairmanResponse;
}
