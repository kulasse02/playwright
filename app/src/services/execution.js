import { randomUUID } from "crypto";

const executions = new Map();

export function createExecutionState(data) {
  const executionId = randomUUID();
  const state = {
    executionId,
    browser: data.browser,
    context: data.context,
    page: data.page,
    pages: data.pages || [data.page],
    currentPageIndex: data.currentPageIndex ?? 0,
    currentStepIndex: data.currentStepIndex ?? 0,
    variables: data.variables || {},
    results: data.results || {},
    steps: data.steps || [],
    timeout: data.timeout || 300000,
    sessionFile: data.sessionFile || null,
    session: data.session || "default",
    saveSession: data.saveSession ?? false,
    keepAlive: data.keepAlive ?? false,
    timer: null,
    waitKey: null,
    cleanupCallbacks: []
  };

  executions.set(executionId, state);
  return state;
}

export function getExecutionState(executionId) {
  return executions.get(executionId) || null;
}

export function deleteExecutionState(executionId) {
  const state = executions.get(executionId);
  if (state?.cleanupCallbacks?.length) {
    for (const cleanup of state.cleanupCallbacks.splice(0)) {
      try {
        cleanup();
      } catch {}
    }
  }
  if (state?.timer) clearTimeout(state.timer);
  console.log("[CLEANUP] executionId", executionId);
  executions.delete(executionId);
  return state || null;
}

export function scheduleExecutionCleanup(executionId, timeout) {
  const state = executions.get(executionId);
  if (!state) return;
  if (state.timer) clearTimeout(state.timer);

  state.timer = setTimeout(async () => {
    const current = executions.get(executionId);
    if (!current) return;

    try {
      console.log("[CLEANUP] executionId", executionId);
      console.log("[BROWSER CLOSE]");
      await current.browser?.close?.();
    } catch {}

    executions.delete(executionId);
  }, timeout);
}

export function listExecutionIds() {
  return [...executions.keys()];
}
