import { MessageType } from './constants.js';
import { handleSendChatMessage, handleRegenerateAssistantResponse, generateSpeech } from './api-handler.js';
import { handleStopStreaming, handleStartStreaming, handleStreamChunk, handleRegenerationChunk } from './stream-manager.js';
import { saveChatHistory } from './storage-utils.js';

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
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    try {
                        if (chrome.runtime.lastError) {
                            console.error("Error querying for active tab to close side panel:", chrome.runtime.lastError.message);
                            sendResponse({ success: false, error: chrome.runtime.lastError.message });
                            return;
                        }
                        if (tabs && tabs.length > 0 && tabs[0].id) {
                            const activeTabId = tabs[0].id;
                            chrome.sidePanel.setOptions({
                                tabId: activeTabId,
                                enabled: false
                            }, () => {
                                if (chrome.runtime.lastError) {
                                    console.error(`Error disabling side panel for tab ${activeTabId}:`, chrome.runtime.lastError.message);
                                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                                } else {
                                    sendResponse({ success: true, message: `Side panel should be closed for tab ${activeTabId}` });
                                }
                            });
                        } else {
                            sendResponse({ success: false, error: "No active tab found." });
                        }
                    } catch (error) {
                        console.error('[BACKGROUND_SCRIPT] Unexpected error in CLOSE_SIDE_PANEL:', error);
                        sendResponse({ success: false, error: 'Unexpected error closing side panel' });
                    }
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
                }).catch(() => {});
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
                handleStreamChunk(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in FETCH_NEXT_STREAM_CHUNK:', error);
                        sendResponse({ success: false, error: error.message || 'Error fetching stream chunk' });
                    });
                return true;

            case MessageType.START_STREAMING:
                handleStartStreaming(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in START_STREAMING handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error starting stream' });
                    });
                return true;

            case MessageType.STOP_STREAMING:
                handleStopStreaming(message.payload)
                    .then(sendResponse)
                    .catch(error => {
                        console.error('[BACKGROUND_SCRIPT] Error in STOP_STREAMING handler:', error);
                        sendResponse({ success: false, error: error.message || 'Unknown error stopping stream' });
                    });
                return true;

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

            case 'GENERATE_TTS':
                const { modelId: ttsModelId, text, voice } = message.payload;
                console.log('[MESSAGE_HANDLER] GENERATE_TTS received. ModelId:', ttsModelId, 'Text length:', text.length, 'Voice:', voice);
                chrome.storage.local.get('ttsModels', async (data) => {
                    const ttsModels = data.ttsModels || [];
                    const model = ttsModels.find(m => m.id === ttsModelId);
                    if (!model) {
                        console.error('[MESSAGE_HANDLER] TTS Model not found for id:', ttsModelId);
                        sendResponse({ success: false, error: 'TTS Model not found' });
                        return;
                    }
                    console.log('[MESSAGE_HANDLER] Found TTS model:', model);
                    const ttsResult = await generateSpeech(model, text, voice, model.model, model.responseFormat, model.speed);
                    console.log('[MESSAGE_HANDLER] TTS result:', ttsResult.success ? 'Success' : 'Failed', ttsResult.error || '');
                    if (ttsResult.success) {
                        const arrayBuffer = await ttsResult.audioBlob.arrayBuffer();
                        console.log('[MESSAGE_HANDLER] ArrayBuffer length:', arrayBuffer.byteLength);
                        sendResponse({ success: true, audio: arrayBuffer, contentType: ttsResult.audioBlob.type });
                    } else {
                        sendResponse({ success: false, error: ttsResult.error });
                    }
                });
                return true;

            default:
                sendResponse({ success: false, error: 'Unknown message type' });
                break;
        }
    } catch (error) {
        console.error('[BACKGROUND_SCRIPT] Unexpected error in message listener:', error);
        sendResponse({ success: false, error: 'Unexpected error processing message' });
    }
});

export {};