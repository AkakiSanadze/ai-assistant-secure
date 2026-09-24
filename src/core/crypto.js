/**
 * Core Cryptography Service (ES Module)
 * Provides AES-GCM / PBKDF2 utilities with session-level password storage.
 * Stores master password in chrome.storage.session (memory-only RAM storage
 * cleared on browser close, isolated from web pages) so Manifest V3 service
 * worker can restore crypto across idle suspensions.
 */

// Import legacy CryptoUtils class
import '../../crypto-utils.js';

const CryptoUtilsClass = self.CryptoUtils;

let activeCryptoUtils = null;

/**
 * Initialize crypto session with a master password.
 * Verifies against stored hash if available, sets up session storage, and updates active instance.
 * @param {string} password
 * @param {boolean} [isNew=false] - Whether this is a new password setup or reset
 * @returns {Promise<{success: boolean, error?: string, needsReset?: boolean}>}
 */
export async function initializeCrypto(password, isNew = false) {
    if (!password) return { success: false, error: 'Password is required' };

    const testCrypto = new CryptoUtilsClass(password);

    try {
        const localData = await chrome.storage.local.get(['masterPasswordHash', 'models', 'ttsModels']);
        
        if (isNew) {
            // User is creating or resetting their master password.
            // If models have existing unreadable encrypted keys, clear those keys so they don't break subsequent API calls
            const models = (localData.models || []).map(m => {
                if (m.apiKey && testCrypto.isEncrypted(m.apiKey)) {
                    return { ...m, apiKey: '' };
                }
                return m;
            });
            const ttsModels = (localData.ttsModels || []).map(m => {
                if (m.apiKey && testCrypto.isEncrypted(m.apiKey)) {
                    return { ...m, apiKey: '' };
                }
                return m;
            });
            await chrome.storage.local.set({ models, ttsModels });

            const newHash = await testCrypto.hashPassword(password);
            await chrome.storage.local.set({ masterPasswordHash: newHash });
        } else if (localData.masterPasswordHash) {
            const isValid = await testCrypto.verifyPassword(password, localData.masterPasswordHash);
            if (!isValid) {
                console.warn('[CRYPTO_CORE] Master password verification failed against masterPasswordHash.');
                return { success: false, error: 'Incorrect master password. Please try again.' };
            }
        } else {
            // If no masterPasswordHash exists, check if there are existing encrypted models
            const models = localData.models || [];
            const encryptedModel = models.find(m => m.apiKey && testCrypto.isEncrypted(m.apiKey));
            
            if (encryptedModel) {
                try {
                    await testCrypto.decryptApiKey(encryptedModel.apiKey);
                    // Successfully decrypted existing model! Set the hash now for future validations
                    const newHash = await testCrypto.hashPassword(password);
                    await chrome.storage.local.set({ masterPasswordHash: newHash });
                } catch (decErr) {
                    console.warn('[CRYPTO_CORE] Provided password failed to decrypt existing model key:', decErr);
                    return { 
                        success: false, 
                        error: 'Password does not match existing encrypted models. Please enter the original password or reset your password.',
                        needsReset: true 
                    };
                }
            } else {
                // First-time setup: hash and store master password
                const newHash = await testCrypto.hashPassword(password);
                await chrome.storage.local.set({ masterPasswordHash: newHash });
            }
        }

        activeCryptoUtils = testCrypto;

        // Persist in memory-only chrome.storage.session across service worker lifecycles
        await chrome.storage.session.set({
            masterPassword: password,
            sessionMasterPassword: password
        });

        // Clean up any stale derivedKeyMaterial
        await chrome.storage.session.remove('derivedKeyMaterial');
        return { success: true };
    } catch (err) {
        console.error('[CRYPTO_CORE] Failed to initialize crypto session:', err);
        return { success: false, error: err.message };
    }
}

/**
 * Retrieve active CryptoUtils instance. Restores seamlessly from session storage
 * if the Service Worker woke up after idle suspension.
 * @returns {Promise<CryptoUtils|null>}
 */
export async function getCryptoUtils() {
    if (activeCryptoUtils && activeCryptoUtils.masterPassword) {
        return activeCryptoUtils;
    }

    try {
        const sessionData = await chrome.storage.session.get(['masterPassword', 'sessionMasterPassword']);
        const password = sessionData.masterPassword || sessionData.sessionMasterPassword;

        if (password) {
            activeCryptoUtils = new CryptoUtilsClass(password);
            return activeCryptoUtils;
        }
    } catch (err) {
        console.error('[CRYPTO_CORE] Error retrieving crypto utils from session storage:', err);
    }

    return null;
}

/**
 * Clear the current crypto session (lock assistant).
 */
export async function lockCryptoSession() {
    activeCryptoUtils = null;
    try {
        await chrome.storage.session.remove(['masterPassword', 'sessionMasterPassword', 'derivedKeyMaterial']);
        return true;
    } catch (err) {
        console.error('[CRYPTO_CORE] Failed to lock session:', err);
        return false;
    }
}

export { CryptoUtilsClass as CryptoUtils };
