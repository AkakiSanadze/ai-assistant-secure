/**
 * config.js — Application-wide named constants.
 * Loaded as an ES module side-effect import in the service worker (background.js).
 * Eliminates magic numbers scattered throughout the codebase.
 */

const Config = {
    // ── Diagnostics ──────────────────────────────────────────────────────────────
    DEBUG: false,                       // Enable verbose service-worker debug logging

    // ── Crypto ──────────────────────────────────────────────────────────────────
    PBKDF2_ITERATIONS: 600000,

    // ── API / Retry ──────────────────────────────────────────────────────────────
    MAX_RETRIES: 4,
    INITIAL_BACKOFF_MS: 1000,
    MAX_BACKOFF_MS: 30000,      // Caps exponential backoff so users never wait >30s per attempt

    // ── Streaming ────────────────────────────────────────────────────────────────
    STREAM_TIMEOUT_MS: 5 * 60 * 1000,   // Orphaned streams cleaned up after 5 minutes

    // ── Token estimation ─────────────────────────────────────────────────────────
    ESTIMATED_CHARS_PER_TOKEN: 4,       // Rough approximation: 1 token ≈ 4 characters
    TOKENS_PER_MILLION: 1_000_000,      // Used for cost calculations

    // ── Context ──────────────────────────────────────────────────────────────────
    DEFAULT_CONTEXT_SIZE: 4000,         // Fallback when model.contextSize is not set
    CONTEXT_CHARS_MULTIPLIER: 2,        // contextSize * multiplier = max chars to send

    // ── Storage ──────────────────────────────────────────────────────────────────
    MAX_CHAT_HISTORY: 100,              // Maximum number of saved chats
    MAX_LOG_ENTRIES: 1000,              // Maximum activity log entries

    // ── TTS ──────────────────────────────────────────────────────────────────────
    MAX_TTS_CHUNK_LENGTH: 4096,         // Characters per TTS API request

    // ── Input validation ─────────────────────────────────────────────────────────
    MAX_MESSAGE_LENGTH: 50000,          // ~50 KB max user message

    // ── UI ───────────────────────────────────────────────────────────────────────
    TRANSCRIPT_MINIMUM_LENGTH: 50,      // Minimum chars for a transcript to be considered valid
};

// Export for both importScripts (service worker) and ES module contexts
if (typeof module !== 'undefined' && module.exports) {
    module.exports = Config;
} else {
    self.Config = Config;
}
