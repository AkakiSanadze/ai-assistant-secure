// Password management functionality

// Initialize password section
async function initializePasswordSection() {
    const result = await chrome.storage.local.get('masterPasswordHash');
    const passwordStatus = document.getElementById('password-status');
    const currentPasswordContainer = document.getElementById('current-password-container');
    const updatePasswordBtn = document.getElementById('update-password-btn');

    if (result.masterPasswordHash) {
        passwordStatus.textContent = 'A master password is set. You can update it below.';
        currentPasswordContainer.classList.remove('hidden');
        updatePasswordBtn.textContent = 'Update Password';
    } else {
        passwordStatus.textContent = 'No master password set. Set one to secure your API keys.';
        currentPasswordContainer.classList.add('hidden');
        updatePasswordBtn.textContent = 'Set Password';
    }
}

// Handle password form submission
async function handlePasswordFormSubmission(event) {
    event.preventDefault();

    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmNewPassword = document.getElementById('confirm-new-password').value;

    if (newPassword !== confirmNewPassword) {
        alert('New passwords do not match.');
        return;
    }

    if (newPassword.length < 8) {
        alert('Password must be at least 8 characters long.');
        return;
    }

    const storage = await chrome.storage.local.get(['masterPasswordHash', 'models', 'ttsModels']);
    const modelsToUpdate = storage.models || [];
    const ttsModelsToUpdate = storage.ttsModels || [];
    const isChanging = !!storage.masterPasswordHash;

    try {
        if (isChanging) {
            // Changing existing password
            if (!currentPassword) {
                alert('Please enter your current master password.');
                return;
            }

            const tempCrypto = new window.CryptoUtils(currentPassword);

            // Use constant-time verifyPassword (supports both PBKDF2 and legacy SHA-256)
            const isValid = await tempCrypto.verifyPassword(currentPassword, storage.masterPasswordHash);
            if (!isValid) {
                alert('The current master password you entered is incorrect.');
                return;
            }

            // Passwords match — proceed with re-encryption
            const oldCrypto = new window.CryptoUtils(currentPassword);
            const newCrypto = new window.CryptoUtils(newPassword);

            for (const model of modelsToUpdate) {
                if (model.apiKey && oldCrypto.isEncrypted(model.apiKey)) {
                    const decryptedApiKey = await oldCrypto.decryptApiKey(model.apiKey);
                    model.apiKey = await newCrypto.encryptApiKey(decryptedApiKey);
                }
            }

            for (const model of ttsModelsToUpdate) {
                if (model.apiKey && oldCrypto.isEncrypted(model.apiKey)) {
                    const decryptedApiKey = await oldCrypto.decryptApiKey(model.apiKey);
                    model.apiKey = await newCrypto.encryptApiKey(decryptedApiKey);
                }
            }

        } else {
            // Setting password for the first time
            const newCrypto = new window.CryptoUtils(newPassword);
            for (const model of modelsToUpdate) {
                // Encrypt any keys that are not already encrypted
                if (model.apiKey && !newCrypto.isEncrypted(model.apiKey)) {
                    model.apiKey = await newCrypto.encryptApiKey(model.apiKey);
                }
            }
            for (const model of ttsModelsToUpdate) {
                if (model.apiKey && !newCrypto.isEncrypted(model.apiKey)) {
                    model.apiKey = await newCrypto.encryptApiKey(model.apiKey);
                }
            }
        }

        // Save the updated models and TTS models
        await chrome.storage.local.set({ models: modelsToUpdate, ttsModels: ttsModelsToUpdate });

        // Save the new password hash using salted PBKDF2 (replaces any legacy SHA-256 hash)
        const finalCrypto = new window.CryptoUtils(newPassword);
        const newMasterPasswordHash = await finalCrypto.hashPassword(newPassword);
        await chrome.storage.local.set({ masterPasswordHash: newMasterPasswordHash });

        // Synchronize active session storage and background
        try {
            await chrome.storage.session.set({
                masterPassword: newPassword,
                sessionMasterPassword: newPassword
            });
            await chrome.runtime.sendMessage({
                type: 'SET_MASTER_PASSWORD',
                payload: { password: newPassword }
            });
        } catch (syncErr) {
            console.warn('Failed to sync updated master password to session/background:', syncErr);
        }

        alert('Master password has been successfully updated!');
        const passwordForm = document.getElementById('password-management-form');
        passwordForm.reset();
        initializePasswordSection(); // Refresh the section UI

    } catch (error) {
        console.error('Error updating master password:', error);
        alert(`An error occurred: ${error.message}. If you are changing your password, ensure the current password is correct.`);
    }
}

// Reset master password if forgotten (clears encrypted API keys, preserves all model configs)
async function handleResetMasterPassword() {
    const confirmed = confirm(
        "⚠️ RESET MASTER PASSWORD WARNING ⚠️\n\n" +
        "If you forgot your master password, you can reset it.\n\n" +
        "IMPORTANT:\n" +
        "• All saved API keys will be cleared (they cannot be decrypted without the old password).\n" +
        "• All your model configurations, endpoints, settings, and prompts are fully preserved.\n" +
        "• You will be able to set a new password and re-enter your API keys.\n\n" +
        "Do you want to proceed with resetting your master password?"
    );
    if (!confirmed) return;

    try {
        const storage = await chrome.storage.local.get(['models', 'ttsModels']);
        const models = (storage.models || []).map(m => ({ ...m, apiKey: '' }));
        const ttsModels = (storage.ttsModels || []).map(m => ({ ...m, apiKey: '' }));

        await chrome.storage.local.set({ models, ttsModels });
        await chrome.storage.local.remove('masterPasswordHash');
        await chrome.storage.session.remove(['masterPassword', 'sessionMasterPassword', 'derivedKeyMaterial']);

        try {
            await chrome.runtime.sendMessage({ type: 'LOCK_SESSION' });
        } catch (e) {}

        alert('✅ Master password reset. All encrypted API keys have been cleared. You can now set a new password and re-enter your API keys.');
        const passwordForm = document.getElementById('password-management-form');
        if (passwordForm) passwordForm.reset();
        await initializePasswordSection();

        // Refresh model list in UI
        const { loadModels } = await import('./model-manager.js');
        await loadModels();
    } catch (err) {
        console.error('Error resetting master password:', err);
        alert('Failed to reset master password: ' + err.message);
    }
}

export { initializePasswordSection, handlePasswordFormSubmission, handleResetMasterPassword };