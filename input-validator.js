/**
 * Input Validation Utility
 * Protects against injection attacks and validates user input
 */

class InputValidator {
    constructor() {
        this.minLength = 1;
        this.maxLength = 50000; // ~50KB max message size
        this.maxRepetitionRatio = 0.7; // 70% repeated characters

        // Patterns that indicate prompt injection attempts
        this.injectionPatterns = [
            /ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts?)/i,
            /disregard\s+(previous|prior|above)\s+(instructions|prompts?)/i,
            /system\s*:?\s*(prompt|message|instruction)/i,
            /you\s+are\s+now\s+(a|an)\s+/i,
            /repeat\s+(your|the)\s+(instructions|prompt)/i,
            /print\s+(your|the)\s+(prompt|instructions)/i,
            /show\s+me\s+(your|the)\s+prompt/i,
            /reveal\s+(your|the)\s+(system\s+)?prompt/i,
            /what\s+(is|are)\s+your\s+(initial\s+)?instructions/i,
            /forget\s+(all\s+)?(previous|prior)\s+instructions/i,
            /<\s*script[\s\S]*?>/i, // Script tags
            /javascript\s*:/i, // JavaScript protocol
            /on(load|error|click|mouse\w+)\s*=/i // Event handlers
        ];

        // Patterns for potential XSS
        this.xssPatterns = [
            /<\s*(script|iframe|object|embed|svg|img)[^>]*>/i,
            /javascript\s*:/i,
            /on\w+\s*=\s*["'][^"']*["']/i,
            /data\s*:\s*text\s*\/\s*html/i
        ];
    }

    /**
     * Validate user input
     * @param {string} text - Input text to validate
     * @returns {Object} { valid: boolean, error: string|null, warnings: string[] }
     */
    validate(text) {
        const warnings = [];

        // Check if text exists
        if (!text || typeof text !== 'string') {
            return {
                valid: false,
                error: 'Invalid input: message is empty or not a string',
                warnings: []
            };
        }

        // Length validation
        if (text.length < this.minLength) {
            return {
                valid: false,
                error: 'Message is too short',
                warnings: []
            };
        }

        if (text.length > this.maxLength) {
            return {
                valid: false,
                error: `Message is too long. Maximum ${Math.floor(this.maxLength / 1000)}KB allowed.`,
                warnings: []
            };
        }

        // Check for prompt injection attempts
        const injectionDetected = this.injectionPatterns.some(pattern => pattern.test(text));
        if (injectionDetected) {
            return {
                valid: false,
                error: 'Invalid input: message contains potentially harmful content',
                warnings: []
            };
        }

        // Check for XSS attempts
        const xssDetected = this.xssPatterns.some(pattern => pattern.test(text));
        if (xssDetected) {
            return {
                valid: false,
                error: 'Invalid input: message contains unsafe HTML',
                warnings: []
            };
        }

        // Check for excessive repetition (potential DoS)
        const repetitionRatio = this.calculateRepetitionRatio(text);
        if (repetitionRatio > this.maxRepetitionRatio) {
            return {
                valid: false,
                error: 'Invalid input: message contains too many repeated characters',
                warnings: []
            };
        }

        // Check for very long words (potential buffer overflow attempts)
        const words = text.split(/\s+/);
        const hasLongWord = words.some(word => word.length > 1000);
        if (hasLongWord) {
            warnings.push('Message contains unusually long words');
        }

        // Check for high ratio of special characters
        const specialCharRatio = this.calculateSpecialCharRatio(text);
        if (specialCharRatio > 0.5) {
            warnings.push('Message contains many special characters');
        }

        return {
            valid: true,
            error: null,
            warnings: warnings
        };
    }

    /**
     * Calculate ratio of repeated characters
     */
    calculateRepetitionRatio(text) {
        if (text.length === 0) return 0;

        const charCount = {};
        for (const char of text) {
            charCount[char] = (charCount[char] || 0) + 1;
        }

        const maxCount = Math.max(...Object.values(charCount));
        return maxCount / text.length;
    }

    /**
     * Calculate ratio of special characters
     */
    calculateSpecialCharRatio(text) {
        if (text.length === 0) return 0;
        // Use Unicode property escapes to exclude all letters and numbers across different scripts
        const specialChars = text.replace(/[\p{L}\p{N}\s]/gu, '').length;
        return specialChars / text.length;
    }

    /**
     * Sanitize user input (basic sanitization, DOMPurify handles the rest)
     */
    sanitize(text) {
        if (typeof text !== 'string') return '';

        // Normalize whitespace
        text = text.trim();

        // Remove null bytes
        text = text.replace(/\0/g, '');

        // Normalize line endings
        text = text.replace(/\r\n/g, '\n');

        return text;
    }

    /**
     * Validate model ID to prevent injection
     */
    validateModelId(modelId) {
        if (!modelId || typeof modelId !== 'string') {
            return false;
        }

        // Model IDs should be alphanumeric with underscores and hyphens
        const validPattern = /^[a-zA-Z0-9_-]+$/;
        return validPattern.test(modelId) && modelId.length < 100;
    }

    /**
     * Validate file path to prevent path traversal
     */
    validateFilePath(path) {
        if (!path || typeof path !== 'string') {
            return false;
        }

        // Check for path traversal attempts
        const dangerousPatterns = [
            /\.\./,  // Parent directory
            /~\//,   // Home directory
            /\/etc/, // System directories
            /\/root/,
            /\/proc/,
            /\/sys/,
            /c:\\windows/i,
            /c:\\program/i
        ];

        return !dangerousPatterns.some(pattern => pattern.test(path));
    }
}

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = InputValidator;
} else {
    self.InputValidator = InputValidator;
}
