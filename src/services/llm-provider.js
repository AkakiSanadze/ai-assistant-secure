/**
 * Unified LLM Provider Service (ES Module)
 * Connects to any OpenAI-compatible API, Venice, Anthropic, OpenRouter, and Ollama.
 * Supports streaming, DeepSeek/Venice reasoning extraction, and resilient backoff retries.
 */

import { getCryptoUtils, lockCryptoSession } from '../core/crypto.js';

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 10000;

/**
 * Execute an LLM API request (streaming or non-streaming).
 * @param {object} modelConfig - Configuration for the selected model
 * @param {Array<{role: string, content: string}>} messages - Conversation history
 * @param {object} [options={}] - Optional overrides (stream, webSearch, etc.)
 * @returns {Promise<{success: boolean, streaming?: boolean, stream?: object, data?: string, error?: string}>}
 */
export async function callLlmApi(modelConfig, messages, options = {}) {
    const cryptoUtils = await getCryptoUtils();
    if (!cryptoUtils) {
        return { 
            success: false, 
            error: 'Master password not set for this session. Please enter your password in the chat window to unlock API keys.' 
        };
    }

    let decryptedApiKey;
    try {
        decryptedApiKey = await cryptoUtils.decryptApiKey(modelConfig.apiKey);
    } catch (err) {
        console.error('[LLM_PROVIDER] Decryption failed:', err);
        await lockCryptoSession();
        return { 
            success: false, 
            error: 'API key decryption failed. The master password may be incorrect. Please try again.',
            authError: true
        };
    }

    const isStreaming = options.stream !== false; // default true

    // Adapt messages for Gemma (which forbids 'system' role in its tokenizer chat template)
    let processedMessages = messages;
    const modelName = (modelConfig?.modelRequestName || modelConfig?.id || '').toLowerCase();
    if (modelName.includes('gemma') && Array.isArray(messages)) {
        let systemPromptText = '';
        const nonSystem = [];
        for (const msg of messages) {
            if (msg.role === 'system') {
                const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
                systemPromptText += (systemPromptText ? '\n\n' : '') + text;
            } else {
                nonSystem.push({ ...msg });
            }
        }
        if (systemPromptText) {
            if (nonSystem.length > 0 && nonSystem[0].role === 'user') {
                if (typeof nonSystem[0].content === 'string') {
                    nonSystem[0].content = `${systemPromptText}\n\n${nonSystem[0].content}`;
                } else if (Array.isArray(nonSystem[0].content)) {
                    nonSystem[0].content = [{ type: 'text', text: `${systemPromptText}\n\n` }, ...nonSystem[0].content];
                }
            } else {
                nonSystem.unshift({ role: 'user', content: systemPromptText });
            }
        }
        processedMessages = nonSystem;
    }

    const apiRequestBody = {
        model: modelConfig.modelRequestName,
        messages: processedMessages,
        stream: isStreaming
    };

    if (modelConfig.maxCompletionTokens) {
        apiRequestBody.max_tokens = modelConfig.maxCompletionTokens;
    }

    if (modelConfig.temperature !== undefined) apiRequestBody.temperature = modelConfig.temperature;
    if (modelConfig.topP !== undefined) apiRequestBody.top_p = modelConfig.topP;
    if (modelConfig.topK !== undefined) apiRequestBody.top_k = modelConfig.topK;

    // Venice specific parameters
    if (modelConfig.serverEndpoint?.includes('venice.ai')) {
        apiRequestBody.venice_parameters = {
            include_venice_system_prompt: false,
            strip_thinking_response: false
        };
        if (options.enableWebSearch && modelConfig.webSearchSupport) {
            apiRequestBody.venice_parameters.enable_web_search = "on";
        }
        if (options.enableWebScraping && modelConfig.webScrapingSupport) {
            apiRequestBody.venice_parameters.enable_web_scraping = true;
        }
    } else if (options.enableWebSearch && modelConfig.webSearchSupport) {
        if (modelConfig.serverEndpoint?.includes('openrouter.ai')) {
            apiRequestBody.web_search = {};
        }
    }

    let lastError = null;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            const response = await fetch(modelConfig.serverEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${decryptedApiKey}`
                },
                body: JSON.stringify(apiRequestBody)
            });

            if (response.ok) {
                if (isStreaming) {
                    return await processStreamingResponse(response);
                } else {
                    const data = await response.json();
                    const reply = data.choices?.[0]?.message?.content?.trim() || 'No content returned.';
                    return { success: true, data: reply };
                }
            }

            lastError = `API Error ${response.status}: ${response.statusText}`;
            const isRetryable = response.status === 429 || (response.status >= 500 && response.status <= 599);

            if (isRetryable && attempt + 1 < MAX_RETRIES) {
                const waitTime = Math.min(INITIAL_BACKOFF_MS * Math.pow(2, attempt), MAX_BACKOFF_MS) + (Math.random() * 200);
                console.warn(`[LLM_PROVIDER] Attempt ${attempt + 1} failed (${response.status}). Retrying in ${waitTime.toFixed(0)}ms...`);
                await new Promise(r => setTimeout(r, waitTime));
                continue;
            } else {
                try {
                    const errorJson = await response.json();
                    if (errorJson?.error?.message) {
                        lastError += ` - ${errorJson.error.message}`;
                    }
                } catch (_) {}
                return { success: false, error: lastError };
            }

        } catch (err) {
            lastError = err.message || 'Network connection failed.';
            if (attempt + 1 < MAX_RETRIES) {
                const waitTime = Math.min(INITIAL_BACKOFF_MS * Math.pow(2, attempt), MAX_BACKOFF_MS);
                await new Promise(r => setTimeout(r, waitTime));
            } else {
                return { success: false, error: `Connection failed: ${lastError}` };
            }
        }
    }

    return { success: false, error: lastError || 'Max retries exceeded' };
}

/**
 * Handle streaming SSE response with reasoning content preservation (<think>...</think> tags).
 */
async function processStreamingResponse(response) {
    if (!response.body) {
        return { success: false, error: "Stream has no readable body." };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");

    // Transform stream to handle reasoning content (DeepSeek/Venice)
    const transformedStream = new ReadableStream({
        async start(controller) {
            let buffer = '';
            controller.thinkingStarted = false;
            controller.thinkingEnded = false;

            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    // If thinking tag was opened but not closed, close it gracefully
                    if (controller.thinkingStarted && !controller.thinkingEnded) {
                        const closeTag = 'data: {"choices":[{"delta":{"content":"</think>"}}]}\n\n';
                        controller.enqueue(new TextEncoder().encode(closeTag));
                        controller.thinkingEnded = true;
                    }
                    controller.close();
                    break;
                }

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop(); // Retain incomplete line

                for (const line of lines) {
                    if (!line.trim()) continue;

                    if (line.startsWith('data: ')) {
                        const data = line.substring(6).trim();
                        if (data === '[DONE]') {
                            controller.enqueue(new TextEncoder().encode(line + '\n\n'));
                            continue;
                        }

                        try {
                            const parsed = JSON.parse(data);
                            const delta = parsed.choices?.[0]?.delta;
                            if (delta) {
                                // Extract reasoning content into thinking tags
                                const reasoningText = delta.reasoning_content || delta.reasoning;
                                if (reasoningText) {
                                    if (!controller.thinkingStarted) {
                                        delta.reasoning_content = '<think>' + reasoningText;
                                        controller.thinkingStarted = true;
                                    } else {
                                        delta.reasoning_content = reasoningText;
                                    }
                                } else if (delta.content) {
                                    if (controller.thinkingStarted && !controller.thinkingEnded) {
                                        delta.content = '</think>' + delta.content;
                                        controller.thinkingEnded = true;
                                    }
                                }
                                controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(parsed)}\n\n`));
                                continue;
                            }
                        } catch (_) {
                            // Fall through and enqueue unmodified
                        }
                    }

                    controller.enqueue(new TextEncoder().encode(line + '\n\n'));
                }
            }
        }
    });

    return {
        success: true,
        streaming: true,
        stream: {
            reader: transformedStream.getReader(),
            decoder: new TextDecoder("utf-8"),
            initialContent: ''
        }
    };
}
