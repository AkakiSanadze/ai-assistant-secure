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
            openSidepanelBtn: 'open-sidepanel-btn',
            micBtn: 'mic-btn',
            councilModeToggle: 'council-mode-toggle',
            councilConfig: 'council-config',
            councilMembers: 'council-members-list',
            councilChairman: 'council-chairman',
            councilMemberCount: 'council-member-count',
            councilConfigHeader: 'council-config-header'
        }
    };

    const controller = new ChatController(config);

    if (controller.elements.openSidepanelBtn) {
        controller.elements.openSidepanelBtn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
        });
    }
});