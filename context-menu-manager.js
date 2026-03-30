// Creates a context menu item and sets up initial side panel configurations
chrome.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === 'update') {
        // Remove the old, insecurely stored master password
        chrome.storage.local.remove('masterPassword', () => {
            if (chrome.runtime.lastError) {
                console.error('Error removing masterPassword:', chrome.runtime.lastError);
            } else {
                console.log('Old masterPassword removed from storage.');
            }
        });
    }

    console.log("Extension installed or updated.");
    chrome.contextMenus.create({
        id: "sendToAI",
        title: "Send selected text to AI Assistant",
        contexts: ["selection"]
    });

    chrome.contextMenus.create({
        id: "openInNewTab",
        title: "Open in New Tab",
        contexts: ["action"]
    });

    // Import side-panel-manager to configure side panels
    import('./side-panel-manager.js').then(({ configureSidePanelForTab }) => {
        chrome.tabs.query({}).then(async (tabs) => {
            for (const tab of tabs) {
                if (tab.id) {
                    await configureSidePanelForTab(tab.id);
                }
            }
        }).catch(error => {
            console.error("Error configuring side panel for existing tabs:", error);
        });
    });
});

// Listener for context menu item click
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "sendToAI" && info.selectionText) {
        await chrome.storage.local.set({ "contextMenuSelection": info.selectionText });
        if (tab && tab.windowId) {
            chrome.sidePanel.open({ windowId: tab.windowId });
        } else {
            // Fallback or error if tab context is not available as expected
            console.warn("Could not open side panel for sendToAI, tab context unavailable.");
        }
    } else if (info.menuItemId === "openInNewTab") {
        chrome.tabs.create({ url: chrome.runtime.getURL('app.html') });
    }
});

// Open side panel on action click
chrome.action.onClicked.addListener(async (tab) => {
    if (tab && typeof tab.id !== 'undefined' && typeof tab.windowId !== 'undefined') {
        console.log(`Action clicked for tab ${tab.id}`);
        try {
            // DO NOT call configureSidePanelForTab here to avoid losing user gesture context
            await chrome.sidePanel.open({ windowId: tab.windowId });
            console.log(`Side panel open requested for window ${tab.windowId}`);
        } catch (error) {
            console.error(`Error trying to open side panel on action click (tab: ${tab.id}):`, error.message);
        }
    } else {
        console.warn("Action clicked on a tab without a valid ID or windowId.");
    }
});