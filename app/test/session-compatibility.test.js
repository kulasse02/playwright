import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveSessionCompatibility, sessionSupportsOrigin } from "../src/services/session.js";
import { loadSessionState, saveSession, saveToDisk, getSessionPath } from "../src/services/session.js";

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

test("saveToDisk and saveSession write the current context storageState atomically to the requested session file", async () => {
  const sessionDir = path.join(process.cwd(), ".tmp-session-regression");
  fs.mkdirSync(sessionDir, { recursive: true });

  const context = {
    storageState: async (options = {}) => {
      const storageState = {
        cookies: [{ name: "sid", value: "abc" }],
        origins: [{ origin: "https://olympicgoes.com:82" }]
      };
      if (options?.path) {
        fs.writeFileSync(options.path, JSON.stringify(storageState));
      }
      return storageState;
    }
  };

  const storageState = await saveSession(context, sessionDir, "olympicgoes");

  assert.deepEqual(storageState.origins, [{ origin: "https://olympicgoes.com:82" }]);
  assert.equal(fs.existsSync(getSessionPath(sessionDir, "olympicgoes")), true);

  // Verifikasi file backup dibuat saat penulisan kedua
  const updatedContext = {
    storageState: async () => ({
      cookies: [{ name: "sid", value: "xyz" }],
      origins: [{ origin: "https://olympicgoes.com:82" }]
    })
  };
  await saveSession(updatedContext, sessionDir, "olympicgoes");

  const sessionFile = getSessionPath(sessionDir, "olympicgoes");
  const bakFile = `${sessionFile}.bak`;
  assert.equal(fs.existsSync(bakFile), true);

  const bakContent = JSON.parse(fs.readFileSync(bakFile, "utf8"));
  assert.equal(bakContent.cookies[0].value, "abc");

  const currentContent = JSON.parse(fs.readFileSync(sessionFile, "utf8"));
  assert.equal(currentContent.cookies[0].value, "xyz");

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

test("loadSessionState recovers from .bak when main session file is corrupt", () => {
  const sessionDir = path.join(process.cwd(), ".tmp-session-regression-recover");
  fs.mkdirSync(sessionDir, { recursive: true });
  const file = getSessionPath(sessionDir, "corrupt_session");
  const bakFile = `${file}.bak`;

  // Tulis file utama yang rusak total
  fs.writeFileSync(file, '{"cookies": INVALID_SYNTAX');
  // Tulis file backup yang valid
  fs.writeFileSync(bakFile, JSON.stringify({
    cookies: [{ name: "sid", value: "recovered" }],
    origins: [{ origin: "https://stockbit.com" }]
  }));

  const state = loadSessionState(sessionDir, "corrupt_session");
  assert.equal(state.cookies[0].value, "recovered");

  // File utama harus sudah dipulihkan dan valid
  const repairedContent = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(repairedContent.cookies[0].value, "recovered");

  fs.rmSync(sessionDir, { recursive: true, force: true });
});

test("loadSessionState repairs trailing bracket automatically when backup is missing", () => {
  const sessionDir = path.join(process.cwd(), ".tmp-session-regression-trailing");
  fs.mkdirSync(sessionDir, { recursive: true });
  const file = getSessionPath(sessionDir, "trailing_session");

  // Tulis file utama yang berlebih '}}' di akhir
  fs.writeFileSync(file, '{"cookies": [{"name": "sid", "value": "repaired"}], "origins": []}}');

  const state = loadSessionState(sessionDir, "trailing_session");
  assert.equal(state.cookies[0].value, "repaired");

  // Verifikasi file di disk sekarang valid JSON
  const diskState = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(diskState.cookies[0].value, "repaired");

  fs.rmSync(sessionDir, { recursive: true, force: true });
});
