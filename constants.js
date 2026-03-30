const MessageType = {
    SEND_CHAT_MESSAGE: 'SEND_CHAT_MESSAGE',
    REGENERATE_ASSISTANT_RESPONSE: 'REGENERATE_ASSISTANT_RESPONSE',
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
    GENERATE_TTS: 'GENERATE_TTS' // For TTS requests
};

// Theme preference key and allowed values
// Values: "system" | "light" | "dark"
// Default behavior: key absent behaves as "system"
export const THEME_PREFERENCE_KEY = 'themePreference';

export { MessageType };