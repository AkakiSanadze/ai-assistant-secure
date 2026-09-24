// Crypto utilities for options page

let cryptoUtils;
let sessionMasterPassword = null;

// Function to prompt for master password and initialize crypto utils
async function getCryptoUtils() {
    if (cryptoUtils && sessionMasterPassword) {
        return cryptoUtils;
    }

    // First check if the browser session is already unlocked
    try {
        const sessionData = await chrome.storage.session.get(['masterPassword', 'sessionMasterPassword']);
        const sessionPass = sessionData.masterPassword || sessionData.sessionMasterPassword;
        if (sessionPass) {
            sessionMasterPassword = sessionPass;
            cryptoUtils = new window.CryptoUtils(sessionPass);
            return cryptoUtils;
        }
    } catch (e) {
        console.warn('Could not read from session storage:', e);
    }

    const localData = await chrome.storage.local.get('masterPasswordHash');
    const isNewPassword = !localData.masterPasswordHash;

    const password = await showPasswordModal(isNewPassword, localData.masterPasswordHash);
    if (!password) {
        return null;
    }

    sessionMasterPassword = password;
    cryptoUtils = new window.CryptoUtils(password);

    // Sync to session storage and background
    try {
        await chrome.storage.session.set({
            masterPassword: password,
            sessionMasterPassword: password
        });
        await chrome.runtime.sendMessage({
            type: 'SET_MASTER_PASSWORD',
            payload: { password }
        });
    } catch (e) {
        console.warn('Could not sync master password to session/background:', e);
    }

    return cryptoUtils;
}

// Function to show secure password modal
function showPasswordModal(isNewPassword = false, storedHash = null) {
    return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.className = 'password-modal-overlay';
        modal.innerHTML = `
            <div class="password-modal">
                <h3>${isNewPassword ? 'Create Master Password' : 'Enter Master Password'}</h3>
                <form id="password-form">
                    <div class="form-group">
                        <label for="master-password">${isNewPassword ? 'New Password:' : 'Master Password:'}</label>
                        <input type="password" id="master-password" required autocomplete="current-password">
                        ${isNewPassword ? '<div class="password-strength" id="password-strength"></div>' : ''}
                    </div>
                    ${isNewPassword ? `
                    <div class="form-group">
                        <label for="confirm-password">Confirm Password:</label>
                        <input type="password" id="confirm-password" required autocomplete="new-password">
                        <div class="password-match" id="password-match"></div>
                    </div>` : ''}
                    <div id="modal-error-message" class="password-errors" style="color: #d32f2f; font-size: 0.85em; margin-bottom: 8px;"></div>
                    <div class="modal-buttons">
                        <button type="button" class="cancel-btn">Cancel</button>
                        <button type="submit" class="submit-btn" ${isNewPassword ? 'disabled' : ''}>${isNewPassword ? 'Create Password' : 'Unlock'}</button>
                    </div>
                </form>
            </div>
        `;

        document.body.appendChild(modal);

        const form = modal.querySelector('#password-form');
        const passwordInput = modal.querySelector('#master-password');
        const confirmInput = modal.querySelector('#confirm-password');
        const strengthDiv = modal.querySelector('#password-strength');
        const matchDiv = modal.querySelector('#password-match');
        const errorDiv = modal.querySelector('#modal-error-message');
        const submitBtn = modal.querySelector('.submit-btn');
        const cancelBtn = modal.querySelector('.cancel-btn');

        // Password strength validation for new password
        function validatePasswordStrength(password) {
            let strength = 0;
            let feedback = [];

            if (password.length >= 8) strength++;
            else feedback.push('At least 8 characters');

            if (/[A-Z]/.test(password)) strength++;
            else feedback.push('Uppercase letter');

            if (/[a-z]/.test(password)) strength++;
            else feedback.push('Lowercase letter');

            if (/\d/.test(password)) strength++;
            else feedback.push('Number');

            if (/[^A-Za-z\d]/.test(password)) strength++;
            else feedback.push('Special character');

            return { strength, feedback };
        }

        if (isNewPassword) {
            function updateStrength() {
                const password = passwordInput.value;
                const { strength, feedback } = validatePasswordStrength(password);

                strengthDiv.className = 'password-strength';
                if (password.length === 0) {
                    strengthDiv.textContent = '';
                } else if (strength < 3) {
                    strengthDiv.className += ' weak';
                    strengthDiv.textContent = 'Weak: ' + feedback.join(', ');
                } else if (strength < 5) {
                    strengthDiv.className += ' medium';
                    strengthDiv.textContent = 'Medium: ' + feedback.join(', ');
                } else {
                    strengthDiv.className += ' strong';
                    strengthDiv.textContent = 'Strong';
                }
            }

            function updateMatch() {
                const password = passwordInput.value;
                const confirm = confirmInput.value;

                if (confirm.length === 0) {
                    matchDiv.textContent = '';
                    matchDiv.className = 'password-match';
                } else if (password === confirm) {
                    matchDiv.textContent = 'Passwords match';
                    matchDiv.className = 'password-match match';
                } else {
                    matchDiv.textContent = 'Passwords do not match';
                    matchDiv.className = 'password-match no-match';
                }
            }

            function updateSubmitButton() {
                const password = passwordInput.value;
                const confirm = confirmInput ? confirmInput.value : password;
                const { strength } = validatePasswordStrength(password);
                submitBtn.disabled = !(password.length >= 8 && strength >= 3 && password === confirm);
            }

            passwordInput.addEventListener('input', () => {
                updateStrength();
                if (confirmInput) updateMatch();
                updateSubmitButton();
            });

            if (confirmInput) {
                confirmInput.addEventListener('input', () => {
                    updateMatch();
                    updateSubmitButton();
                });
            }
        }

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const password = passwordInput.value;

            if (!password) return;

            errorDiv.textContent = '';

            if (isNewPassword) {
                if (confirmInput && password !== confirmInput.value) {
                    errorDiv.textContent = 'Passwords do not match.';
                    return;
                }
                // Save hash for newly created password
                const tempUtils = new window.CryptoUtils(password);
                const newHash = await tempUtils.hashPassword(password);
                await chrome.storage.local.set({ masterPasswordHash: newHash });

                modal.remove();
                resolve(password);
            } else {
                // Verify existing password
                if (storedHash) {
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Verifying...';
                    const tempUtils = new window.CryptoUtils(password);
                    const isValid = await tempUtils.verifyPassword(password, storedHash);
                    if (!isValid) {
                        errorDiv.textContent = 'Incorrect master password. Please try again.';
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Unlock';
                        passwordInput.value = '';
                        passwordInput.focus();
                        return;
                    }
                }
                modal.remove();
                resolve(password);
            }
        });

        cancelBtn.addEventListener('click', () => {
            modal.remove();
            resolve(null);
        });

        passwordInput.focus();
    });
}

export { getCryptoUtils, cryptoUtils, sessionMasterPassword };