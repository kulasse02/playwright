import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveSessionCompatibility, sessionSupportsOrigin } from "../src/services/session.js";
import { loadSessionState, saveToDisk, getSessionPath } from "../src/services/session.js";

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

test("forceSession bypasses origin compatibility checks", () => {
  const storageState = {
    cookies: [{ name: "sid", value: "abc" }],
    origins: []
  };

  const hasSession = true;
  const targetOrigin = "https://mail.zoho.com";

  const useStorageState = resolveSessionCompatibility(storageState, hasSession, targetOrigin, true);

  assert.equal(useStorageState, true);
});

test("keeps exact origin matching behavior when targetOrigin is present", () => {
  const storageState = {
    cookies: [{ name: "sid", value: "abc" }],
    origins: [{ origin: "https://stockbit.com" }]
  };

  assert.equal(sessionSupportsOrigin(storageState, "https://stockbit.com"), true);
  assert.equal(sessionSupportsOrigin(storageState, "https://www.stockbit.com"), true);
});

test("rejects different sites even when hostname suffix looks similar", () => {
  const storageState = {
    cookies: [{ name: "sid", value: "abc" }],
    origins: [{ origin: "https://stockbit.com" }]
  };

  assert.equal(sessionSupportsOrigin(storageState, "https://badstockbit.com"), false);
});

test("saveToDisk writes the current context storageState to the requested session file", async () => {
  const sessionDir = path.join(process.cwd(), ".tmp-session-regression");
  fs.mkdirSync(sessionDir, { recursive: true });

  const context = {
    storageState: async ({ path: outPath }) => {
      const storageState = {
        cookies: [{ name: "sid", value: "abc" }],
        origins: [{ origin: "https://olympicgoes.com:82" }]
      };
      fs.writeFileSync(outPath, JSON.stringify(storageState));
      return storageState;
    }
  };

  const storageState = await saveToDisk(context, sessionDir, "olympicgoes");

  assert.deepEqual(storageState.origins, [{ origin: "https://olympicgoes.com:82" }]);
  assert.equal(fs.existsSync(getSessionPath(sessionDir, "olympicgoes")), true);

  fs.rmSync(sessionDir, { recursive: true, force: true });
});

test("loadSessionState returns the stored origins for the matching session file", () => {
  const sessionDir = path.join(process.cwd(), ".tmp-session-regression-load");
  fs.mkdirSync(sessionDir, { recursive: true });
  const file = getSessionPath(sessionDir, "olympicgoes");
  fs.writeFileSync(file, JSON.stringify({
    cookies: [{ name: "sid", value: "abc" }],
    origins: [{ origin: "https://olympicgoes.com:82" }]
  }));

  const storageState = loadSessionState(sessionDir, "olympicgoes");

  assert.deepEqual(storageState.origins, [{ origin: "https://olympicgoes.com:82" }]);

  fs.rmSync(sessionDir, { recursive: true, force: true });
});
