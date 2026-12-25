import type { Request } from "express";

export interface RequestContext {
  requestId: string;
  startTime: number;
  path: string;
  method: string;
}

export interface RateLimiterConfig {
  windowMs: number;
  maxRequests: number;
  maxEntries?: number;
  message?: string;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
  enabled?: boolean;
}

export interface RateLimitEntry {
  count: number;
  resetTime: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetTime: number;
  retryAfter?: number;
}
