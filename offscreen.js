console.log('[OFFSCREEN] Offscreen document loaded');

const offscreenNanoSessions = {};

// Listen for messages from the background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('[OFFSCREEN] Received message:', message.type);

    if (message.type === 'EXTRACT_PDF_TEXT') {
        console.log('[OFFSCREEN] Starting PDF text extraction, data length:', message.data?.length);

        extractPdfText(message.data)
            .then(result => {
                console.log('[OFFSCREEN] Extraction complete, success:', result.success);
                sendResponse(result);
            })
            .catch(error => {
                console.error('[OFFSCREEN] Extraction failed:', error);
                sendResponse({ success: false, error: error.message || error.toString() });
            });

        return true; // Keep the message channel open for async response
    }

    if (message.type === 'CHECK_PROMPT_API_AVAILABILITY') {
        getOffscreenPromptAvailability()
            .then(availability => sendResponse({ success: true, availability }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }

    if (message.type === 'START_OFFSCREEN_NANO_STREAM') {
        startOffscreenNanoStream(message.payload)
            .then(res => sendResponse(res))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (message.type === 'STOP_OFFSCREEN_NANO_STREAM') {
        const { streamId } = message.payload || {};
        if (offscreenNanoSessions[streamId]) {
            try { offscreenNanoSessions[streamId].destroy?.(); } catch (_) {}
            delete offscreenNanoSessions[streamId];
        }
        sendResponse({ success: true });
        return true;
    }

    return false;
});

async function getOffscreenPromptAvailability() {
    try {
        if (typeof window.LanguageModel !== 'undefined') {
            return await window.LanguageModel.availability();
        }
        if (typeof window.ai?.languageModel !== 'undefined') {
            if (typeof window.ai.languageModel.capabilities === 'function') {
                const caps = await window.ai.languageModel.capabilities();
                return caps.available;
            }
            if (typeof window.ai.languageModel.availability === 'function') {
                return await window.ai.languageModel.availability();
            }
        }
    } catch (e) {
        console.warn('[OFFSCREEN] Error checking Prompt API availability:', e);
    }
    return 'unavailable';
}

async function startOffscreenNanoStream({ streamId, prompt, systemPrompt }) {
    const availability = await getOffscreenPromptAvailability();
    if (availability === 'no' || availability === 'unavailable') {
        throw new Error('Gemini Nano unavailable in browser');
    }

    const sessionOptions = {
        initialPrompts: [{ role: 'system', content: systemPrompt }],
        systemPrompt: systemPrompt,
        expectedInputs: [{ type: 'text' }],
        expectedOutputs: [{ type: 'text', languages: ['en'] }],
        monitor(m) {
            m.addEventListener('downloadprogress', (e) => {
                const percent = Math.round((e.loaded / e.total) * 100);
                chrome.runtime.sendMessage({
                    type: 'GEMINI_NANO_DOWNLOAD_PROGRESS',
                    payload: { streamId, loaded: e.loaded, total: e.total, percent }
                }).catch(() => {});
            });
        }
    };

    let session;
    try {
        if (typeof window.LanguageModel !== 'undefined') {
            session = await window.LanguageModel.create(sessionOptions);
        } else if (typeof window.ai?.languageModel !== 'undefined') {
            session = await window.ai.languageModel.create(sessionOptions);
        } else {
            throw new Error('Prompt API not found in window');
        }
    } catch (e) {
        // Fallback without initialPrompts if that was rejected
        if (typeof window.LanguageModel !== 'undefined') {
            session = await window.LanguageModel.create({ systemPrompt: systemPrompt });
        } else if (typeof window.ai?.languageModel !== 'undefined') {
            session = await window.ai.languageModel.create({ systemPrompt: systemPrompt });
        } else {
            throw e;
        }
    }

    offscreenNanoSessions[streamId] = session;

    (async () => {
        try {
            let stream = null;
            try {
                if (typeof session.promptStreaming === 'function') {
                    stream = session.promptStreaming(prompt);
                }
            } catch (_) {}

            let previousText = '';

            if (stream && typeof stream.getReader === 'function') {
                const reader = stream.getReader();
                while (true) {
                    if (!offscreenNanoSessions[streamId]) break;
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
                    if (delta) {
                        chrome.runtime.sendMessage({
                            type: 'OFFSCREEN_NANO_DELTA',
                            payload: { streamId, delta }
                        }).catch(() => {});
                    }
                }
            } else if (stream) {
                for await (const chunk of stream) {
                    if (!offscreenNanoSessions[streamId]) break;
                    let delta = '';
                    if (chunk.startsWith(previousText)) {
                        delta = chunk.slice(previousText.length);
                        previousText = chunk;
                    } else {
                        delta = chunk;
                        previousText += chunk;
                    }
                    if (delta) {
                        chrome.runtime.sendMessage({
                            type: 'OFFSCREEN_NANO_DELTA',
                            payload: { streamId, delta }
                        }).catch(() => {});
                    }
                }
            } else {
                const res = await session.prompt(prompt);
                if (res) {
                    chrome.runtime.sendMessage({
                        type: 'OFFSCREEN_NANO_DELTA',
                        payload: { streamId, delta: res }
                    }).catch(() => {});
                }
            }
            chrome.runtime.sendMessage({
                type: 'OFFSCREEN_NANO_DONE',
                payload: { streamId }
            }).catch(() => {});
        } catch (err) {
            chrome.runtime.sendMessage({
                type: 'OFFSCREEN_NANO_ERROR',
                payload: { streamId, error: err.message || 'Offscreen generation error' }
            }).catch(() => {});
        } finally {
            try { session.destroy?.(); } catch (_) {}
            delete offscreenNanoSessions[streamId];
        }
    })();

    return { success: true };
}

async function extractPdfText(data) {
    try {
        // Set worker source
        pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.min.js');

        // Ensure data is Uint8Array
        const uint8Array = new Uint8Array(data);

        const loadingTask = pdfjsLib.getDocument({ data: uint8Array });
        const pdf = await loadingTask.promise;

        let fullText = '';
        const maxPages = 50; // Limit pages to prevent memory issues
        const numPages = Math.min(pdf.numPages, maxPages);

        for (let i = 1; i <= numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(item => item.str).join(' ');
            fullText += `--- Page ${i} ---\n${pageText}\n\n`;
        }

        if (pdf.numPages > maxPages) {
            fullText += `\n[...PDF truncated after ${maxPages} pages...]`;
        }

        return { success: true, text: fullText };
    } catch (error) {
        console.error('Error extracting PDF text in offscreen document:', error);
        return {
            success: false,
            error: error.message || error.toString() || 'Unknown error in offscreen doc'
        };
    }
}
