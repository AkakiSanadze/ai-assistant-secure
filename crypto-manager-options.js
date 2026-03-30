// Crypto utilities for options page

let cryptoUtils;
let sessionMasterPassword = null;

// Function to prompt for master password and initialize crypto utils
async function getCryptoUtils() {
    if (cryptoUtils && sessionMasterPassword) {
        return cryptoUtils;
    }
    const password = await showPasswordModal();
    if (!password) {
        return null;
    }
    sessionMasterPassword = password;
    cryptoUtils = new window.CryptoUtils(password);
    return cryptoUtils;
}

// Function to show secure password modal
function showPasswordModal() {
    return new Promise((resolve) => {
        // Create modal overlay
        const modal = document.createElement('div');
        modal.className = 'password-modal-overlay';
        modal.innerHTML = `
            <div class="password-modal">
                <h3>Enter Master Password</h3>
                <form id="password-form">
                    <div class="form-group">
                        <label for="master-password">Master Password:</label>
                        <input type="password" id="master-password" required>
                        <div class="password-strength" id="password-strength"></div>
                    </div>
                    <div class="form-group">
                        <label for="confirm-password">Confirm Password:</label>
                        <input type="password" id="confirm-password" required>
                        <div class="password-match" id="password-match"></div>
                    </div>
                    <div class="modal-buttons">
                        <button type="button" class="cancel-btn">Cancel</button>
                        <button type="submit" class="submit-btn" disabled>Submit</button>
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
        const submitBtn = modal.querySelector('.submit-btn');
        const cancelBtn = modal.querySelector('.cancel-btn');

        // Password strength validation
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

        // Update strength indicator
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

        // Update match indicator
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

        // Enable/disable submit button
        function updateSubmitButton() {
            const password = passwordInput.value;
            const confirm = confirmInput.value;
            const { strength } = validatePasswordStrength(password);

            submitBtn.disabled = !(password.length >= 8 && strength >= 3 && password === confirm);
        }

        passwordInput.addEventListener('input', () => {
            updateStrength();
            updateMatch();
            updateSubmitButton();
        });

        confirmInput.addEventListener('input', () => {
            updateMatch();
            updateSubmitButton();
        });

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const password = passwordInput.value;
            modal.remove();
            resolve(password);
        });

        cancelBtn.addEventListener('click', () => {
            modal.remove();
            resolve(null);
        });

        // Focus first input
        passwordInput.focus();
    });
}

export { getCryptoUtils, cryptoUtils, sessionMasterPassword };