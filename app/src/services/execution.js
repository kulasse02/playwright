import { randomUUID } from "crypto";
import { closeExecutionResources } from "./lifecycle.js";

const executions = new Map();
const MAX_EXECUTION_LIFETIME_MS = Math.max(
  60000,
  parseInt(process.env.MAX_EXECUTION_LIFETIME_MS || "900000", 10) || 900000
);

async function cleanupAndCloseExecution(executionId, reason = "timeout") {
  const current = executions.get(executionId);
  if (!current) return;

  deleteExecutionState(executionId);

  try {
    console.log(`[CLEANUP:${reason}] executionId`, executionId);
    await closeExecutionResources(current);
  } catch {}
}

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
    maxLifetimeTimer: null,
    waitKey: null,
    cleanupCallbacks: []
  };

  if (state.keepAlive) {
    state.maxLifetimeTimer = setTimeout(() => {
      cleanupAndCloseExecution(executionId, "max-lifetime");
    }, MAX_EXECUTION_LIFETIME_MS);
    state.maxLifetimeTimer.unref?.();
  }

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
  if (state?.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  if (state?.maxLifetimeTimer) {
    clearTimeout(state.maxLifetimeTimer);
    state.maxLifetimeTimer = null;
  }
  console.log("[CLEANUP] executionId", executionId);
  executions.delete(executionId);
  return state || null;
}

export function scheduleExecutionCleanup(executionId, timeout) {
  const state = executions.get(executionId);
  if (!state) return;
  if (state.timer) clearTimeout(state.timer);

  const delayMs = Number(timeout) > 0 ? Number(timeout) : (state.timeout || 300000);
  state.timer = setTimeout(() => {
    cleanupAndCloseExecution(executionId, "idle-timeout");
  }, delayMs);
  state.timer.unref?.();
}

export async function closeAllExecutions() {
  const ids = [...executions.keys()];
  await Promise.allSettled(
    ids.map((executionId) => cleanupAndCloseExecution(executionId, "shutdown"))
  );
}

export function listExecutionIds() {
  return [...executions.keys()];
}

export function getKeepAliveExecutionCount() {
  let count = 0;
  for (const state of executions.values()) {
    if (state.keepAlive) count += 1;
  }
  return count;
}
