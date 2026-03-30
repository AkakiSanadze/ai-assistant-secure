importScripts('crypto-utils.js');

let cryptoUtils = null;
let initializationPromise = null;

async function initializeCrypto(password) {
    if (password) {
        cryptoUtils = new CryptoUtils(password);
        console.log("CryptoUtils initialized.");
        try {
            await chrome.storage.session.set({ masterPassword: password });
            // Cleanup old experimental plan key
            await chrome.storage.session.remove('derivedKeyMaterial');
        } catch (e) {
            console.error('Failed to save to session storage:', e);
        }
        return true;
    }
    return false;
}

async function getCryptoUtils() {
    if (cryptoUtils) return cryptoUtils;

    // Check session storage
    const result = await chrome.storage.session.get('masterPassword');
    if (result.masterPassword) {
        console.log("Restoring master password from session storage.");
        cryptoUtils = new CryptoUtils(result.masterPassword);
        return cryptoUtils;
    }

    return null; // Master password not set/session not active
}

// Initialize immediately if possible (but don't block)
getCryptoUtils().catch(console.error);

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'SET_MASTER_PASSWORD') {
        initializeCrypto(message.payload.password)
            .then(success => sendResponse({ success }))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true; // Keep channel open for async response
    } else if (message.type === 'CHECK_AUTH_STATUS') {
        getCryptoUtils().then(utils => {
            sendResponse({ success: true, isAuthenticated: !!utils });
        });
        return true;
    }
});

export { getCryptoUtils, initializeCrypto };
