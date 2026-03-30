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

    const storage = await chrome.storage.local.get(['masterPasswordHash', 'models']);
    const modelsToUpdate = storage.models || [];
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

        } else {
            // Setting password for the first time
            const newCrypto = new window.CryptoUtils(newPassword);
            for (const model of modelsToUpdate) {
                // Encrypt any keys that are not already encrypted
                if (model.apiKey && !newCrypto.isEncrypted(model.apiKey)) {
                    model.apiKey = await newCrypto.encryptApiKey(model.apiKey);
                }
            }
        }

        // Save the updated models
        await chrome.storage.local.set({ models: modelsToUpdate });

        // Save the new password hash using salted PBKDF2 (replaces any legacy SHA-256 hash)
        const finalCrypto = new window.CryptoUtils(newPassword);
        const newMasterPasswordHash = await finalCrypto.hashPassword(newPassword);
        await chrome.storage.local.set({ masterPasswordHash: newMasterPasswordHash });

        alert('Master password has been successfully updated!');
        const passwordForm = document.getElementById('password-management-form');
        passwordForm.reset();
        initializePasswordSection(); // Refresh the section UI

    } catch (error) {
        console.error('Error updating master password:', error);
        alert(`An error occurred: ${error.message}. If you are changing your password, ensure the current password is correct.`);
    }
}

export { initializePasswordSection, handlePasswordFormSubmission };