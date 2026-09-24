/**
 * Crypto utilities for secure API key handling
 */

/**
 * Constant-time byte-array comparison to prevent timing attacks.
 * @param {number[]} a
 * @param {number[]} b
 * @returns {boolean}
 */
function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let result = 0;
    for (let i = 0; i < a.length; i++) {
        result |= a[i] ^ b[i];
    }
    return result === 0;
}

class CryptoUtils {
    /**
     * @param {string} masterPassword - May be empty string only when using initFromKeyMaterial().
     */
    constructor(masterPassword) {
        this.masterPassword = masterPassword || '';
        this.keyLength = 256;
        this.algorithmName = 'AES-GCM';
        this.prefix = 'enc::';
        this._derivedKey = null; // Set by initFromKeyMaterial()
    }

    /** Generate a random salt for key derivation */
    generateSalt() {
        return crypto.getRandomValues(new Uint8Array(16));
    }

    /** Generate an IV for encryption */
    generateIV() {
        return crypto.getRandomValues(new Uint8Array(12));
    }

    /**
     * Derive encryption key from password using PBKDF2-SHA256.
     */
    async deriveKey(password, salt) {
        const encoder = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            encoder.encode(password),
            'PBKDF2',
            false,
            ['deriveBits', 'deriveKey']
        );
        return await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
            keyMaterial,
            { name: this.algorithmName, length: this.keyLength },
            false,
            ['encrypt', 'decrypt']
        );
    }

    /**
     * Hash a password using salted PBKDF2-SHA256.
     * Returns a JSON string containing the salt so it can be verified later.
     * @param {string} password
     * @returns {Promise<string>}
     */
    async hashPassword(password) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const encoder = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            encoder.encode(password),
            'PBKDF2',
            false,
            ['deriveBits']
        );
        const derivedBits = await crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
            keyMaterial,
            256
        );
        return JSON.stringify({
            alg: 'PBKDF2-SHA256',
            iter: 600000,
            salt: Array.from(salt),
            hash: Array.from(new Uint8Array(derivedBits))
        });
    }

    /**
     * Verify a password against a stored hash produced by hashPassword().
     * Supports the new salted PBKDF2 format AND the legacy unsalted SHA-256 hex format
     * so existing users are not locked out after an upgrade.
     * @param {string} password
     * @param {string} storedHash
     * @returns {Promise<boolean>}
     */
    async verifyPassword(password, storedHash) {
        // New format: JSON object with embedded salt
        if (storedHash && storedHash.startsWith('{')) {
            try {
                const { salt, hash, iter } = JSON.parse(storedHash);
                const encoder = new TextEncoder();
                const keyMaterial = await crypto.subtle.importKey(
                    'raw',
                    encoder.encode(password),
                    'PBKDF2',
                    false,
                    ['deriveBits']
                );
                const derivedBits = await crypto.subtle.deriveBits(
                    { name: 'PBKDF2', salt: new Uint8Array(salt), iterations: iter || 600000, hash: 'SHA-256' },
                    keyMaterial,
                    256
                );
                return timingSafeEqual(Array.from(new Uint8Array(derivedBits)), hash);
            } catch (e) {
                console.error('verifyPassword (PBKDF2) failed:', e);
                return false;
            }
        }

        // Legacy format: unsalted SHA-256 hex string.
        // Callers should re-hash and re-store after a successful legacy login.
        const legacyHash = await this._legacySHA256(password);
        return legacyHash === storedHash;
    }

    /**
     * One-time legacy SHA-256 hash — for migration only.
     * @private
     */
    async _legacySHA256(password) {
        const encoder = new TextEncoder();
        const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(password));
        return Array.from(new Uint8Array(hashBuffer))
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
    }

    /**
     * Encrypt API key
     */
    async encryptApiKey(apiKey) {
        if (!this.masterPassword) {
            throw new Error('Master password is required to encrypt API key');
        }
        try {
            const encoder = new TextEncoder();
            const salt = this.generateSalt();
            const iv = this.generateIV();

            const key = await this.deriveKey(this.masterPassword, salt);

            const encrypted = await crypto.subtle.encrypt(
                { name: this.algorithmName, iv },
                key,
                encoder.encode(apiKey)
            );

            const combined = new Uint8Array(salt.length + iv.length + encrypted.byteLength);
            combined.set(salt, 0);
            combined.set(iv, salt.length);
            combined.set(new Uint8Array(encrypted), salt.length + iv.length);

            const base64String = btoa(String.fromCharCode(...combined));
            return `${this.prefix}${base64String}`;
        } catch (error) {
            console.error('Encryption failed:', error);
            throw new Error('Failed to encrypt API key');
        }
    }

    async decryptApiKey(encryptedData) {
        if (!this.isEncrypted(encryptedData)) {
            throw new Error('Cannot decrypt: key is not in the expected format or is corrupted.');
        }

        if (!this.masterPassword) {
            throw new Error('Master password is required to decrypt API key');
        }

        try {
            const base64String = encryptedData.substring(this.prefix.length);
            const decoder = new TextDecoder();
            const combined = new Uint8Array(atob(base64String).split('').map(c => c.charCodeAt(0)));

            if (combined.length < 28) {
                throw new Error('Invalid or corrupted API key format.');
            }

            const salt = combined.slice(0, 16);
            const iv = combined.slice(16, 28);
            const encrypted = combined.slice(28);

            const key = await this.deriveKey(this.masterPassword, salt);

            const decrypted = await crypto.subtle.decrypt(
                { name: this.algorithmName, iv },
                key,
                encrypted
            );

            return decoder.decode(decrypted);
        } catch (error) {
            console.error('Decryption failed:', error);
            throw new Error('Failed to decrypt API key');
        }
    }

    /**
     * Export derived key material for safe session storage.
     * Stores the raw AES key bytes (NOT the password), so the service worker
     * can verify session continuity after a restart without persisting the password.
     * @returns {Promise<{salt: number[], key: number[]}>}
     */
    async exportDerivedKeyMaterial() {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const encoder = new TextEncoder();
        const keyMaterial = await crypto.subtle.importKey(
            'raw',
            encoder.encode(this.masterPassword),
            'PBKDF2',
            false,
            ['deriveKey']
        );
        const derivedKey = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
            keyMaterial,
            { name: this.algorithmName, length: this.keyLength },
            true,
            ['encrypt', 'decrypt']
        );
        const rawKey = await crypto.subtle.exportKey('raw', derivedKey);
        return {
            salt: Array.from(salt),
            key: Array.from(new Uint8Array(rawKey))
        };
    }

    /**
     * Reconstruct this instance from stored key material (no password needed).
     * NOTE: This sets a session-level _derivedKey used only for session continuity.
     * encryptApiKey/decryptApiKey still require masterPassword + per-key salts.
     * @param {{salt: number[], key: number[]}} keyMaterial
     */
    async initFromKeyMaterial(keyMaterial) {
        const rawKey = new Uint8Array(keyMaterial.key);
        this._derivedKey = await crypto.subtle.importKey(
            'raw',
            rawKey,
            { name: this.algorithmName, length: this.keyLength },
            false,
            ['encrypt', 'decrypt']
        );
    }

    /** Generate a secure master password if none exists */
    generateMasterPassword() {
        const array = new Uint8Array(32);
        crypto.getRandomValues(array);
        return btoa(String.fromCharCode(...array));
    }

    /** Check if data appears to be encrypted */
    isEncrypted(data) {
        return typeof data === 'string' && data.startsWith(this.prefix);
    }
}

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CryptoUtils;
} else {
    self.CryptoUtils = CryptoUtils;
}