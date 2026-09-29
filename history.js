document.addEventListener('DOMContentLoaded', () => {
    // Apply theme preference on load and subscribe to changes
    const applyPref = (pref) => window.applyThemePreference && window.applyThemePreference(document.documentElement, pref || 'system');
    chrome.storage.local.get('themePreference', (data) => applyPref(data.themePreference || 'system'));
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName === 'local' && changes.themePreference) {
            applyPref(changes.themePreference.newValue || 'system');
        }
    });

    const historyListDiv = document.getElementById('history-list');
    const chatDisplayDiv = document.getElementById('chat-display');
    const searchInput = document.getElementById('search-input');
    const deleteAllHistoryBtn = document.getElementById('delete-all-history-btn');
    const backToSidepanelBtn = document.getElementById('back-to-sidepanel-btn');

    if (backToSidepanelBtn) {
        backToSidepanelBtn.addEventListener('click', () => {
            chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
            window.close(); // Close the history tab
        });
    }

    let allChats = [];
    let currentlyDisplayedChatId = null;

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
        historyListDiv.innerHTML = '';

        if (chatsToRender.length === 0) {
            historyListDiv.innerHTML = '<p class="text-muted" style="text-align:center; margin-top:20px;">No chat history found.</p>';
            return;
        }

        chatsToRender.forEach(chat => {
            const chatItem = document.createElement('div');
            chatItem.classList.add('chat-item');
            if (chat.isPinned) {
                chatItem.classList.add('pinned');
            }
            if (chat.id === currentlyDisplayedChatId) {
                chatItem.classList.add('selected');
            }
            chatItem.dataset.chatId = chat.id;

            // Sanitize title to prevent HTML injection
            const safeTitle = document.createElement('h3');
            safeTitle.textContent = chat.title;

            chatItem.innerHTML = `
                <div class="chat-item-header">
                    ${safeTitle.outerHTML}
                    <div class="chat-item-actions">
                        <button class="icon-btn pin-chat-btn" title="${chat.isPinned ? 'Unpin' : 'Pin'} Chat">${chat.isPinned ? '📌' : '📍'}</button>
                        <button class="icon-btn rename-chat-btn" title="Rename Chat">✏️</button>
                        <button class="icon-btn delete-chat-btn destructive" title="Delete Chat">🗑️</button>
                    </div>
                </div>
                <p>${new Date(chat.timestamp).toLocaleString()}</p>
            `;

            chatItem.querySelector('.rename-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                handleRenameChat(chat.id, chat.title);
            });
            chatItem.querySelector('.delete-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                handleDeleteChat(chat.id);
            });
            chatItem.querySelector('.pin-chat-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                handlePinChat(chat.id);
            });
            chatItem.addEventListener('click', () => {
                currentlyDisplayedChatId = chat.id;
                displayChat(chat);
                renderChatList(chatsToRender); // Re-render to show selection
            });
            historyListDiv.appendChild(chatItem);
        });
    }

    async function handlePinChat(chatId) {
        const chatIndex = allChats.findIndex(chat => chat.id === chatId);
        if (chatIndex !== -1) {
            allChats[chatIndex].isPinned = !allChats[chatIndex].isPinned;
            await chrome.storage.local.set({ chatHistory: allChats });
            loadChatHistory(); // Reload and re-render to apply sorting
        }
    }

    function displayChat(chat) {
        chatDisplayDiv.innerHTML = ''; // Clear current display

        if (!chat) {
            // Empty state handled by CSS :empty
            return;
        }

        // Header with Title and Actions
        const headerDiv = document.createElement('div');
        headerDiv.className = 'chat-display-actions';

        const chatTitle = document.createElement('h2');
        chatTitle.textContent = chat.title;
        chatTitle.style.margin = '0';
        chatTitle.style.flex = '1';
        headerDiv.appendChild(chatTitle);

        const continueChatBtn = document.createElement('button');
        continueChatBtn.textContent = 'Continue Chat';
        continueChatBtn.classList.add('kc-btn', 'kc-btn--primary');
        continueChatBtn.addEventListener('click', () => handleContinueChat(chat));
        headerDiv.appendChild(continueChatBtn);

        const exportChatBtn = document.createElement('button');
        exportChatBtn.textContent = 'Export';
        exportChatBtn.classList.add('kc-btn', 'kc-btn--ghost');
        exportChatBtn.addEventListener('click', () => exportChat(chat));
        headerDiv.appendChild(exportChatBtn);

        chatDisplayDiv.appendChild(headerDiv);

        // Messages Container
        const messagesContainer = document.createElement('div');
        messagesContainer.className = 'messages-list';

        chat.messages.forEach(message => {
            const messageDiv = document.createElement('div');
            messageDiv.classList.add('message', `${message.role}-message`);

            const contentWrapper = document.createElement('div');
            contentWrapper.className = 'message-content';
            const mainContentWrapper = document.createElement('div');
            mainContentWrapper.className = 'main-content-wrapper';
            mainContentWrapper.innerHTML = markdownToHtml(message.content);
            contentWrapper.appendChild(mainContentWrapper);
            messageDiv.appendChild(contentWrapper);

            const footerDiv = document.createElement('div');
            footerDiv.className = 'message-actions history-message-actions';

            const copyBtn = document.createElement('button');
            copyBtn.classList.add('copy-message-btn');
            copyBtn.textContent = 'Copy';
            copyBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(message.content).then(() => {
                    copyBtn.textContent = 'Copied!';
                    setTimeout(() => copyBtn.textContent = 'Copy', 1500);
                }).catch(err => {
                    console.error('Failed to copy message:', err);
                });
            });
            footerDiv.appendChild(copyBtn);

            if (message.role === 'assistant' && message.metrics) {
                const metricsContainer = document.createElement('div');
                metricsContainer.className = 'message-metrics-badge';

                const speedVal = message.metrics.speed || 0;
                const costVal = message.metrics.cost || 0;
                const durationVal = message.metrics.durationInSeconds ? message.metrics.durationInSeconds.toFixed(1) : '0.0';
                const tokensVal = message.metrics.completionTokens || message.metrics.totalTokens || 0;
                const promptTokensVal = message.metrics.promptTokens || 0;

                const speedPill = document.createElement('span');
                speedPill.className = 'metric-pill metric-speed';
                speedPill.title = `Speed: ${speedVal.toFixed(1)} tokens/sec (Tokens: ${tokensVal} | Duration: ${durationVal}s)`;
                speedPill.innerHTML = `${window.getSpeedIconSvg ? window.getSpeedIconSvg() : ''}<span>${window.formatSpeed ? window.formatSpeed(speedVal) : speedVal.toFixed(1) + ' t/s'}</span>`;
                metricsContainer.appendChild(speedPill);

                const costPill = document.createElement('span');
                costPill.className = 'metric-pill metric-cost';
                costPill.title = `Cost: $${costVal.toFixed(6)} (Prompt: ${promptTokensVal} tok | Completion: ${tokensVal} tok)`;
                costPill.innerHTML = `${window.getCostIconSvg ? window.getCostIconSvg() : ''}<span>${window.formatCost ? window.formatCost(costVal) : '$' + costVal.toFixed(4)}</span>`;
                metricsContainer.appendChild(costPill);

                footerDiv.appendChild(metricsContainer);
            }

            messageDiv.appendChild(footerDiv);
            messagesContainer.appendChild(messageDiv);

            if (message.role === 'user') {
                setupHistoryCollapsiblePrompt(messageDiv, mainContentWrapper, footerDiv);
            }
        });

        chatDisplayDiv.appendChild(messagesContainer);
    }

    function setupHistoryCollapsiblePrompt(messageDiv, mainContent, footerDiv) {
        const COLLAPSED_HEIGHT = 115;
        const THRESHOLD = 145;

        const checkCollapse = () => {
            if (messageDiv.dataset.collapsibleInit === 'true') return;
            if (mainContent.scrollHeight > THRESHOLD) {
                messageDiv.dataset.collapsibleInit = 'true';
                messageDiv.classList.add('collapsible-prompt', 'is-collapsed');
                mainContent.style.maxHeight = `${COLLAPSED_HEIGHT}px`;

                const toggleBar = document.createElement('div');
                toggleBar.className = 'prompt-toggle-bar';

                const toggleBtn = document.createElement('button');
                toggleBtn.type = 'button';
                toggleBtn.className = 'prompt-toggle-btn';
                toggleBtn.setAttribute('aria-expanded', 'false');
                toggleBtn.setAttribute('title', 'Expand prompt');
                toggleBtn.innerHTML = `
                    <span class="prompt-toggle-text">Show more</span>
                    <svg class="prompt-toggle-icon" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                `;

                toggleBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const isCollapsed = messageDiv.classList.contains('is-collapsed');
                    const textSpan = toggleBtn.querySelector('.prompt-toggle-text');

                    if (isCollapsed) {
                        const targetHeight = mainContent.scrollHeight;
                        mainContent.style.maxHeight = `${targetHeight}px`;
                        messageDiv.classList.remove('is-collapsed');
                        messageDiv.classList.add('is-expanded');
                        toggleBtn.setAttribute('aria-expanded', 'true');
                        toggleBtn.setAttribute('title', 'Collapse prompt');
                        if (textSpan) textSpan.textContent = 'Show less';

                        const onEnd = (ev) => {
                            if (ev.target === mainContent && ev.propertyName === 'max-height') {
                                mainContent.removeEventListener('transitionend', onEnd);
                                if (messageDiv.classList.contains('is-expanded')) {
                                    mainContent.style.maxHeight = 'none';
                                }
                            }
                        };
                        mainContent.addEventListener('transitionend', onEnd);
                    } else {
                        const cur = mainContent.scrollHeight;
                        mainContent.style.maxHeight = `${cur}px`;
                        void mainContent.offsetHeight;
                        mainContent.style.maxHeight = `${COLLAPSED_HEIGHT}px`;
                        messageDiv.classList.remove('is-expanded');
                        messageDiv.classList.add('is-collapsed');
                        toggleBtn.setAttribute('aria-expanded', 'false');
                        toggleBtn.setAttribute('title', 'Expand prompt');
                        if (textSpan) textSpan.textContent = 'Show more';
                    }
                });

                toggleBar.appendChild(toggleBtn);
                if (footerDiv) {
                    messageDiv.insertBefore(toggleBar, footerDiv);
                } else {
                    messageDiv.appendChild(toggleBar);
                }
            }
        };

        checkCollapse();
        requestAnimationFrame(checkCollapse);
        setTimeout(checkCollapse, 150);
    }

    async function handleDeleteChat(chatId) {
        if (!confirm('Are you sure you want to delete this chat?')) {
            return;
        }

        const result = await chrome.storage.local.get('chatHistory');
        let chatHistory = result.chatHistory || [];

        const updatedChatHistory = chatHistory.filter(chat => chat.id !== chatId);
        await chrome.storage.local.set({ chatHistory: updatedChatHistory });
        allChats = updatedChatHistory; // Update allChats array
        renderChatList(allChats); // Re-render the list
        chatDisplayDiv.innerHTML = ''; // Clear displayed chat
    }

    async function handleRenameChat(chatId, currentTitle) {
        const newTitle = prompt('Enter new title for chat:', currentTitle);
        if (newTitle === null || newTitle.trim() === '') return; // User cancelled or entered empty title

        const result = await chrome.storage.local.get('chatHistory');
        let chatHistory = result.chatHistory || [];

        const chatIndex = chatHistory.findIndex(chat => chat.id === chatId);
        if (chatIndex !== -1) {
            chatHistory[chatIndex].title = newTitle.trim();
            await chrome.storage.local.set({ chatHistory: chatHistory });
            allChats = chatHistory; // Update allChats array
            renderChatList(allChats); // Re-render the list to reflect the change
        }
    }

    async function handleContinueChat(chat) {
        // Store chat data for sidebar to pick up
        await chrome.storage.local.set({
            pendingContinueChat: {
                messages: chat.messages,
                modelId: chat.modelId
            }
        });

        // Open side panel
        const response = await chrome.runtime.sendMessage({
            type: 'OPEN_SIDE_PANEL'
        });

        if (response.success) {
            window.close(); // Close history tab
        } else {
            alert('Failed to open side panel: ' + response.error);
        }
    }

    function exportChat(chat) {
        let exportContent = `# ${chat.title}\n\nDate: ${new Date(chat.timestamp).toLocaleString()}\n\n`;
        chat.messages.forEach(message => {
            exportContent += `---\n**${message.role.charAt(0).toUpperCase() + message.role.slice(1)}:**\n${message.content}\n\n`;
        });

        const blob = new Blob([exportContent], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${chat.title.replace(/[^a-z0-9]/gi, '_')}.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // Search functionality
    searchInput.addEventListener('input', () => {
        const searchTerm = searchInput.value.toLowerCase();
        const filteredChats = allChats.filter(chat =>
            chat.title.toLowerCase().includes(searchTerm) ||
            chat.messages.some(message => message.content.toLowerCase().includes(searchTerm))
        );
        renderChatList(filteredChats);
    });

    // Delete All History functionality
    deleteAllHistoryBtn.addEventListener('click', async () => {
        if (!confirm('Are you sure you want to delete ALL chat history? This action cannot be undone.')) {
            return;
        }
        await chrome.storage.local.set({ chatHistory: [] });
        allChats = [];
        renderChatList([]);
        chatDisplayDiv.innerHTML = ''; // Clear displayed chat
        alert('All chat history has been deleted.');
    });

    loadChatHistory();
});
