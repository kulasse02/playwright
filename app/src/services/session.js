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

export function loadSessionState(sessionDir, session) {
  const file = getSessionPath(sessionDir, session);
  if (!fs.existsSync(file)) return null;

  try {
    const storageState = JSON.parse(fs.readFileSync(file, "utf8"));
    console.log("[LOAD SESSION]", {
      session: safeSessionName(session),
      origins: Array.isArray(storageState.origins)
        ? storageState.origins.map(origin => origin?.origin).filter(Boolean)
        : []
    });
    return storageState;
  } catch (err) {
    throw new Error(`Gagal membaca session ${session}: ${err.message}`);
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

export function saveToDisk(context, sessionDir, session) {
  const sessionName = safeSessionName(session);
  const file = getSessionPath(sessionDir, session);
  const pages = typeof context?.pages === "function" ? context.pages() : [];

  console.log("[SAVE SESSION NAME]", sessionName);
  console.log("[SAVE SESSION PATH]", file);
  console.log("[SAVE SESSION EXISTS]", fs.existsSync(file));
  console.log("[SAVE SESSION SIZE]", fs.existsSync(file) ? fs.statSync(file).size : 0);

  return context.storageState({ path: file }).then(storageState => {
    console.log("[SAVE SESSION]", {
      contextId: getObjectId(context) ?? "unknown",
      pageCount: pages.length,
      pageUrls: pages.map(page => {
        try {
          return page.url();
        } catch {
          return "";
        }
      }),
      cookieCount: Array.isArray(storageState?.cookies) ? storageState.cookies.length : 0,
      origins: Array.isArray(storageState?.origins)
        ? storageState.origins.map(origin => origin?.origin).filter(Boolean)
        : []
    });
    console.log("[STORAGE STATE RAW]", JSON.stringify(storageState, null, 2));
    return storageState;
  });
}

export function clearSession(sessionDir, session) {
  const file = getSessionPath(sessionDir, session);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

export function listSessions(sessionDir) {
  if (!fs.existsSync(sessionDir)) return [];
  return fs.readdirSync(sessionDir)
    .filter(f => f.endsWith(".json"))
    .map(f => f.replace(/\.json$/, ""));
}
