import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { prisma } from "../../src/config/db";
import { registerUser, useTestApi } from "./helpers";

const api = useTestApi();

async function login(email: string, password: string) {
  const res = await api.post("/auth/login", { email, password });
  return res.body.token as string;
}

const isSignedIn = async (token: string) => (await api.get("/users/me", token)).status === 200;

describe("token versions", () => {
  it("puts the user's token version in every token", async () => {
    const { token, credentials } = await registerUser(api);

    expect(jwt.decode(token)).toMatchObject({ ver: 0 });
    expect(jwt.decode(await login(credentials.email, credentials.password))).toMatchObject({ ver: 0 });
  });

  it("still accepts tokens issued before versions existed", async () => {
    const { user } = await registerUser(api);
    // No `ver` claim, as every token issued before this change.
    const legacy = jwt.sign({ sub: user.id, email: user.email }, process.env.JWT_SECRET!, { expiresIn: "1h" });

    expect(await isSignedIn(legacy)).toBe(true);
  });

  it("refuses a token whose user no longer exists", async () => {
    const { token, user } = await registerUser(api);
    await prisma.user.delete({ where: { id: user.id } });

    const res = await api.get("/users/me", token);

    expect(res.status).toBe(401);
  });
});

describe("POST /users/me/sign-out-everywhere", () => {
  it("signs out every session, this one included, until the next login", async () => {
    const { token: tabOne, credentials } = await registerUser(api);
    const tabTwo = await login(credentials.email, credentials.password);

    const res = await api.post("/users/me/sign-out-everywhere", undefined, tabOne);

    expect(res.status).toBe(204);
    expect(await isSignedIn(tabOne)).toBe(false);
    expect(await isSignedIn(tabTwo)).toBe(false);
    expect((await api.get("/users/me", tabOne)).body.error).toBe("This session has been signed out");

    const fresh = await login(credentials.email, credentials.password);
    expect(await isSignedIn(fresh)).toBe(true);
  });

  it("leaves other users signed in", async () => {
    const alice = await registerUser(api);
    const bob = await registerUser(api);

    await api.post("/users/me/sign-out-everywhere", undefined, alice.token);

    expect(await isSignedIn(bob.token)).toBe(true);
  });

  it("needs a valid session", async () => {
    expect((await api.post("/users/me/sign-out-everywhere")).status).toBe(401);
  });
});

describe("changing the password", () => {
  it("signs out other sessions and hands this one a fresh token", async () => {
    const { token: here, credentials } = await registerUser(api, { password: "old-password-1" });
    const elsewhere = await login(credentials.email, "old-password-1");

    const res = await api.post("/users/me/change-password", { currentPassword: "old-password-1", newPassword: "new-password-2" }, here);

    expect(res.status).toBe(200);
    expect(await isSignedIn(res.body.token)).toBe(true);
    expect(await isSignedIn(here)).toBe(false);
    expect(await isSignedIn(elsewhere)).toBe(false);
    expect((await api.post("/auth/login", { email: credentials.email, password: "old-password-1" })).status).toBe(401);
    expect(await isSignedIn(await login(credentials.email, "new-password-2"))).toBe(true);
  });

  it("answers a wrong current password with 400, leaving every session signed in", async () => {
    const { token, credentials } = await registerUser(api, { password: "old-password-1" });
    const elsewhere = await login(credentials.email, "old-password-1");

    const res = await api.post("/users/me/change-password", { currentPassword: "not-it", newPassword: "new-password-2" }, token);

    // 400, not 401: the web app treats a 401 on a signed-in request as "signed out".
    expect(res.status).toBe(400);
    expect(await isSignedIn(token)).toBe(true);
    expect(await isSignedIn(elsewhere)).toBe(true);
  });
});
