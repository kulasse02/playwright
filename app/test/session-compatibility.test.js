import test from "node:test";
import assert from "node:assert/strict";
import { resolveSessionCompatibility, sessionSupportsOrigin } from "../src/services/session.js";

test("allows stored session when targetOrigin is null and session exists", () => {
  const storageState = {
    cookies: [{ name: "sid", value: "abc" }],
    origins: [{ origin: "https://stockbit.com" }]
  };

  const hasSession = true;
  const targetOrigin = null;

  const sessionCompatible = targetOrigin == null ? hasSession : sessionSupportsOrigin(storageState, targetOrigin);
  const useStorageState = resolveSessionCompatibility(storageState, hasSession, targetOrigin);

  assert.equal(sessionCompatible, true);
  assert.equal(useStorageState, true);
});

test("keeps exact origin matching behavior when targetOrigin is present", () => {
  const storageState = {
    cookies: [{ name: "sid", value: "abc" }],
    origins: [{ origin: "https://stockbit.com" }]
  };

  assert.equal(sessionSupportsOrigin(storageState, "https://stockbit.com"), true);
  assert.equal(sessionSupportsOrigin(storageState, "https://www.stockbit.com"), false);
});
