import { describe, expect, it } from "vitest";
import { useTestApi } from "./helpers";

const api = useTestApi();

function preflight(origin: string) {
  return fetch(`${api.origin()}/api/v1/accounts`, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" },
  });
}

describe("CORS", () => {
  it("lets the web app call the API from its own origin", async () => {
    const res = await preflight("https://coinstead-web.vercel.app");

    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://coinstead-web.vercel.app");
    expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
    expect(res.headers.get("vary")).toMatch(/Origin/);
  });

  it("gives other sites no CORS permission", async () => {
    const res = await preflight("https://evil.example");

    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers requests without an Origin as before (curl, the scheduler)", async () => {
    const res = await fetch(`${api.origin()}/health`);

    expect(res.status).toBe(200);
  });

  it("still serves a disallowed origin's simple request; the browser is what blocks it", async () => {
    const res = await fetch(`${api.origin()}/health`, { headers: { Origin: "https://evil.example" } });

    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});
