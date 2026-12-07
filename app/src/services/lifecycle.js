const activeBrowsers = new Set();

export function registerActiveBrowser(browser) {
  if (browser) {
    activeBrowsers.add(browser);
  }
}

export function unregisterActiveBrowser(browser) {
  if (browser) {
    activeBrowsers.delete(browser);
  }
}

export async function closeAllActiveBrowsers() {
  const browsers = [...activeBrowsers];
  activeBrowsers.clear();

  await Promise.allSettled(
    browsers.map(async (browser) => {
      try {
        await browser?.close?.();
      } catch {}
    })
  );
}

export async function closeExecutionResources(executionState) {
  if (!executionState) return;

  try {
    try {
      console.log("[PAGE CLOSE START]");
      console.log("[PAGE CLOSE]");
      await executionState.page?.close?.();
    } catch {}

    try {
      console.log("[CONTEXT CLOSE START]");
      console.log("[CONTEXT CLOSE]");
      await executionState.context?.close?.();
    } catch {}
  } finally {
    try {
      console.log("[BROWSER CLOSE START]");
      console.log("[BROWSER CLOSE]");
      await executionState.browser?.close?.();
    } catch {}
    unregisterActiveBrowser(executionState.browser);
  }
}

export async function saveSessionThenClose({
  context,
  browser,
  page,
  sessionFile,
  saveSession,
  saveToDisk,
  sessionDir,
  session,
  onSaveStart,
  onSaveComplete
}) {
  if (saveSession) {
    onSaveStart?.();
    const saveFn = saveToDisk || saveSession;
    await saveFn(context, sessionDir, session, sessionFile);
    onSaveComplete?.();
  }

  await closeExecutionResources({ page, context, browser });
}
