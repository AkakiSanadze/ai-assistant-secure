// Function to set default side panel options for a tab
async function configureSidePanelForTab(tabId) {
    try {
        await chrome.sidePanel.setOptions({
            tabId: tabId,
            path: chrome.runtime.getURL("sidepanel.html"),
            enabled: true
        });
    } catch (error) {
        if (error.message.includes("No current window")) {
            console.warn(`Could not set side panel for tab ${tabId} in a window without focus.`);
        } else {
            console.error(`Failed to set side panel for tab ${tabId}:`, error);
        }
    }
}

// Configure side panel for newly created tabs
chrome.tabs.onCreated.addListener(async (tab) => {
    if (tab.id) {
        try {
            await configureSidePanelForTab(tab.id);
        } catch (error) {
            console.error(`Error configuring side panel for new tab ${tab.id}:`, error);
        }
    }
});

// Optional: Re-configure when a tab is updated (e.g., URL change),
// though this might be overly aggressive. Usually, onInstalled and action click are enough.
/*
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) { // Ensure tab is fully loaded and has a URL
        await configureSidePanelForTab(tabId);
    }
});
*/

export { configureSidePanelForTab };