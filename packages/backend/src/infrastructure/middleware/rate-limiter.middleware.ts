import type { NextFunction, Request, Response } from "express";
import type { RateLimitCheckResult, RateLimitEntry, RateLimiterConfig } from "./types.js";

const DEFAULT_MAX_ENTRIES = 10_000;

export class RateLimiter {
  private store = new Map<string, RateLimitEntry>();
  private cleanupInterval: NodeJS.Timeout;
  private readonly maxEntries: number;

  constructor(private readonly config: RateLimiterConfig) {
    this.maxEntries = Math.max(1, Math.floor(config.maxEntries ?? DEFAULT_MAX_ENTRIES));
    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);
    this.cleanupInterval.unref?.();
  }

  get size(): number {
    return this.store.size;
  }

  get message(): string {
    return this.config.message || "Too many requests, please try again later";
  }

  check(key: string): RateLimitCheckResult {
    const now = Date.now();

    if (this.config.enabled === false) {
      return {
        allowed: true,
        limit: this.config.maxRequests,
        remaining: this.config.maxRequests,
        resetTime: now + this.config.windowMs,
      };
    }

    const entry = this.store.get(key);

    if (!entry || now > entry.resetTime) {
      if (entry) {
        this.store.delete(key);
      }
      this.evictIfFull(now);
      const resetTime = now + this.config.windowMs;
      this.store.set(key, { count: 1, resetTime });
      return {
        allowed: true,
        limit: this.config.maxRequests,
        remaining: Math.max(0, this.config.maxRequests - 1),
        resetTime,
      };
    }

    if (entry.count >= this.config.maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetTime - now) / 1000));
      return {
        allowed: false,
        limit: this.config.maxRequests,
        remaining: 0,
        resetTime: entry.resetTime,
        retryAfter,
      };
    }

    entry.count++;
    return {
      allowed: true,
      limit: this.config.maxRequests,
      remaining: Math.max(0, this.config.maxRequests - entry.count),
      resetTime: entry.resetTime,
    };
  }

  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (this.config.enabled === false || this.config.skip?.(req)) {
        return next();
      }

      const key = this.config.keyGenerator
        ? this.config.keyGenerator(req)
        : this.getDefaultKey(req);

      const result = this.check(key);

      if (!result.allowed) {
        const retryAfter = result.retryAfter ?? 1;
        res.setHeader("Retry-After", retryAfter.toString());
        this.setRateLimitHeaders(res, 0, result.resetTime);
        res.status(429).json({
          error: {
            code: "RATE_LIMITED",
            message: this.message,
            retryAfter,
          },
        });
        return;
      }

      this.setRateLimitHeaders(res, result.remaining, result.resetTime);
      next();
    };
  }

  private getDefaultKey(req: Request): string {
    // Rely on Express's req.ip (respects trust proxy) rather than blindly trusting spoofable X-Forwarded-For
    return req.ip || req.socket.remoteAddress || "unknown";
  }

  private setRateLimitHeaders(res: Response, remaining: number, resetTime: number): void {
    res.setHeader("X-RateLimit-Limit", this.config.maxRequests.toString());
    res.setHeader("X-RateLimit-Remaining", Math.max(0, remaining).toString());
    res.setHeader("X-RateLimit-Reset", Math.ceil(resetTime / 1000).toString());
  }

  private evictIfFull(now: number): void {
    if (this.store.size < this.maxEntries) {
      return;
    }

    this.cleanup(now);

    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  private cleanup(now = Date.now()): void {
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.resetTime) {
        this.store.delete(key);
      }
    }
  }

  destroy(): void {
    clearInterval(this.cleanupInterval);
    this.store.clear();
  }
}

export const RateLimitPresets = {
  standard: (): RateLimiterConfig => ({
    windowMs: 60000,
    maxRequests: 100,
  }),
  ai: (): RateLimiterConfig => ({
    windowMs: 60000,
    maxRequests: 10,
    message: "AI rate limit exceeded. Please wait before sending more messages.",
  }),
};
