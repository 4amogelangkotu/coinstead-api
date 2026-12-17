import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import {
  bodyEmail,
  clientIp,
  rateLimit,
  tooManyAttemptsMessage,
  type HitBucket,
  type RateLimitRule,
} from "../../../src/middleware/rateLimit";

function fakeRequest(headers: Record<string, string | string[]> = {}, remoteAddress = "10.0.0.9", body?: unknown) {
  return { headers, socket: { remoteAddress }, body } as unknown as Request;
}

function fakeResponse() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      res.headers[name] = value;
      return res;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

const rule: RateLimitRule = { name: "test", limit: 3, windowSeconds: 900, key: () => "k" };

async function run(handlerRule: RateLimitRule, hit: HitBucket) {
  const res = fakeResponse();
  const next = vi.fn();
  await rateLimit(handlerRule, hit)(fakeRequest(), res as unknown as Response, next);
  return { res, next };
}

describe("tooManyAttemptsMessage", () => {
  it.each([
    [1, "Too many attempts. Try again in 1 second."],
    [45, "Too many attempts. Try again in 45 seconds."],
    [60, "Too many attempts. Try again in 1 minute."],
    [61, "Too many attempts. Try again in 2 minutes."],
    [900, "Too many attempts. Try again in 15 minutes."],
  ])("%i seconds -> %s", (seconds, message) => {
    expect(tooManyAttemptsMessage(seconds)).toBe(message);
  });
});

describe("clientIp", () => {
  it("ignores forwarding headers off Vercel, where a client could set them", () => {
    const req = fakeRequest({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.7" }, "127.0.0.1");
    expect(clientIp(req, false)).toBe("127.0.0.1");
  });

  it("uses Vercel's headers on Vercel, preferring x-vercel-forwarded-for", () => {
    const req = fakeRequest({ "x-vercel-forwarded-for": "198.51.100.4", "x-real-ip": "203.0.113.7" });
    expect(clientIp(req, true)).toBe("198.51.100.4");
  });

  it("takes the first address of a list", () => {
    expect(clientIp(fakeRequest({ "x-forwarded-for": " 203.0.113.7, 10.0.0.1" }), true)).toBe("203.0.113.7");
  });

  it("falls back to the socket address when Vercel sent no header", () => {
    expect(clientIp(fakeRequest({}, "10.0.0.9"), true)).toBe("10.0.0.9");
  });
});

describe("bodyEmail", () => {
  it("trims and lower-cases the email, as auth stores it", () => {
    expect(bodyEmail(fakeRequest({}, undefined, { email: "  Thandi@Example.TEST " }))).toBe("thandi@example.test");
  });

  it.each([undefined, {}, { email: 42 }, { email: "  " }])("is undefined for body %j", (body) => {
    expect(bodyEmail(fakeRequest({}, undefined, body))).toBeUndefined();
  });
});

describe("rateLimit", () => {
  it("lets requests through up to the limit", async () => {
    const hit = vi.fn<HitBucket>().mockResolvedValue({ count: 3, retryAfterSeconds: 600 });
    const { res, next } = await run(rule, hit);
    expect(hit).toHaveBeenCalledWith("test:k", 900);
    expect(next).toHaveBeenCalledWith();
    expect(res.statusCode).toBe(200);
  });

  it("answers 429 with Retry-After once over the limit", async () => {
    const { res, next } = await run(rule, async () => ({ count: 4, retryAfterSeconds: 600 }));
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(429);
    expect(res.headers["Retry-After"]).toBe("600");
    expect(res.body).toEqual({ error: "Too many attempts. Try again in 10 minutes." });
  });

  it("skips the rule when there is nothing to count by", async () => {
    const hit = vi.fn<HitBucket>();
    const { next } = await run({ ...rule, key: () => undefined }, hit);
    expect(hit).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it("fails open when the count can't be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { res, next } = await run(rule, async () => {
      throw new Error('relation "RateLimitBucket" does not exist');
    });
    expect(next).toHaveBeenCalledWith();
    expect(res.statusCode).toBe(200);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
