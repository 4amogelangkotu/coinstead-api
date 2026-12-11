import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { app } from "../../src/app";
import { prisma } from "../../src/config/db";
import { assertLocalDatabaseUrl } from "./testDatabase";

export interface ApiResponse<T = any> {
  status: number;
  body: T;
}

export interface Api {
  get<T = any>(path: string, token?: string): Promise<ApiResponse<T>>;
  post<T = any>(path: string, body?: unknown, token?: string): Promise<ApiResponse<T>>;
  patch<T = any>(path: string, body?: unknown, token?: string): Promise<ApiResponse<T>>;
  delete<T = any>(path: string, token?: string): Promise<ApiResponse<T>>;
  /** The test server's origin (no /api/v1), for routes outside the API. */
  origin(): string;
}

async function resetDatabase() {
  assertLocalDatabaseUrl(process.env.DATABASE_URL);
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

/**
 * Starts the real Express app on a random port for this test file and empties
 * the database before each test. Returns a small fetch-based client for /api/v1.
 */
export function useTestApi(): Api {
  let server: Server;
  let origin = "";
  let baseUrl = "";

  beforeAll(async () => {
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    baseUrl = `${origin}/api/v1`;
  });

  beforeEach(resetDatabase);

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  async function request(method: string, path: string, body?: unknown, token?: string): Promise<ApiResponse> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  }

  return {
    get: (path, token) => request("GET", path, undefined, token),
    post: (path, body, token) => request("POST", path, body, token),
    patch: (path, body, token) => request("PATCH", path, body, token),
    delete: (path, token) => request("DELETE", path, undefined, token),
    origin: () => origin,
  };
}

let userCounter = 0;

export async function registerUser(api: Api, overrides: { email?: string; password?: string; name?: string } = {}) {
  userCounter += 1;
  const credentials = {
    email: overrides.email ?? `user${userCounter}@example.test`,
    password: overrides.password ?? "correct-horse-battery",
    name: overrides.name ?? `User ${userCounter}`,
  };
  const res = await api.post("/auth/register", credentials);
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token as string, user: res.body.user, credentials };
}

export async function createAccount(api: Api, token: string, data: { name?: string; type?: string; balance?: number } = {}) {
  const res = await api.post("/accounts", { name: data.name ?? "Cheque", type: data.type ?? "CHECKING", balance: data.balance ?? 0 }, token);
  if (res.status !== 201) throw new Error(`create account failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; name: string; type: string; balance: string };
}

export async function createCategory(api: Api, token: string, data: { name?: string; type?: "INCOME" | "EXPENSE" } = {}) {
  const res = await api.post("/categories", { name: data.name ?? "Groceries", type: data.type ?? "EXPENSE" }, token);
  if (res.status !== 201) throw new Error(`create category failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; name: string };
}

export async function balanceOf(api: Api, token: string, accountId: string): Promise<number> {
  const res = await api.get(`/accounts/${accountId}`, token);
  if (res.status !== 200) throw new Error(`get account failed: ${res.status}`);
  return Number(res.body.balance);
}
