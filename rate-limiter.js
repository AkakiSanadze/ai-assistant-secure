/**
 * Rate Limiter Utility
 * Prevents API abuse and cost overruns
 */

class RateLimiter {
    constructor(maxRequests = 20, windowMs = 60000) {
        this.maxRequests = maxRequests;
        this.windowMs = windowMs;
        this.requests = [];
        this.warningThreshold = 0.8; // Warn at 80% of limit
    }

    /**
     * Check if request is within rate limit
     * @throws {Error} if rate limit exceeded
     * @returns {Object} { allowed: boolean, remaining: number, resetIn: number }
     */
    async checkLimit() {
        const now = Date.now();

        // Remove requests outside the current window
        this.requests = this.requests.filter(time => now - time < this.windowMs);

        if (this.requests.length >= this.maxRequests) {
            const oldestRequest = this.requests[0]; // Array is always in chronological order
            const resetIn = this.windowMs - (now - oldestRequest);

            throw new Error(
                `Rate limit exceeded. Please wait ${Math.ceil(resetIn / 1000)} seconds. ` +
                `(${this.maxRequests} requests per ${this.windowMs / 1000} seconds)`
            );
        }

        // Add current request
        this.requests.push(now);

        const remaining = this.maxRequests - this.requests.length;
        const oldestInWindow = this.requests.length > 0 ? this.requests[0] : now;
        const resetIn = this.windowMs - (now - oldestInWindow);

        // Check if approaching limit
        const isNearLimit = remaining <= (this.maxRequests * (1 - this.warningThreshold));

        return {
            allowed: true,
            remaining: remaining,
            resetIn: Math.ceil(resetIn / 1000),
            warning: isNearLimit ? `Approaching rate limit: ${remaining} requests remaining` : null
        };
    }

    /**
     * Reset the rate limiter
     */
    reset() {
        this.requests = [];
    }

    /**
     * Get current status without making a request
     */
    getStatus() {
        const now = Date.now();
        this.requests = this.requests.filter(time => now - time < this.windowMs);

        const remaining = this.maxRequests - this.requests.length;
        const oldestInWindow = this.requests.length > 0 ? this.requests[0] : now;
        const resetIn = this.windowMs - (now - oldestInWindow);

        return {
            used: this.requests.length,
            remaining: remaining,
            limit: this.maxRequests,
            resetIn: Math.ceil(resetIn / 1000)
        };
    }
}

/**
 * Global Rate Limiter Manager
 * Manages multiple rate limiters for different resources
 */
class RateLimiterManager {
    constructor() {
        this.limiters = new Map();

        // Default limits
        this.defaultLimits = {
            'api_calls': { maxRequests: 20, windowMs: 60000 },      // 20 per minute
            'api_global': { maxRequests: 100, windowMs: 3600000 },  // 100 per hour
            'tts': { maxRequests: 10, windowMs: 60000 },            // 10 per minute
            'web_search': { maxRequests: 5, windowMs: 60000 }       // 5 per minute
        };

        this.initializeLimiters();
    }

    /**
     * Initialize rate limiters
     */
    initializeLimiters() {
        for (const [key, config] of Object.entries(this.defaultLimits)) {
            this.limiters.set(key, new RateLimiter(config.maxRequests, config.windowMs));
        }
    }

    /**
     * Check rate limit for a specific resource
     */
    async checkLimit(resource) {
        if (!this.limiters.has(resource)) {
            console.warn(`No rate limiter configured for resource: ${resource}`);
            return { allowed: true, remaining: Infinity, resetIn: 0 };
        }

        return await this.limiters.get(resource).checkLimit();
    }

    /**
     * Get status for a specific resource
     */
    getStatus(resource) {
        if (!this.limiters.has(resource)) {
            return { used: 0, remaining: Infinity, limit: Infinity, resetIn: 0 };
        }

        return this.limiters.get(resource).getStatus();
    }

    /**
     * Get status for all resources
     */
    getAllStatus() {
        const status = {};
        for (const [resource, limiter] of this.limiters.entries()) {
            status[resource] = limiter.getStatus();
        }
        return status;
    }

    /**
     * Reset a specific resource limiter
     */
    reset(resource) {
        if (this.limiters.has(resource)) {
            this.limiters.get(resource).reset();
        }
    }

    /**
     * Reset all limiters
     */
    resetAll() {
        for (const limiter of this.limiters.values()) {
            limiter.reset();
        }
    }

    /**
     * Add or update a custom rate limiter
     */
    setLimiter(resource, maxRequests, windowMs) {
        this.limiters.set(resource, new RateLimiter(maxRequests, windowMs));
    }
}

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { RateLimiter, RateLimiterManager };
} else {
    self.RateLimiter = RateLimiter;
    self.RateLimiterManager = RateLimiterManager;
}
