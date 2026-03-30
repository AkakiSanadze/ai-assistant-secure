import { getCryptoUtils } from './crypto-manager.js';

// Retry configuration
const MAX_RETRIES = 10;
const INITIAL_BACKOFF_MS = 1000;

async function makeApiCall(modelConfig, messages, enableWebSearch, enableWebScraping) {
    const cryptoUtils = await getCryptoUtils();

    if (!cryptoUtils) {
        console.error('[API_HANDLER] Master password not set for this session');
        return { success: false, error: 'Master password not set for this session. Please set it in the chat window.' };
    }

    let decryptedApiKey;
    try {
        decryptedApiKey = await cryptoUtils.decryptApiKey(modelConfig.apiKey);
    } catch (error) {
        console.error('[API_HANDLER] Failed to decrypt API key:', error);
        // Reset cryptoUtils to force re-initialization
        import('./crypto-manager.js').then(({ cryptoUtils: cu, sessionMasterPassword: sp }) => {
            cu = null;
            sp = null;
        });
        return { success: false, error: 'API key decryption failed. The master password may be incorrect. Please try again.' };
    }

    const apiRequestBody = {
        model: modelConfig.modelRequestName,
        messages: messages,
        stream: true
    };

    if (enableWebSearch && modelConfig.webSearchSupport) {
        if (modelConfig.serverEndpoint.includes('openrouter.ai')) {
            apiRequestBody.web_search = {};
        } else if (modelConfig.serverEndpoint.includes('venice.ai')) {
            apiRequestBody.venice_parameters = { ...apiRequestBody.venice_parameters, enable_web_search: "on" };
        } else {
            apiRequestBody.tools = [{ type: 'internet_search' }];
        }
    }

    if (enableWebScraping && modelConfig.webScrapingSupport) {
        if (modelConfig.serverEndpoint.includes('venice.ai')) {
            apiRequestBody.venice_parameters = { ...apiRequestBody.venice_parameters, enable_web_scraping: true };
        }
    }

    // Add optional parameters if they are defined
    if (modelConfig.temperature !== undefined && modelConfig.temperature !== null && modelConfig.temperature !== '') {
        apiRequestBody.temperature = modelConfig.temperature;
    }
    if (modelConfig.topP !== undefined && modelConfig.topP !== null && modelConfig.topP !== '') {
        apiRequestBody.top_p = modelConfig.topP;
    }
    if (modelConfig.topK !== undefined && modelConfig.topK !== null && modelConfig.topK !== '') {
        apiRequestBody.top_k = modelConfig.topK;
    }

    let lastError = null;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        try {
            console.log('[DEBUG_API] Making API call to:', modelConfig.serverEndpoint, 'model:', modelConfig.modelRequestName);
            const response = await fetch(modelConfig.serverEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${decryptedApiKey}`
                },
                body: JSON.stringify(apiRequestBody)
            });
            console.log('[DEBUG_API] Response status:', response.status, 'content-type:', response.headers.get('content-type'));

            if (response.ok) {
                try {
                    if (apiRequestBody.stream) {
                        return await handleStreamingResponse(response);
                    } else {
                        const responseData = await response.json();
                        const assistantReply = responseData.choices?.[0]?.message?.content?.trim() || 'No content in response.';
                        return { success: true, data: assistantReply };
                    }
                } catch (parseError) {
                    console.error('[API_HANDLER] Failed to parse successful response:', parseError);
                    return { success: false, error: 'Failed to parse API response. Please try again.' };
                }
            }

            // Handle non-successful HTTP responses
            lastError = `API request failed: ${response.status} ${response.statusText}`;
            const isRetryable = response.status === 429 || (response.status >= 500 && response.status <= 599);

            if (isRetryable) {
                const delay = INITIAL_BACKOFF_MS * Math.pow(2, attempt);
                const jitter = delay * 0.2 * Math.random();
                const waitTime = delay + jitter;

                console.warn(`[API_HANDLER] Attempt ${attempt + 1} failed with status ${response.status}. Retrying in ${waitTime.toFixed(0)}ms...`);
                // Notify frontend of the retry attempt
                chrome.runtime.sendMessage({
                    type: 'SHOW_RETRY_NOTICE',
                    payload: {
                        attempt: attempt + 1,
                        maxRetries: MAX_RETRIES,
                        waitTime: waitTime.toFixed(0)
                    }
                }).catch(e => console.warn("[API_HANDLER] Could not send retry notice to frontend", e));

                await new Promise(resolve => setTimeout(resolve, waitTime));
                continue; // Move to next attempt
            } else {
                // For non-retryable client errors (4xx), fail immediately
                try {
                    const errorData = await response.json();
                    if (errorData && errorData.error && errorData.error.message) {
                        lastError += `. ${errorData.error.message}`;
                    }
                } catch (e) {
                    console.warn('[API_HANDLER] Failed to parse error response body:', e);
                }
                console.error(`[API_HANDLER] Non-retryable error: ${lastError}`);
                return { success: false, error: lastError };
            }

        } catch (error) {
            lastError = error.message || 'Network error.';
            console.error(`[API_HANDLER] Attempt ${attempt + 1} failed with network error: ${lastError}`);
            if (attempt + 1 < MAX_RETRIES) {
                const delay = INITIAL_BACKOFF_MS * Math.pow(2, attempt);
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
                }).catch(e => console.warn("[API_HANDLER] Could not send retry notice to frontend", e));

                await new Promise(resolve => setTimeout(resolve, waitTime));
            } else {
                console.error(`[API_HANDLER] Network error after ${MAX_RETRIES} attempts: ${lastError}`);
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

    // The venice.ai endpoint uses a different streaming format that needs to be parsed.
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
        console.log('[DEBUG_VENICE] Detected venice.ai event-stream. Attaching debugger...');

        const transformedStream = new ReadableStream({
            async start(controller) {
                let buffer = '';
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) {
                        console.log('[DEBUG_VENICE] Stream finished. Final state - thinkingStarted:', controller.thinkingStarted, 'thinkingEnded:', controller.thinkingEnded);
                        // If thinking was started but not ended, close it now
                        if (controller.thinkingStarted && !controller.thinkingEnded) {
                            console.log('[DEBUG_VENICE] Auto-closing thinking tag at end of stream');
                            const closeTag = 'data: {"choices":[{"delta":{"content":"</think>"}}]}\n\n';
                            controller.enqueue(new TextEncoder().encode(closeTag));
                            controller.thinkingEnded = true;
                        }
                        controller.close();
                        break;
                    }
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop(); // Keep incomplete line

                    for (const line of lines) {
                        if (line.trim() === '') continue;

                        // Log the raw line
                        console.log(`[DEBUG_VENICE_RAW_LINE] ${line}`);

                        if (line.startsWith('data: ')) {
                            const data = line.substring(6).trim();
                            if (data === '[DONE]') {
                                console.log('[DEBUG_VENICE] Received [DONE]');
                                // If thinking was started but not ended, close it before [DONE]
                                if (controller.thinkingStarted && !controller.thinkingEnded) {
                                    console.log('[DEBUG_VENICE] Auto-closing thinking tag before [DONE]');
                                    const closeTag = 'data: {"choices":[{"delta":{"content":"</think>"}}]}\n\n';
                                    controller.enqueue(new TextEncoder().encode(closeTag));
                                    controller.thinkingEnded = true;
                                }
                                controller.enqueue(new TextEncoder().encode(line + '\n\n'));
                                continue;
                            }
                            try {
                                const parsed = JSON.parse(data);
                                // Log the parsed data
                                console.log('[DEBUG_VENICE_PARSED_DATA]', parsed);

                                if (parsed.choices && parsed.choices[0] && parsed.choices[0].delta) {
                                    const delta = parsed.choices[0].delta;

                                    // Log delta for debugging
                                    console.log('[DEBUG_DEEPSEEK_DELTA]', delta);
                                    console.log('[DEBUG_DEEPSEEK_STATE]', {thinkingStarted: controller.thinkingStarted, thinkingEnded: controller.thinkingEnded});

                                    // Handle reasoning content (Venice/Deepseek)
                                    if (delta.reasoning_content) {
                                        console.log('[DEBUG_DEEPSEEK] Received reasoning_content, thinkingStarted:', controller.thinkingStarted);
                                        if (!controller.thinkingStarted) {
                                            delta.reasoning_content = '<think>' + delta.reasoning_content;
                                            controller.thinkingStarted = true;
                                        }
                                    } else if (delta.content) {
                                        console.log('[DEBUG_DEEPSEEK] Received content, thinkingStarted:', controller.thinkingStarted, 'thinkingEnded:', controller.thinkingEnded);
                                        if (controller.thinkingStarted && !controller.thinkingEnded) {
                                            delta.content = '</think>' + delta.content;
                                            controller.thinkingEnded = true;
                                        }
                                    } else {
                                        console.log('[DEBUG_DEEPSEEK] Received delta with neither reasoning_content nor content');
                                    }
                                }

                                const originalLine = 'data: ' + JSON.stringify(parsed) + '\n\n';
                                controller.enqueue(new TextEncoder().encode(originalLine));

                            } catch (e) {
                                console.error('[DEBUG_VENICE] Failed to parse line data:', data, e);
                                // enqueue the original line if parsing fails
                                controller.enqueue(new TextEncoder().encode(line + '\n\n'));
                            }
                        } else {
                            console.log(`[DEBUG_VENICE_NON_DATA_LINE] ${line}`);
                            // Pass through non-data lines as well
                            controller.enqueue(new TextEncoder().encode(line + '\n\n'));
                        }
                    }
                }
            }
        });

        return {
            success: true,
            streaming: true,
            stream: {
                reader: transformedStream.getReader(),
                decoder: new TextDecoder("utf-8")
            }
        };

    } else {
        // Fallback for non-event-stream responses
        console.log('[DEBUG_FALLBACK] Using fallback streaming, content-type:', response.headers.get('content-type'));
        return {
            success: true,
            streaming: true,
            stream: { reader, decoder }
        };
    }
}

async function handleSendChatMessage(payload) {
    const { modelId, userPrompt, shouldAnalyzePageContent, tabId, tabUrl, conversationHistory, enableWebSearch, enableWebScraping } = payload;

    console.log('[BACKGROUND_SCRIPT] handleSendChatMessage received payload:', payload);

    if (!modelId || !userPrompt) {
        console.error('[BACKGROUND_SCRIPT] Missing modelId or userPrompt');
        return { success: false, error: 'Missing modelId or userPrompt in payload' };
    }

    const storageResult = await chrome.storage.local.get(['models', 'enableSuggestedQuestions']);
    const allModels = storageResult.models || [];
    console.log('[BACKGROUND_SCRIPT] All models from local storage:', allModels);
    console.log(`[BACKGROUND_SCRIPT] Searching for modelId: ${modelId}`);

    const selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel) {
        console.error(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found.`);
        return { success: false, error: `Model with ID ${modelId} not found.` };
    }

    if (!selectedModel.serverEndpoint || !selectedModel.apiKey) {
        return { success: false, error: `Model configuration incomplete for ${selectedModel.label}. Missing endpoint or API key.` };
    }

    let messagesForAPI = [];
    let systemPromptContent = selectedModel.systemPrompt || "You are a helpful assistant.";
    // Add instruction for Markdown response to the system prompt
    systemPromptContent += "\n\nPlease format your entire response strictly in Markdown.";

    if (storageResult.enableSuggestedQuestions !== false) {
        systemPromptContent += "\n\nAfter providing your main response, suggest up to three relevant follow-up questions a user might ask. Format these questions as a JSON object on a single line, prefixed with \"---FOLLOW_UP_QUESTIONS---\". Example:\n---FOLLOW_UP_QUESTIONS---\n{\"questions\": [\"What is the capital of France?\", \"How tall is the Eiffel Tower?\"]}";
    }

    // Add think instruction if the model supports it
    console.log('[DEBUG_THINK] Model thinkSupport:', selectedModel.thinkSupport, 'modelRequestName:', selectedModel.modelRequestName);
    if (selectedModel.thinkSupport) {
        console.log('[DEBUG_THINK] Adding thinking instructions for model:', selectedModel.label);
        // Standardize on <think> tags for all reasoning models
        systemPromptContent += `

If you need to think through a complex problem, please do so by wrapping your thinking process with <think> and </think> tags. You may use plain text inside the tags.

CRITICAL: Any introductory remarks, status updates, or plans about what you are about to do (e.g., "Processing the themes...", "I will now translate...") MUST be placed OUTSIDE and BEFORE the <think> tags. The <think> tags should only contain your internal technical reasoning.`;

        // Add model-specific instructions for Qwen
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("qwen")) {
            systemPromptContent += "\n\nSpecifically for Qwen models: You can also use Thought: ... or <answer>final answer</answer> format for your thinking process if the standard format doesn't work.";
        }

        // Add standardized instructions for Deepseek
        if (selectedModel.modelRequestName && selectedModel.modelRequestName.toLowerCase().includes("deepseek")) {
            console.log('[DEBUG_THINK] Adding DeepSeek specific instructions');
            systemPromptContent += "\n\nCRITICAL INSTRUCTION: Please output your entire thought process, step-by-step, inside <think> XML tags. After the closing </think> tag, write the final answer. Example: <think>The user wants the capital of France. I know this is Paris.</think>The capital of France is Paris.";
        }
    }

    if (shouldAnalyzePageContent) {
        if (!tabId || !tabUrl) {
            return { success: false, error: 'A valid tab is required for page analysis.' };
        }

        let pageContentToAnalyze = null;
        const isYouTubeVideoPage = tabUrl.includes("youtube.com/watch");

        if (isYouTubeVideoPage) {
            console.log("ANALYZE_PAGE: YouTube video page detected. Attempting transcript extraction.");
            try {
                const injectionResults = await chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    files: ['youtube_transcript_extractor.js']
                });
                if (injectionResults && injectionResults[0] && injectionResults[0].result) {
                    pageContentToAnalyze = injectionResults[0].result;
                    if (pageContentToAnalyze) {
                        console.log("ANALYZE_PAGE: Successfully extracted YouTube transcript.");
                    } else {
                        console.warn("ANALYZE_PAGE: Transcript extractor returned null or empty.");
                    }
                }
            } catch (injectionError) {
                console.error("ANALYZE_PAGE: Error injecting/executing YouTube transcript extractor:", injectionError);
            }
        }

        if (!pageContentToAnalyze) { // Fallback or if not YouTube
            if (!tabUrl.startsWith('http:') && !tabUrl.startsWith('https://')) {
                console.warn(`ANALYZE_PAGE: Attempted to access a restricted URL: ${tabUrl}`);
                return { success: false, error: 'Cannot analyze content from this page. Extension cannot access chrome://, file://, or other restricted URLs.' };
            }
            console.log(isYouTubeVideoPage ? "ANALYZE_PAGE: Falling back to body text for YouTube page." : "ANALYZE_PAGE: Extracting body text for page.");
            try {
                const results = await chrome.scripting.executeScript({
                    target: { tabId: tabId },
                    func: () => document.body.innerText
                });
                if (results && results[0] && results[0].result) {
                    pageContentToAnalyze = results[0].result;
                }
            } catch (scriptError) {
                console.error("ANALYZE_PAGE: Error extracting document.body.innerText:", scriptError);
            }
        }

        if (!pageContentToAnalyze || pageContentToAnalyze.trim().length === 0) {
            return { success: false, error: 'Extracted page content is empty or could not be read.' };
        }

        // Construct messages for page analysis: System Prompt, then User Prompt with page content
        messagesForAPI.push({ role: "system", content: systemPromptContent });
        const combinedUserMessage = `User Prompt: \"${userPrompt}\"\n\nAnalyze the following content from the webpage (${tabUrl}):\n\n---\n${pageContentToAnalyze.substring(0, (selectedModel.contextSize || 4000) * 2)} \n---`; // Limiting content length and clearly delineating
        messagesForAPI.push({ role: "user", content: combinedUserMessage });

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

    const apiResponse = await makeApiCall(selectedModel, messagesForAPI, enableWebSearch, enableWebScraping);

    // If it's a streaming response, we need to include streaming: true in the response
    if (apiResponse.success && apiResponse.streaming) {
        // Return streaming info to the caller
        return {
            success: true,
            streaming: true,
            stream: apiResponse.stream // Make sure to pass the stream object
        };
    }

    // Return regular response for non-streaming
    return apiResponse;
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

    const storageResult = await chrome.storage.local.get('models');
    const allModels = storageResult.models || [];
    console.log('[BACKGROUND_SCRIPT] All models from local storage (for regen):', allModels);
    console.log(`[BACKGROUND_SCRIPT] Searching for modelId (for regen): ${modelId}`);

    const selectedModel = allModels.find(m => m.id === modelId);

    if (!selectedModel) {
        console.error(`[BACKGROUND_SCRIPT] Model with ID ${modelId} not found for regeneration.`);
        return { success: false, error: `Model with ID ${modelId} not found for regeneration.` };
    }

    if (!selectedModel.serverEndpoint || !selectedModel.apiKey) {
        return { success: false, error: `Model configuration incomplete for ${selectedModel.label} during regeneration. Missing endpoint or API key.` };
    }

    console.log(`[BACKGROUND_SCRIPT] Regenerating response for model: ${selectedModel.label}, User Prompt: \"${originalUserPrompt.substring(0, 50)}...\"`);

    let messagesForAPI = [];
    let systemPromptContent = selectedModel.systemPrompt || "You are a helpful assistant.";
    systemPromptContent += "\n\nPlease format your entire response strictly in Markdown.\n\nAfter providing your main response, suggest up to three relevant follow-up questions a user might ask. Format these questions as a JSON object on a single line, prefixed with \"---FOLLOW_UP_QUESTIONS---\". Example:\n---FOLLOW_UP_QUESTIONS---\n{\"questions\": [\"What is the capital of France?\", \"How tall is the Eiffel Tower?\"]}";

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

    if (shouldAnalyzePageContentForRegen) {
        if (!tabIdForRegen || !tabUrlForRegen) {
            return { success: false, error: 'A valid tab is required for page analysis during regeneration.' };
        }
        // Logic for fetching page content (similar to handleSendChatMessage)
        let pageContentToAnalyze = null;
        const isYouTubeVideoPage = tabUrlForRegen.includes("youtube.com/watch");

        try {
            if (isYouTubeVideoPage) {
                // Use YouTube transcript extractor
                const injectionResults = await chrome.scripting.executeScript({
                    target: { tabId: tabIdForRegen },
                    files: ['youtube_transcript_extractor.js']
                });
                if (injectionResults && injectionResults[0] && injectionResults[0].result) {
                    pageContentToAnalyze = injectionResults[0].result;
                }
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
        messagesForAPI.push({ role: "user", content: combinedUserMessage });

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
        // Store the stream for regeneration
        const regenerationStreamId = `regen_${modelId}_${Date.now()}`;
        const { activeStreams, streamTimestamps } = await import('./stream-manager.js');
        activeStreams[regenerationStreamId] = {
            reader: apiResponse.stream.reader,
            decoder: apiResponse.stream.decoder,
            buffer: apiResponse.stream.initialContent || '', // Start buffer with initial content
            initialContent: apiResponse.stream.initialContent || '',
            initialContentSent: false,
            streamDone: false
        };
        streamTimestamps[regenerationStreamId] = {
            created: Date.now(),
            lastAccessed: Date.now()
        };

        return {
            success: true,
            streaming: true,
            regenerationStreamId: regenerationStreamId,
            initialContent: apiResponse.stream.initialContent || '' // Send initial content back immediately
        };
    }

    // Return regular response for non-streaming
    return apiResponse;
}

export { makeApiCall, handleStreamingResponse, handleSendChatMessage, handleRegenerateAssistantResponse };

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
        // Code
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

// New function for TTS generation
async function generateSpeech(modelConfig, text, voice = 'alloy', model = 'tts-1', response_format = 'mp3', speed = 1.0) {
    const cryptoUtils = await getCryptoUtils();

    if (!cryptoUtils) {
        console.error('[API_HANDLER] Master password not set for TTS');
        return { success: false, error: 'Master password not set for TTS. Please set it in the chat window.' };
    }

    let decryptedApiKey;
    try {
        decryptedApiKey = await cryptoUtils.decryptApiKey(modelConfig.apiKey);
    } catch (error) {
        console.error('[API_HANDLER] Failed to decrypt API key for TTS:', error);
        return { success: false, error: 'API key decryption failed for TTS. The master password may be incorrect.' };
    }

    const ttsEndpoint = modelConfig.serverEndpoint + '/v1/audio/speech';

    const cleanText = stripMarkdown(text);

    const requestBody = {
        model,
        input: cleanText,
        voice,
        response_format,
        speed
    };

    try {
        const response = await fetch(ttsEndpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${decryptedApiKey}`
            },
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            const errorData = await response.json();
            console.error('[API_HANDLER] TTS API error:', response.status, errorData);
            throw new Error(`TTS API error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
        }

        const audioBlob = await response.blob();
        if (audioBlob.size === 0) {
            console.error('[API_HANDLER] Empty audio blob received for text:', cleanText);
            return { success: false, error: 'Empty audio blob from TTS API' };
        }
        return { success: true, audioBlob };
    } catch (error) {
        console.error('[API_HANDLER] TTS request failed:', error);
        return { success: false, error: error.message || 'Failed to generate speech' };
    }
}