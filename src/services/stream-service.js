/**
 * Resilient Streaming Service (ES Module)
 * Handles active SSE streams, buffers chunks for the frontend,
 * and performs bulletproof orphan garbage collection.
 */

const STREAM_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const activeStreams = new Map();
const streamTimestamps = new Map();

/**
 * Register a newly initiated stream.
 * @param {string} streamId
 * @param {object} streamState
 */
export function registerStream(streamId, streamState) {
    activeStreams.set(streamId, {
        reader: streamState.reader,
        decoder: streamState.decoder || new TextDecoder(),
        buffer: streamState.initialContent || '',
        initialContent: streamState.initialContent || '',
        startTime: Date.now(),
        modelId: streamState.modelId,
        completionTokens: 0,
        enableWebSearch: streamState.enableWebSearch,
        enableWebScraping: streamState.enableWebScraping,
        streamDone: false,
        lastAccessed: Date.now()
    });

    streamTimestamps.set(streamId, Date.now());
}

/**
 * Retrieve stream state.
 * @param {string} streamId
 * @returns {object|null}
 */
export function getStream(streamId) {
    const stream = activeStreams.get(streamId);
    if (stream) {
        stream.lastAccessed = Date.now();
        streamTimestamps.set(streamId, Date.now());
    }
    return stream || null;
}

/**
 * Stop and cancel a stream.
 * @param {string} streamId
 */
export async function cancelStream(streamId) {
    const stream = activeStreams.get(streamId);
    if (stream) {
        try {
            if (stream.reader) {
                await stream.reader.cancel();
            }
        } catch (err) {
            console.warn(`[STREAM_SERVICE] Error cancelling reader ${streamId}:`, err);
        }
        activeStreams.delete(streamId);
        streamTimestamps.delete(streamId);
    }
}

/**
 * Periodic cleanup of orphaned streams.
 */
function cleanupOrphans() {
    const now = Date.now();
    for (const [streamId, ts] of streamTimestamps.entries()) {
        const timestamp = typeof ts === 'object' ? (ts.lastAccessed || ts.created) : ts;
        if (now - timestamp > STREAM_TIMEOUT_MS) {
            console.warn(`[STREAM_SERVICE] Removing orphaned stream: ${streamId}`);
            cancelStream(streamId);
        }
    }
}

// Start garbage collector interval
setInterval(cleanupOrphans, 60000);

export { activeStreams, streamTimestamps };
