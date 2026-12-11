import { describe, expect, it } from "vitest";
import { keepDatabaseAwake } from "../../src/jobs/keepDatabaseAwake";
import { registerUser, useTestApi } from "./helpers";

const api = useTestApi();

describe("keepDatabaseAwake", () => {
  it("runs a real query and reports the user count", async () => {
    expect(await keepDatabaseAwake()).toEqual({ users: 0 });

    await registerUser(api);
    await registerUser(api);

    expect(await keepDatabaseAwake()).toEqual({ users: 2 });
  });
});
