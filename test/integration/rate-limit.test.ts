import { describe, expect, it } from "vitest";
import { prisma } from "../../src/config/db";
import { registerUser, useTestApi } from "./helpers";

const api = useTestApi();
const cronSecret = "integration-test-cron-secret";

async function login(email: string, password = "wrong-password") {
  const res = await fetch(`${api.origin()}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, retryAfter: res.headers.get("retry-after"), body: (await res.json()) as { error?: string } };
}

async function attempts(n: number, email: (i: number) => string) {
  const statuses: number[] = [];
  for (let i = 0; i < n; i++) statuses.push((await login(email(i))).status);
  return statuses;
}

describe("login rate limit per email", () => {
  it("allows 10 attempts in 15 minutes, then answers 429 even with the right password", async () => {
    const { credentials } = await registerUser(api);
    expect(await attempts(10, () => credentials.email)).toEqual(Array(10).fill(401));

    const blocked = await login(credentials.email, credentials.password);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.retryAfter)).toBeGreaterThan(14 * 60);
    expect(Number(blocked.retryAfter)).toBeLessThanOrEqual(15 * 60);
    expect(blocked.body.error).toBe("Too many attempts. Try again in 15 minutes.");
  });

  it("counts the email however it is typed", async () => {
    await attempts(10, (i) => (i % 2 ? "Thandi@Example.TEST" : "thandi@example.test"));
    expect((await login("THANDI@example.test")).status).toBe(429);
  });

  it("leaves other accounts alone", async () => {
    const { credentials } = await registerUser(api);
    await attempts(11, () => "someone-else@example.test");
    expect((await login(credentials.email, credentials.password)).status).toBe(200);
  });

  it("starts a fresh window once the old one has passed", async () => {
    const { credentials } = await registerUser(api);
    await attempts(11, () => credentials.email);
    await prisma.rateLimitBucket.updateMany({
      where: { key: `login-email:${credentials.email}` },
      data: { windowStart: new Date(Date.now() - 16 * 60 * 1000) },
    });
    expect((await login(credentials.email, credentials.password)).status).toBe(200);
  });

  it("never lets more than the limit through when attempts arrive at once", async () => {
    const results = await Promise.all(Array.from({ length: 16 }, () => login("burst@example.test")));
    expect(results.filter((r) => r.status === 429)).toHaveLength(6);
  });
});

describe("login rate limit per IP", () => {
  it("allows 30 attempts in 15 minutes from one address, whatever the email", async () => {
    expect(await attempts(30, (i) => `guess${i}@example.test`)).toEqual(Array(30).fill(401));
    expect((await login("one-more@example.test")).status).toBe(429);
  });
});

describe("register rate limit per IP", () => {
  it("allows 10 sign-ups an hour from one address", async () => {
    for (let i = 0; i < 10; i++) await registerUser(api);
    const res = await api.post("/auth/register", { email: "eleventh@example.test", password: "long-enough", name: "Eleventh" });
    expect(res.status).toBe(429);
    expect(res.body.error).toBe("Too many attempts. Try again in 60 minutes.");
  });
});

describe("keep-alive pruning", () => {
  it("deletes counts whose window started over a day ago and keeps recent ones", async () => {
    await prisma.rateLimitBucket.createMany({
      data: [
        { key: "login-ip:old", count: 5, windowStart: new Date(Date.now() - 25 * 60 * 60 * 1000) },
        { key: "login-ip:recent", count: 5, windowStart: new Date(Date.now() - 60 * 1000) },
      ],
    });
    const res = await fetch(`${api.origin()}/internal/keep-alive`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cronSecret}` },
    });
    expect(res.status).toBe(200);
    const keys = (await prisma.rateLimitBucket.findMany()).map((b) => b.key);
    expect(keys).toEqual(["login-ip:recent"]);
  });
});
