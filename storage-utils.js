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

export { saveChatHistory };