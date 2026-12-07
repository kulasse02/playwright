import fs from "fs";
import path from "path";

const objectIds = new WeakMap();
let nextObjectId = 1;

function getObjectId(obj) {
  if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return null;
  if (!objectIds.has(obj)) {
    objectIds.set(obj, nextObjectId++);
  }
  return objectIds.get(obj);
}

export function describeContext(context) {
  return `contextId=${getObjectId(context) ?? "unknown"}`;
}

export function describePage(page) {
  return `pageId=${getObjectId(page) ?? "unknown"}`;
}

export function describePageUrl(page) {
  try {
    return page?.url?.() ?? "";
  } catch {
    return "";
  }
}

export function describeContextPages(context) {
  return context?.pages?.() || [];
}

export function safeSessionName(name = "default") {
  return String(name).replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function getSessionPath(sessionDir, session) {
  return path.join(sessionDir, `${safeSessionName(session)}.json`);
}

export function sessionExists(sessionDir, session) {
  return fs.existsSync(getSessionPath(sessionDir, session));
}

function tryParseSessionContent(content) {
  try {
    return { data: JSON.parse(content), repaired: false };
  } catch (err) {
    const trimmed = content.trimEnd();
    if (trimmed.endsWith("}}")) {
      const candidate = trimmed.slice(0, -1);
      try {
        const parsed = JSON.parse(candidate);
        return { data: parsed, repaired: true, fixedContent: candidate };
      } catch {}
    }
    throw err;
  }
}

export function loadSessionState(sessionDir, session) {
  const file = getSessionPath(sessionDir, session);
  const bakFile = `${file}.bak`;

  if (!fs.existsSync(file)) {
    if (fs.existsSync(bakFile)) {
      try {
        const bakContent = fs.readFileSync(bakFile, "utf8");
        const parsedBak = tryParseSessionContent(bakContent);
        fs.writeFileSync(file, JSON.stringify(parsedBak.data, null, 2), "utf8");
        console.log(`[LOAD SESSION RECOVERED] Berhasil memulihkan session "${session}" dari backup (${bakFile})`);
        return parsedBak.data;
      } catch (bakErr) {
        console.warn(`[LOAD SESSION] File backup ${bakFile} juga tidak dapat dibaca: ${bakErr.message}`);
      }
    }
    return null;
  }

  try {
    const content = fs.readFileSync(file, "utf8");
    const parsed = tryParseSessionContent(content);
    if (parsed.repaired) {
      console.warn(`[LOAD SESSION REPAIR] File session "${session}" memiliki '}' berlebih di akhir, berhasil diperbaiki.`);
      try {
        fs.writeFileSync(file, JSON.stringify(parsed.data, null, 2), "utf8");
        fs.copyFileSync(file, bakFile);
      } catch (writeErr) {
        console.warn(`[LOAD SESSION REPAIR WRITE] Gagal menyimpan hasil perbaikan: ${writeErr.message}`);
      }
    }

    const storageState = parsed.data;
    console.log("[LOAD SESSION]", {
      session: safeSessionName(session),
      origins: Array.isArray(storageState.origins)
        ? storageState.origins.map(origin => origin?.origin).filter(Boolean)
        : []
    });
    return storageState;
  } catch (err) {
    console.error(`[LOAD SESSION ERROR] File session "${session}" (${file}) rusak: ${err.message}. Mencoba memulihkan dari backup...`);
    if (fs.existsSync(bakFile)) {
      try {
        const bakContent = fs.readFileSync(bakFile, "utf8");
        const parsedBak = tryParseSessionContent(bakContent);
        fs.writeFileSync(file, JSON.stringify(parsedBak.data, null, 2), "utf8");
        console.log(`[LOAD SESSION RECOVERED] Berhasil memulihkan session "${session}" dari backup (${bakFile})`);
        return parsedBak.data;
      } catch (bakErr) {
        console.error(`[LOAD SESSION BACKUP FAILED] File backup ${bakFile} juga rusak: ${bakErr.message}`);
      }
    }
    throw new Error(
      `Sesi "${session}" rusak dan tidak dapat dipulihkan dari backup (${err.message}). Perlu login ulang untuk memperbarui sesi.`
    );
  }
}

function extractStorageOrigins(storageState) {
  return Array.isArray(storageState?.origins)
    ? storageState.origins
        .map(origin => origin?.origin)
        .filter(Boolean)
    : [];
}

async function inspectWebStorage(page, origin) {
  try {
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    return await page.evaluate(() => {
      const localStorageKeys = Object.keys(localStorage);
      const sessionStorageKeys = Object.keys(sessionStorage);

      return {
        url: location.href,
        localStorageKeys,
        sessionStorageKeys
      };
    });
  } catch (err) {
    return {
      url: origin,
      error: err.message,
      localStorageKeys: [],
      sessionStorageKeys: []
    };
  }
}

export async function logSessionDiagnostics(context, storageState, label, origins = []) {
  console.log(`[SESSION DIAGNOSTICS] ${label}`);

  if (storageState) {
    console.log("[STORAGE STATE COOKIE COUNT]", Array.isArray(storageState.cookies) ? storageState.cookies.length : 0);
    console.log("[STORAGE STATE ORIGINS]", extractStorageOrigins(storageState));
  }

  const cookies = await context.cookies();

  console.log("[COOKIE COUNT]", cookies.length);

  for (const c of cookies) {
    if (c.domain.includes("stockbit")) {
      console.log("[COOKIE]", {
        name: c.name,
        domain: c.domain,
        expires: c.expires
      });
    }
  }

  const page = await context.newPage();
  try {
    for (const origin of origins) {
      const result = await inspectWebStorage(page, origin);
      console.log("[LOCALSTORAGE KEYS]", {
        origin,
        label,
        keys: result.localStorageKeys
      });
      console.log("[SESSIONSTORAGE KEYS]", {
        origin,
        label,
        keys: result.sessionStorageKeys
      });
      console.log("[WEB STORAGE]", {
        origin,
        label,
        url: result.url,
        localStorageKeys: result.localStorageKeys,
        sessionStorageKeys: result.sessionStorageKeys,
        error: result.error
      });
    }
  } finally {
    await page.close().catch(() => {});
  }
}

export function getSessionDebugInfo(sessionDir, session) {
  const file = getSessionPath(sessionDir, session);
  const exists = fs.existsSync(file);
  const debug = {
    session: safeSessionName(session),
    exists,
    file,
    cookies: 0,
    origins: 0,
    cookieDomains: [],
    originsList: [],
    lastModified: null,
    storageStateLoaded: false
  };

  if (!exists) return debug;

  try {
    const stat = fs.statSync(file);
    debug.lastModified = stat.mtime.toISOString();

    const storageState = JSON.parse(fs.readFileSync(file, "utf8"));
    debug.storageStateLoaded = true;
    debug.cookies = Array.isArray(storageState.cookies) ? storageState.cookies.length : 0;
    debug.origins = Array.isArray(storageState.origins) ? storageState.origins.length : 0;
    debug.cookieDomains = Array.isArray(storageState.cookies)
      ? [...new Set(storageState.cookies.map(cookie => cookie?.domain).filter(Boolean))]
      : [];
    debug.originsList = Array.isArray(storageState.origins)
      ? [...new Set(storageState.origins.map(origin => origin?.origin).filter(Boolean))]
      : [];
  } catch {
    debug.storageStateLoaded = false;
  }

  return debug;
}

export function getUrlOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function getOriginParts(origin) {
  try {
    const url = new URL(origin);
    return {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port
    };
  } catch {
    return null;
  }
}

function hostMatches(a, b) {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function sessionSupportsOrigin(storageState, origin) {
  if (!storageState || !origin) return false;

  const origins = Array.isArray(storageState.origins) ? storageState.origins : [];
  const target = getOriginParts(origin);
  if (!target) return false;

  return origins.some(entry => {
    const candidate = getOriginParts(entry?.origin);
    if (!candidate) return false;
    if (candidate.protocol !== target.protocol) return false;
    return hostMatches(candidate.hostname, target.hostname);
  });
}

export function resolveSessionCompatibility(storageState, hasSession, targetOrigin, forceSession = false) {
  if (forceSession) return hasSession;
  if (!hasSession) return false;
  if (targetOrigin == null) return true;

  return sessionSupportsOrigin(storageState, targetOrigin);
}

export function resolveSessionFilePath(sessionDirOrFile, session, sessionFile) {
  if (sessionFile) return sessionFile;
  if (session !== undefined && session !== null) {
    return getSessionPath(sessionDirOrFile, session);
  }
  return sessionDirOrFile;
}

function isProcessAlive(pid) {
  if (!pid || typeof pid !== "number") return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

export async function acquireSessionLock(filePath, { ttl = 30000, timeout = 10000, retryInterval = 100 } = {}) {
  const lockFile = `${filePath}.lock`;
  const startTime = Date.now();

  while (true) {
    try {
      const lockData = JSON.stringify({
        pid: process.pid,
        createdAt: Date.now()
      });
      fs.writeFileSync(lockFile, lockData, { flag: "wx" });

      return () => {
        try {
          if (fs.existsSync(lockFile)) {
            try {
              const data = JSON.parse(fs.readFileSync(lockFile, "utf8"));
              if (data.pid === process.pid) {
                fs.unlinkSync(lockFile);
              }
            } catch {
              fs.unlinkSync(lockFile);
            }
          }
        } catch (e) {
          console.warn("[SESSION LOCK RELEASE ERROR]", e.message);
        }
      };
    } catch (err) {
      if (err.code !== "EEXIST") {
        throw err;
      }

      let isStale = false;
      try {
        const stat = fs.statSync(lockFile);
        const age = Date.now() - stat.mtimeMs;
        if (age > ttl) {
          isStale = true;
        } else {
          try {
            const data = JSON.parse(fs.readFileSync(lockFile, "utf8"));
            if (data.pid && !isProcessAlive(data.pid)) {
              isStale = true;
            }
          } catch {
            if (age > 5000) isStale = true;
          }
        }
      } catch (statErr) {
        continue;
      }

      if (isStale) {
        console.warn(`[SESSION LOCK] Menghapus lock basi (stale lock): ${lockFile}`);
        try {
          fs.unlinkSync(lockFile);
          continue;
        } catch {
          // Process lain mungkin sudah menghapus
        }
      }

      if (Date.now() - startTime > timeout) {
        throw new Error(`Timeout saat menunggu lock file session: ${lockFile} (${timeout}ms)`);
      }

      await new Promise(resolve => setTimeout(resolve, retryInterval));
    }
  }
}

export async function saveSession(context, sessionDirOrFile, session, sessionFile) {
  const file = resolveSessionFilePath(sessionDirOrFile, session, sessionFile);
  const sessionName = session ? safeSessionName(session) : path.basename(file, ".json");
  const dir = path.dirname(file);

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  console.log("[SAVE SESSION START]", { session: sessionName, file });

  const releaseLock = await acquireSessionLock(file);
  const tmpFile = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;

  try {
    const storageState = await context.storageState();
    const serialized = JSON.stringify(storageState, null, 2);

    const fd = fs.openSync(tmpFile, "w");
    try {
      fs.writeSync(fd, serialized, 0, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }

    try {
      const writtenContent = fs.readFileSync(tmpFile, "utf8");
      JSON.parse(writtenContent);
    } catch (valErr) {
      console.error(`[SAVE SESSION VALIDATION ERROR] Hasil serialisasi tidak valid untuk ${file}: ${valErr.message}`);
      if (fs.existsSync(tmpFile)) {
        try { fs.unlinkSync(tmpFile); } catch {}
      }
      throw new Error(`Validasi JSON gagal untuk file session ${file}: ${valErr.message}`);
    }

    const bakFile = `${file}.bak`;
    if (fs.existsSync(file)) {
      try {
        const existingContent = fs.readFileSync(file, "utf8");
        JSON.parse(existingContent);
        fs.copyFileSync(file, bakFile);
      } catch (bakErr) {
        console.warn(`[SAVE SESSION BACKUP] File lama ${file} rusak, tidak menimpa ${bakFile}: ${bakErr.message}`);
      }
    }

    fs.renameSync(tmpFile, file);

    const pages = typeof context?.pages === "function" ? context.pages() : [];
    console.log("[SAVE SESSION]", {
      contextId: getObjectId(context) ?? "unknown",
      pageCount: pages.length,
      pageUrls: pages.map(page => {
        try { return page.url(); } catch { return ""; }
      }),
      cookieCount: Array.isArray(storageState?.cookies) ? storageState.cookies.length : 0,
      origins: Array.isArray(storageState?.origins)
        ? storageState.origins.map(origin => origin?.origin).filter(Boolean)
        : []
    });

    return storageState;
  } catch (err) {
    if (fs.existsSync(tmpFile)) {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
    throw err;
  } finally {
    releaseLock();
  }
}

export const saveToDisk = saveSession;

export function clearSession(sessionDir, session) {
  const file = getSessionPath(sessionDir, session);
  if (fs.existsSync(file)) fs.unlinkSync(file);
  const bakFile = `${file}.bak`;
  if (fs.existsSync(bakFile)) fs.unlinkSync(bakFile);
  const lockFile = `${file}.lock`;
  if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
}

export function listSessions(sessionDir) {
  if (!fs.existsSync(sessionDir)) return [];
  return fs.readdirSync(sessionDir)
    .filter(f => f.endsWith(".json"))
    .map(f => f.replace(/\.json$/, ""));
}
