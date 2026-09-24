importScripts('crypto-utils.js');

let cryptoUtils = null;
let initializationPromise = null;

async function initializeCrypto(password) {
    if (password) {
        cryptoUtils = new CryptoUtils(password);
        console.log("CryptoUtils initialized.");
        try {
            // Store derived key material instead of plaintext password for security.
            // If an XSS vulnerability is exploited, attackers cannot recover the
            // original password from the derived key material.
            const keyMaterial = await cryptoUtils.exportDerivedKeyMaterial();
            await chrome.storage.session.set({ derivedKeyMaterial: keyMaterial });
            // Clean up any legacy plaintext password storage
            await chrome.storage.session.remove('masterPassword');
        } catch (e) {
            console.error('Failed to save derived key material to session storage:', e);
        }
        return true;
    }
    return false;
}

async function getCryptoUtils() {
    if (cryptoUtils) return cryptoUtils;

    // Try to restore from derived key material (secure approach)
    const result = await chrome.storage.session.get('derivedKeyMaterial');
    if (result.derivedKeyMaterial) {
        console.log("Restoring CryptoUtils from derived key material.");
        cryptoUtils = new CryptoUtils('');
        await cryptoUtils.initFromKeyMaterial(result.derivedKeyMaterial);
        return cryptoUtils;
    }

    // Legacy fallback: check for plaintext password (migrate on next login)
    const legacy = await chrome.storage.session.get('masterPassword');
    if (legacy.masterPassword) {
        console.log("Migrating from legacy plaintext password storage.");
        cryptoUtils = new CryptoUtils(legacy.masterPassword);
        // Migrate: replace plaintext with derived key material
        try {
            const keyMaterial = await cryptoUtils.exportDerivedKeyMaterial();
            await chrome.storage.session.set({ derivedKeyMaterial: keyMaterial });
            await chrome.storage.session.remove('masterPassword');
            console.log("Migration to derived key material complete.");
        } catch (e) {
            console.error('Migration failed, keeping legacy storage:', e);
        }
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
