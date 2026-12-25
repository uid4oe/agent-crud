import type { Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RateLimiter, RateLimitPresets } from "./rate-limiter.middleware.js";

function mockReq(ip = "127.0.0.1", headers: Record<string, string> = {}): Request {
  return { ip, headers, socket: { remoteAddress: ip } } as unknown as Request;
}

function mockRes(): Response & { _headers: Record<string, string> } {
  const headers: Record<string, string> = {};
  return {
    _headers: headers,
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response & { _headers: Record<string, string> };
}

describe("RateLimiter", () => {
  let limiter: RateLimiter;

  afterEach(() => {
    limiter?.destroy();
  });

  it("allows requests under the limit", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 3 });
    const mw = limiter.middleware();
    const next = vi.fn();
    const req = mockReq();

    mw(req, mockRes(), next);
    mw(req, mockRes(), next);
    mw(req, mockRes(), next);

    expect(next).toHaveBeenCalledTimes(3);
  });

  it("blocks requests over the limit with 429", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 2 });
    const mw = limiter.middleware();
    const next = vi.fn();
    const req = mockReq();

    mw(req, mockRes(), next);
    mw(req, mockRes(), next);

    const res = mockRes();
    mw(req, res, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "RATE_LIMITED" }),
      }),
    );
  });

  it("sets rate limit headers", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 5 });
    const mw = limiter.middleware();
    const res = mockRes();

    mw(mockReq(), res, vi.fn());

    expect(res.setHeader).toHaveBeenCalledWith("X-RateLimit-Limit", "5");
    expect(res.setHeader).toHaveBeenCalledWith("X-RateLimit-Remaining", "4");
    expect(res.setHeader).toHaveBeenCalledWith("X-RateLimit-Reset", expect.any(String));
  });

  it("sets Retry-After header on 429", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 1 });
    const mw = limiter.middleware();
    const req = mockReq();

    mw(req, mockRes(), vi.fn());

    const res = mockRes();
    mw(req, res, vi.fn());

    expect(res.setHeader).toHaveBeenCalledWith("Retry-After", expect.any(String));
  });

  it("tracks different IPs independently", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 1 });
    const mw = limiter.middleware();
    const next = vi.fn();

    mw(mockReq("10.0.0.1"), mockRes(), next);
    mw(mockReq("10.0.0.2"), mockRes(), next);

    expect(next).toHaveBeenCalledTimes(2);
  });

  it("ignores spoofed X-Forwarded-For headers and uses req.ip", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 1 });
    const mw = limiter.middleware();
    const next = vi.fn();

    const req1 = mockReq("127.0.0.1", { "x-forwarded-for": "1.2.3.4" });
    const req2 = mockReq("127.0.0.1", { "x-forwarded-for": "5.6.7.8" });

    mw(req1, mockRes(), next);
    const res2 = mockRes();
    mw(req2, res2, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(res2.status).toHaveBeenCalledWith(429);
  });

  it("bypasses limiting when enabled is false", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 1, enabled: false });
    const mw = limiter.middleware();
    const next = vi.fn();
    const req = mockReq();

    mw(req, mockRes(), next);
    mw(req, mockRes(), next);
    mw(req, mockRes(), next);

    expect(next).toHaveBeenCalledTimes(3);
    expect(limiter.check("client-1").allowed).toBe(true);
    expect(limiter.check("client-1").allowed).toBe(true);
  });

  it("respects skip function", () => {
    limiter = new RateLimiter({
      windowMs: 60000,
      maxRequests: 1,
      skip: (req) => req.ip === "10.0.0.99",
    });
    const mw = limiter.middleware();
    const next = vi.fn();

    mw(mockReq("10.0.0.99"), mockRes(), next);
    mw(mockReq("10.0.0.99"), mockRes(), next);
    mw(mockReq("10.0.0.99"), mockRes(), next);

    expect(next).toHaveBeenCalledTimes(3);
  });

  it("respects custom keyGenerator", () => {
    limiter = new RateLimiter({
      windowMs: 60000,
      maxRequests: 1,
      keyGenerator: () => "shared-key",
    });
    const mw = limiter.middleware();
    const next = vi.fn();

    mw(mockReq("10.0.0.1"), mockRes(), next);
    mw(mockReq("10.0.0.2"), mockRes(), next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("uses custom message on 429", () => {
    limiter = new RateLimiter({
      windowMs: 60000,
      maxRequests: 1,
      message: "Slow down!",
    });
    const mw = limiter.middleware();
    const req = mockReq();

    mw(req, mockRes(), vi.fn());
    const res = mockRes();
    mw(req, res, vi.fn());

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ message: "Slow down!" }),
      }),
    );
  });

  it("clears tracked entries on destroy()", () => {
    limiter = new RateLimiter({ windowMs: 60000, maxRequests: 1 });
    expect(limiter.check("ip-1").allowed).toBe(true);
    expect(limiter.check("ip-1").allowed).toBe(false);

    limiter.destroy();

    expect(limiter.check("ip-1").allowed).toBe(true);
  });

  it("caps store size by evicting expired and oldest entries under IP rotation", () => {
    vi.useFakeTimers();
    try {
      limiter = new RateLimiter({ windowMs: 1000, maxRequests: 1, maxEntries: 3 });

      expect(limiter.check("ip-1").allowed).toBe(true);
      vi.advanceTimersByTime(500);
      expect(limiter.check("ip-2").allowed).toBe(true);
      expect(limiter.check("ip-3").allowed).toBe(true);
      expect(limiter.size).toBe(3);

      // Adding a 4th key while all are active evicts the oldest key (ip-1)
      expect(limiter.check("ip-4").allowed).toBe(true);
      expect(limiter.size).toBe(3);

      // Rotating across many IPs never exceeds maxEntries
      for (let i = 5; i <= 25; i++) {
        limiter.check(`ip-${i}`);
        expect(limiter.size).toBeLessThanOrEqual(3);
      }

      // Expired entries are purged before evicting active entries
      vi.advanceTimersByTime(1500);
      expect(limiter.check("fresh-ip").allowed).toBe(true);
      expect(limiter.size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RateLimitPresets", () => {
  it("standard preset has 100 requests per minute", () => {
    const config = RateLimitPresets.standard();
    expect(config.maxRequests).toBe(100);
    expect(config.windowMs).toBe(60000);
  });

  it("ai preset has 10 requests per minute with custom message", () => {
    const config = RateLimitPresets.ai();
    expect(config.maxRequests).toBe(10);
    expect(config.message).toContain("AI");
  });
});
