import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { registerUser, useTestApi } from "./helpers";

const api = useTestApi();

describe("POST /auth/register", () => {
  it("creates a user and returns a token and profile without the password hash", async () => {
    const res = await api.post("/auth/register", { email: "thandi@example.test", password: "long-enough", name: "Thandi" });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe("string");
    expect(res.body.user).toEqual({
      id: expect.any(String),
      email: "thandi@example.test",
      name: "Thandi",
      currency: "ZAR",
      budgetCycleStartDay: 1,
    });
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
  });

  it("stores the email lower-cased and trimmed", async () => {
    const res = await api.post("/auth/register", { email: "Thandi@Example.TEST", password: "long-enough", name: "Thandi" });
    expect(res.body.user.email).toBe("thandi@example.test");
  });

  it("rejects a second account with the same email in any case", async () => {
    await registerUser(api, { email: "thandi@example.test" });
    const res = await api.post("/auth/register", { email: "THANDI@example.test", password: "long-enough", name: "Again" });
    expect(res.status).toBe(409);
  });

  it("validates the body", async () => {
    const res = await api.post("/auth/register", { email: "not-an-email", password: "short", name: "" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
    expect(Object.keys(res.body.details.fieldErrors)).toEqual(expect.arrayContaining(["body"]));
  });
});

describe("POST /auth/login", () => {
  it("logs in with the right password, ignoring email case", async () => {
    const { user } = await registerUser(api, { email: "sipho@example.test", password: "correct-password" });
    const res = await api.post("/auth/login", { email: "SIPHO@example.test", password: "correct-password" });

    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(user.id);
    expect(jwt.decode(res.body.token)).toMatchObject({ sub: user.id, email: "sipho@example.test" });
  });

  it("gives the same 401 for a wrong password and an unknown email", async () => {
    await registerUser(api, { email: "sipho@example.test", password: "correct-password" });

    const wrongPassword = await api.post("/auth/login", { email: "sipho@example.test", password: "wrong-password" });
    const unknownEmail = await api.post("/auth/login", { email: "nobody@example.test", password: "correct-password" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });
});

describe("protected routes", () => {
  it("require a bearer token", async () => {
    const res = await api.get("/accounts");
    expect(res.status).toBe(401);
  });

  it("reject a malformed token", async () => {
    const res = await api.get("/accounts", "not-a-jwt");
    expect(res.status).toBe(401);
  });

  it("reject a token signed with another secret", async () => {
    const { user } = await registerUser(api);
    const forged = jwt.sign({ sub: user.id, email: user.email }, "some-other-secret");
    const res = await api.get("/accounts", forged);
    expect(res.status).toBe(401);
  });

  it("reject an expired token", async () => {
    const { user } = await registerUser(api);
    const expired = jwt.sign({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!);
    const res = await api.get("/accounts", expired);
    expect(res.status).toBe(401);
  });

  it("accept a valid token", async () => {
    const { token } = await registerUser(api);
    const res = await api.get("/users/me", token);
    expect(res.status).toBe(200);
  });
});
