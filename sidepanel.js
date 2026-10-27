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
            webSearchToggle: 'web-search-toggle', // Added web search toggle
            webScrapingToggle: 'web-scraping-toggle', // Added web scraping toggle
            historyBtn: 'history-btn', // Added history button
            openSidepanelBtn: 'open-sidepanel-btn',
            promptButtonsContainer: 'prompt-buttons-container',
            micBtn: 'mic-btn',
            councilModeToggle: 'council-mode-toggle',
            agentModeToggle: 'agent-mode-toggle',
            exportChatBtn: 'export-chat-btn',
            councilConfig: 'council-config',
            councilMembers: 'council-members-list',
            councilChairman: 'council-chairman',
            councilMemberCount: 'council-member-count',
            councilConfigHeader: 'council-config-header',
            // Debate Mode Elements
            debateModeToggle: 'debate-mode-toggle',
            debateConfig: 'debate-config',
            debateMembers: 'debate-members-list',
            debateHost: 'debate-host',
            debateTopic: 'debate-topic',
            debateMemberCount: 'debate-member-count',
            debateConfigHeader: 'debate-config-header',
            readTabBtn: 'read-tab-btn',
            cmdKBtn: 'cmd-k-btn'
        }
    };

    const controller = new ChatController(config);
    window.chatController = controller; // Make controller globally accessible

    // Add event listener for the history button
    if (controller.elements.historyBtn) {
        controller.elements.historyBtn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('history.html') });
        });
    }

    if (controller.elements.openSidepanelBtn) {
        controller.elements.openSidepanelBtn.addEventListener('click', async () => {
            // Disable shape with page content
            await chrome.storage.local.set({ shapeWithPageContent: false });

            // Close side panel
            chrome.runtime.sendMessage({ type: 'CLOSE_SIDE_PANEL' });

            // Open in new tab
            chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
        });
    }

    // Enable smooth horizontal wheel scrolling for prompt chips carousel
    const promptContainer = document.getElementById('prompt-buttons-container');
    if (promptContainer) {
        promptContainer.addEventListener('wheel', (e) => {
            if (e.deltaY !== 0) {
                e.preventDefault();
                promptContainer.scrollLeft += e.deltaY;
            }
        }, { passive: false });
    }

});