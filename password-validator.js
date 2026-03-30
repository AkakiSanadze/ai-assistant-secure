/**
 * Password Validation Utility
 * Enforces strong password requirements for master password
 */

// Common weak passwords (top 100 subset)
const COMMON_PASSWORDS = [
    'password', '123456', '12345678', 'qwerty', 'abc123', 'monkey', '1234567',
    'letmein', 'trustno1', 'dragon', 'baseball', 'iloveyou', 'master', 'sunshine',
    'ashley', 'bailey', 'passw0rd', 'shadow', '123123', '654321', 'superman',
    'qazwsx', 'michael', 'football', 'password1', 'password123'
];

class PasswordValidator {
    constructor() {
        this.minLength = 12;
        this.requireUppercase = true;
        this.requireLowercase = true;
        this.requireNumbers = true;
        this.requireSpecial = true;
        this.maxAttempts = 5;
        this.lockoutDuration = 15 * 60 * 1000; // 15 minutes
    }

    /**
     * Validate password strength
     * @param {string} password - Password to validate
     * @returns {Object} { valid: boolean, errors: string[], strength: number }
     */
    validate(password) {
        const errors = [];
        let strength = 0;

        // Length check
        if (!password || password.length < this.minLength) {
            errors.push(`Password must be at least ${this.minLength} characters long`);
        } else {
            strength += Math.min(password.length - this.minLength, 10);
        }

        // Uppercase check
        if (this.requireUppercase && !/[A-Z]/.test(password)) {
            errors.push('Password must contain at least one uppercase letter');
        } else if (/[A-Z]/.test(password)) {
            strength += 10;
        }

        // Lowercase check  
        if (this.requireLowercase && !/[a-z]/.test(password)) {
            errors.push('Password must contain at least one lowercase letter');
        } else if (/[a-z]/.test(password)) {
            strength += 10;
        }

        // Number check
        if (this.requireNumbers && !/[0-9]/.test(password)) {
            errors.push('Password must contain at least one number');
        } else if (/[0-9]/.test(password)) {
            strength += 10;
        }

        // Special character check
        if (this.requireSpecial && !/[^A-Za-z0-9]/.test(password)) {
            errors.push('Password must contain at least one special character (!@#$%^&*...)');
        } else if (/[^A-Za-z0-9]/.test(password)) {
            strength += 15;
        }

        // Check against common passwords
        const lowerPassword = password.toLowerCase();
        if (COMMON_PASSWORDS.some(common => lowerPassword.includes(common))) {
            errors.push('Password contains common words or patterns');
            strength -= 20;
        }

        // Check for repetitive characters
        if (/(.)\1{2,}/.test(password)) {
            errors.push('Password contains too many repeated characters');
            strength -= 10;
        }

        // Check for sequential characters
        if (this.hasSequentialChars(password)) {
            errors.push('Password contains sequential characters (abc, 123)');
            strength -= 10;
        }

        // Bonus points for variety
        const charTypes = [
            /[A-Z]/.test(password),
            /[a-z]/.test(password),
            /[0-9]/.test(password),
            /[^A-Za-z0-9]/.test(password)
        ].filter(Boolean).length;
        strength += charTypes * 5;

        // Normalize strength (0-100)
        strength = Math.max(0, Math.min(100, strength));

        return {
            valid: errors.length === 0,
            errors: errors,
            strength: strength,
            strengthLabel: this.getStrengthLabel(strength)
        };
    }

    /**
     * Check for sequential characters
     */
    hasSequentialChars(password) {
        const sequences = [
            'abcdefghijklmnopqrstuvwxyz',
            'qwertyuiopasdfghjklzxcvbnm',
            '0123456789'
        ];

        const lower = password.toLowerCase();
        for (const seq of sequences) {
            for (let i = 0; i < seq.length - 2; i++) {
                const chunk = seq.substring(i, i + 3);
                if (lower.includes(chunk) || lower.includes(chunk.split('').reverse().join(''))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Get strength label
     */
    getStrengthLabel(strength) {
        if (strength < 30) return 'Very Weak';
        if (strength < 50) return 'Weak';
        if (strength < 70) return 'Fair';
        if (strength < 85) return 'Strong';
        return 'Very Strong';
    }

    /**
     * Calculate entropy (bits)
     */
    calculateEntropy(password) {
        const charSpace = this.getCharacterSpace(password);
        return Math.log2(Math.pow(charSpace, password.length));
    }

    /**
     * Get character space size
     */
    getCharacterSpace(password) {
        let space = 0;
        if (/[a-z]/.test(password)) space += 26;
        if (/[A-Z]/.test(password)) space += 26;
        if (/[0-9]/.test(password)) space += 10;
        if (/[^A-Za-z0-9]/.test(password)) space += 32;
        return space;
    }

    /**
     * Check rate limiting for password attempts
     */
    async checkRateLimit() {
        const result = await chrome.storage.local.get(['passwordAttempts', 'lastAttemptTime', 'lockedUntil']);
        const now = Date.now();

        // Check if locked out
        if (result.lockedUntil && now < result.lockedUntil) {
            const remainingMs = result.lockedUntil - now;
            const remainingMin = Math.ceil(remainingMs / 60000);
            throw new Error(`Too many attempts. Please try again in ${remainingMin} minute(s).`);
        }

        // Reset if lockout expired
        if (result.lockedUntil && now >= result.lockedUntil) {
            await chrome.storage.local.remove(['passwordAttempts', 'lastAttemptTime', 'lockedUntil']);
            return true;
        }

        const attempts = result.passwordAttempts || 0;
        if (attempts >= this.maxAttempts) {
            // Set a single fixed lockout window — do not increment further to avoid extension
            if (!result.lockedUntil) {
                const lockedUntil = now + this.lockoutDuration;
                await chrome.storage.local.set({ lockedUntil });
            }
            throw new Error(`Too many attempts. Account locked for ${this.lockoutDuration / 60000} minutes.`);
        }

        return true;
    }

    /**
     * Record failed attempt
     */
    async recordFailedAttempt() {
        const result = await chrome.storage.local.get(['passwordAttempts']);
        const attempts = (result.passwordAttempts || 0) + 1;
        await chrome.storage.local.set({
            passwordAttempts: attempts,
            lastAttemptTime: Date.now()
        });
    }

    /**
     * Reset attempts on successful login
     */
    async resetAttempts() {
        await chrome.storage.local.remove(['passwordAttempts', 'lastAttemptTime', 'lockedUntil']);
    }
}

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = PasswordValidator;
} else {
    self.PasswordValidator = PasswordValidator;
}
