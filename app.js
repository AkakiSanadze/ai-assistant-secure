document.addEventListener('DOMContentLoaded', () => {
    // Apply theme preference on load and subscribe to changes
    const applyPref = (pref) => window.applyThemePreference && window.applyThemePreference(document.documentElement, pref || 'system');
    chrome.storage.local.get('themePreference', (data) => applyPref(data.themePreference || 'system'));
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.themePreference) {
            applyPref(changes.themePreference.newValue || 'system');
        }
    });

    const config = {
        elements: {
            modelSelector: 'model-selector',
            chatArea: 'chat-area',
            userInput: 'user-input',
            sendBtn: 'send-btn',
            clearChatBtn: 'clear-chat-btn',
            themeToggleButton: 'theme-toggle-btn',
            closeSidepanelBtn: 'close-sidepanel-btn',
            shapeWithPageContentToggle: 'shape-with-page-content-toggle',
            autoReadTtsToggle: 'auto-read-tts-toggle',
            webSearchToggle: 'web-search-toggle',
            historyBtn: 'history-btn', // Kept for compatibility, though we might hide it
            openSidepanelBtn: 'open-sidepanel-btn',
            promptButtonsContainer: 'prompt-buttons-container',
            micBtn: 'mic-btn',
            webScrapingToggle: 'web-scraping-toggle',
            councilModeToggle: 'council-mode-toggle',
            agentModeToggle: 'agent-mode-toggle',
            exportChatBtn: 'export-chat-btn',
            councilConfig: 'council-config',
            councilConfigHeader: 'council-config-header',
            councilMembers: 'council-members-list', // Corrected key
            councilChairman: 'council-chairman',
            councilMemberCount: 'council-member-count',
            debateModeToggle: 'debate-mode-toggle',
            debateConfig: 'debate-config',
            debateConfigHeader: 'debate-config-header',
            debateMembers: 'debate-members-list',
            debateHost: 'debate-host',
            debateTopic: 'debate-topic',
            debateMemberCount: 'debate-member-count',
            readTabBtn: 'read-tab-btn',
            cmdKBtn: 'cmd-k-btn'
        }
    };

    const controller = new ChatController(config);
    window.chatController = controller;

    // Disable "Shape answer based on page contents" in new tab mode
    if (controller.elements.shapeWithPageContentToggle) {
        controller.elements.shapeWithPageContentToggle.disabled = true;
        controller.elements.shapeWithPageContentToggle.checked = false;
        const label = document.querySelector(`label[for="${config.elements.shapeWithPageContentToggle}"]`);
        if (label) {
            label.title = "Not available in New Tab mode";
            label.style.opacity = "0.5";
            label.style.cursor = "not-allowed";
        }
    }

    // --- History Sidebar Logic ---
    const historyListDiv = document.getElementById('history-list');
    const newChatBtn = document.getElementById('new-chat-btn');
    const searchInput = document.getElementById('history-search');

    let allChats = [];

    async function loadChatHistory() {
        const result = await chrome.storage.local.get('chatHistory');
        allChats = result.chatHistory || [];
        // Sort chats: pinned chats first, then by timestamp descending
        allChats.sort((a, b) => {
            if (a.isPinned && !b.isPinned) return -1;
            if (!a.isPinned && b.isPinned) return 1;
            return new Date(b.timestamp) - new Date(a.timestamp);
        });
        renderChatList(allChats);
    }

    function renderChatList(chatsToRender) {
        if (!historyListDiv) return;
        historyListDiv.innerHTML = '';

        if (chatsToRender.length === 0) {
            historyListDiv.innerHTML = '<p class="text-muted" style="text-align:center; padding: 10px; font-size: 0.9em;">No history</p>';
            return;
        }

        chatsToRender.forEach(chat => {
            const chatItem = document.createElement('div');
            chatItem.classList.add('history-item');
            if (chat.isPinned) {
                chatItem.classList.add('pinned');
            }
            if (chat.id === controller.currentChatId) {
                chatItem.classList.add('active');
            }

            // Use innerHTML with sanitized title
            const safeTitle = document.createElement('h3');
            safeTitle.textContent = chat.title || 'New Chat';
            safeTitle.style.margin = '0';
            safeTitle.style.fontSize = 'var(--fs-2)';
            safeTitle.style.fontWeight = '600';

            chatItem.innerHTML = `
                <div class="chat-item-header">
                    ${safeTitle.outerHTML}
                    <div class="chat-item-actions">
                        <button class="icon-btn pin-chat-btn" title="${chat.isPinned ? 'Unpin' : 'Pin'} Chat">${chat.isPinned ? '📌' : '📍'}</button>
                        <button class="icon-btn rename-chat-btn" title="Rename Chat">✏️</button>
                        <button class="icon-btn delete-chat-btn destructive" title="Delete Chat">🗑️</button>
                    </div>
                </div>
                <p style="margin: 0; font-size: var(--fs-1); color: var(--color-text-muted);">${new Date(chat.timestamp).toLocaleString()}</p>
            `;

            // Event listeners for action buttons
            chatItem.querySelector('.pin-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                handlePinChat(chat.id);
            });
            chatItem.querySelector('.rename-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                handleRenameChat(chat.id, chat.title);
            });
            chatItem.querySelector('.delete-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                deleteChat(chat.id);
            });

            chatItem.addEventListener('click', () => {
                controller.loadChat(chat);
                renderChatList(chatsToRender);
            });

            historyListDiv.appendChild(chatItem);
        });
    }

    async function handlePinChat(chatId) {
        const chatIndex = allChats.findIndex(chat => chat.id === chatId);
        if (chatIndex !== -1) {
            allChats[chatIndex].isPinned = !allChats[chatIndex].isPinned;
            await chrome.storage.local.set({ chatHistory: allChats });
            loadChatHistory();
        }
    }

    async function handleRenameChat(chatId, currentTitle) {
        const newTitle = prompt('Enter new title for chat:', currentTitle || 'New Chat');
        if (newTitle === null || newTitle.trim() === '') return;

        const chatIndex = allChats.findIndex(chat => chat.id === chatId);
        if (chatIndex !== -1) {
            allChats[chatIndex].title = newTitle.trim();
            await chrome.storage.local.set({ chatHistory: allChats });
            loadChatHistory();
        }
    }

    async function deleteChat(chatId) {
        if (!confirm('Delete this chat?')) return;
        const result = await chrome.storage.local.get('chatHistory');
        let history = result.chatHistory || [];
        history = history.filter(c => c.id !== chatId);
        await chrome.storage.local.set({ chatHistory: history });
        // loadChatHistory() will be called by onChanged listener

        // If the deleted chat was active, clear the chat area
        if (controller.currentChatId === chatId) {
            controller.clearChat();
        }
    }

    // Initial load
    loadChatHistory();

    // Listen for storage changes to update history list in real-time
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.chatHistory) {
            loadChatHistory();
        }
    });

    if (newChatBtn) {
        newChatBtn.addEventListener('click', () => {
            controller.clearChat();
            // Remove active class from history items
            const activeItems = historyListDiv.querySelectorAll('.history-item.active');
            activeItems.forEach(item => item.classList.remove('active'));
        });
    }

    const deleteAllBtn = document.getElementById('delete-all-history-btn');
    if (deleteAllBtn) {
        deleteAllBtn.addEventListener('click', async () => {
            if (confirm('Are you sure you want to delete ALL chat history? This cannot be undone.')) {
                await chrome.storage.local.set({ chatHistory: [] });
                // loadChatHistory() will be triggered by onChanged
                controller.clearChat();
            }
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const term = e.target.value.toLowerCase();
            const filtered = allChats.filter(chat =>
                (chat.title && chat.title.toLowerCase().includes(term))
            );
            renderChatList(filtered);
        });
    }

    // Debate mode button - open debate arena in new tab
    const debateModeBtn = document.getElementById('debate-mode-btn');
    if (debateModeBtn) {
        debateModeBtn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('debate.html') });
        });
    }
});
