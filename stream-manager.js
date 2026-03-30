// Storage for active streams (model ID -> stream)
const activeStreams = {};
// Track stream request timestamps for debugging
const streamTimestamps = {};

async function handleStopStreaming(payload) {
    const { streamId } = payload;
    if (!streamId) {
        return { success: false, error: 'No streamId provided to stop stream.' };
    }

    if (activeStreams[streamId]) {
        try {
            console.log(`[BACKGROUND_SCRIPT] Attempting to cancel stream for streamId: ${streamId}`);
            const reader = activeStreams[streamId].reader;
            if (reader && !reader.locked) {
                await reader.cancel();
                console.log(`[BACKGROUND_SCRIPT] Stream cancelled for streamId: ${streamId}`);
            } else {
                console.log(`[BACKGROUND_SCRIPT] Stream reader already locked or closed for streamId: ${streamId}`);
            }
        } catch (error) {
            console.warn(`[BACKGROUND_SCRIPT] Error cancelling stream for streamId ${streamId}:`, error);
            // Continue with cleanup even if cancellation fails
        } finally {
            // Always clean up the stream reference
            delete activeStreams[streamId];
            delete streamTimestamps[streamId];
        }
        return { success: true };
    } else {
        console.warn(`[BACKGROUND_SCRIPT] No active stream found to stop for streamId: ${streamId}`);
        return { success: false, error: 'No active stream found to stop.' };
    }
}

async function handleStartStreaming(payload) {
    const { streamId } = payload;

    if (activeStreams[streamId]) {
        try {
            await activeStreams[streamId].reader.cancel();
        } catch (error) {
            console.warn(`[BACKGROUND_SCRIPT] Error cancelling existing reader: ${error.message}`);
        }
        delete activeStreams[streamId];
    }

    try {
        // Import api-handler to handle the send chat message
        const { handleSendChatMessage } = await import('./api-handler.js');
        const response = await handleSendChatMessage(payload);

        if (response.success && response.streaming && response.stream) {
            activeStreams[streamId] = {
                reader: response.stream.reader,
                decoder: response.stream.decoder,
                buffer: '' // Initialize an empty buffer
            };
            return { success: true, streaming: true };
        } else {
            return response;
        }
    } catch (error) {
        return { success: false, error: error.message || 'Unknown error in stream initialization' };
    }
}

// Function to handle reading the next chunk from the stream
async function handleStreamChunk({ streamId }) {
    if (!activeStreams[streamId]) {
        return { success: false, error: 'No active stream found for this streamId', done: true };
    }

    try {
        const { reader, decoder, buffer } = activeStreams[streamId];
        const { value, done } = await reader.read();

        if (done) {
            // Process any remaining data in the buffer before closing
            let finalContent = '';
            if (activeStreams[streamId].buffer.trim().length > 0) {
                 const remainingLines = activeStreams[streamId].buffer.split('\n');
                 for (const line of remainingLines) {
                     const trimmedLine = line.trim();
                     if (trimmedLine.startsWith('data:')) {
                         const jsonStr = trimmedLine.substring(5).trim();
                         if (jsonStr !== '[DONE]') {
                             try {
                                 const parsed = JSON.parse(jsonStr);
                                 const delta = parsed.choices?.[0]?.delta?.content;
                                 if (delta) finalContent += delta;
                             } catch (e) {
                                 console.warn('[STREAM_MANAGER] Final buffer parse error:', e);
                             }
                         }
                     }
                 }
            }

            delete activeStreams[streamId];
            return { success: true, done: true, chunk: finalContent };
        }

        // Add the new data to the buffer
        const chunk = decoder.decode(value, { stream: true });
        activeStreams[streamId].buffer += chunk;

        // Process the buffer to extract complete SSE messages
        let content = '';
        let buffer_ = activeStreams[streamId].buffer;
        let newlineIndex;
        while ((newlineIndex = buffer_.indexOf('\n')) !== -1) {
            const line = buffer_.slice(0, newlineIndex).trim();
            buffer_ = buffer_.slice(newlineIndex + 1);

            if (line.startsWith('data:')) {
                const jsonStr = line.substring(5).trim();
                if (jsonStr === '[DONE]') {
                    continue;
                }
                try {
                    const parsed = JSON.parse(jsonStr);
                    const delta = parsed.choices?.[0]?.delta?.content;
                    if (delta) {
                        content += delta;
                    }
                } catch (e) {
                    console.warn('[STREAM_MANAGER] JSON parse error for line:', line, e);
                    // Ignore parsing errors and continue to next line
                }
            }
        }
        activeStreams[streamId].buffer = buffer_; // Update the buffer with remaining partial data

        return { success: true, done: false, chunk: content };
    } catch (error) {
        delete activeStreams[streamId];
        return { success: false, error: error.message, done: true };
    }
}

async function handleRegenerationChunk({ regenerationStreamId }) {
    if (!activeStreams[regenerationStreamId]) {
        return { success: false, error: 'No active regeneration stream found', done: true };
    }

    try {
        const { reader, decoder, buffer } = activeStreams[regenerationStreamId];
        const { value, done } = await reader.read();

        if (done) {
            // Clean up the stream when done
            const finalBuffer = buffer;
            delete activeStreams[regenerationStreamId];
            return { success: true, done: true, chunk: finalBuffer };
        }

        // Decode the chunk and parse it
        const chunk = decoder.decode(value, { stream: true });
        let textChunk = '';

        // Handle different streaming formats - this example is for OpenAI style
        const lines = chunk.split('\n').filter(line => line.trim() !== '');

        for (const line of lines) {
            const jsonStr = line.startsWith('data: ') ? line.slice(6) : line;
            if (jsonStr === '[DONE]') continue;

            try {
                const data = JSON.parse(jsonStr);
                if (data.choices && data.choices[0] && data.choices[0].delta && data.choices[0].delta.content) {
                    textChunk += data.choices[0].delta.content;
                }
            } catch (e) {
                console.warn('Failed to parse streaming regeneration chunk:', jsonStr);
            }
        }

        // Store the accumulated text
        activeStreams[regenerationStreamId].buffer += textChunk;

        return {
            success: true,
            done: false,
            chunk: textChunk
        };
    } catch (error) {
        console.error('Error reading from regeneration stream:', error);
        delete activeStreams[regenerationStreamId];
        return { success: false, error: error.message, done: true };
    }
}

export { activeStreams, streamTimestamps, handleStopStreaming, handleStartStreaming, handleStreamChunk, handleRegenerationChunk };