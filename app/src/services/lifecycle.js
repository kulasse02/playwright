export async function closeExecutionResources(executionState) {
  if (!executionState) return;

  console.log("[PAGE CLOSE START]");
  console.log("[PAGE CLOSE]");
  await executionState.page?.close?.().catch(() => {});

  console.log("[CONTEXT CLOSE START]");
  console.log("[CONTEXT CLOSE]");
  await executionState.context?.close?.().catch(() => {});

  console.log("[BROWSER CLOSE START]");
  console.log("[BROWSER CLOSE]");
  await executionState.browser?.close?.().catch(() => {});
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
    await saveToDisk(context, sessionDir, session, sessionFile);
    onSaveComplete?.();
  }

  await closeExecutionResources({ page, context, browser });
}
