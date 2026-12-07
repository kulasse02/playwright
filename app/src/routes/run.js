import { chromium } from "playwright-extra";
import stealth from "puppeteer-extra-plugin-stealth";
import { devices } from "playwright";
import fs from "fs";

// Enable stealth plugin
chromium.use(stealth());
import { createBrowserOptions, buildContextOptions, setupPage } from "../services/browser.js";
import {
  sessionExists,
  saveSession,
  saveToDisk,
  getSessionPath,
  loadSessionState,
  getUrlOrigin,
  sessionSupportsOrigin,
  resolveSessionCompatibility,
  describeContext,
  describePage
} from "../services/session.js";
import {
  createExecutionState,
  scheduleExecutionCleanup,
  getKeepAliveExecutionCount
} from "../services/execution.js";
import { executeSteps } from "../steps/index.js";
import config from "../config.js";
import {
  closeExecutionResources,
  registerActiveBrowser,
  unregisterActiveBrowser
} from "../services/lifecycle.js";
import { createConcurrencyLimiter } from "../services/concurrency.js";

const runLimiter = createConcurrencyLimiter({
  maxConcurrent: config.maxConcurrentRuns,
  maxQueueLength: config.maxQueueLength,
  queueTimeoutMs: config.queueTimeoutMs
});

export function buildRunResponse({ session, useStorageState, sessionIsCompatible, results, variables, status, executionId, waitKey }) {
  const response = {
    success: true,
    session,
    usedSession: useStorageState,
    sessionCompatible: sessionIsCompatible,
    results,
    variables
  };

  if (status === "waiting") {
    response.status = "waiting";
    response.executionId = executionId;
    response.waitKey = waitKey;
  }

  return response;
}

export default async function handleRun(req, res) {
  let input = req.body;

  // Handle case where body is an array (common with some integration tools like n8n)
  if (Array.isArray(input) && input.length > 0) {
    console.log("Menerima input sebagai array, mengambil elemen pertama.");
    input = input[0];
  }

  const {
    steps = [],
    session = "default",
    saveSession: shouldSaveSession = false,
    forceSession = false,
    keepAlive = false,
    headless = true,
    viewport,
    device,
    userAgent,
    timeout: rawTimeout = 30000
  } = input;
  const timeout = Number(rawTimeout) > 0 ? Number(rawTimeout) : 30000;

  console.log(`Menjalankan session: ${session} dengan ${steps.length} steps.`);

  if (!Array.isArray(steps) || steps.length === 0) {
    return res.status(400).json({ 
      success: false, 
      error: "steps harus berupa array dan tidak boleh kosong",
      receivedBody: req.body 
    });
  }

  const sessionFile = getSessionPath(config.sessionDir, session);
  const hasSession = sessionExists(config.sessionDir, session);
  const firstGotoStep = Array.isArray(steps) ? steps.find(step => step?.action === "goto" && step?.url) : null;
  const targetOrigin = firstGotoStep ? getUrlOrigin(firstGotoStep.url) : null;
  const storageState = hasSession ? loadSessionState(config.sessionDir, session) : null;
  console.log("SESSION FILE:", sessionFile);
  console.log("SESSION EXISTS:", hasSession);
  console.log("COOKIES COUNT:", storageState?.cookies?.length);
  console.log("ORIGINS COUNT:", storageState?.origins?.length);
  console.log("TARGET ORIGIN:", targetOrigin);
  console.log("SESSION ORIGINS:", storageState?.origins?.map(o => o.origin));
  const sessionIsCompatible =
    targetOrigin == null
      ? hasSession
      : sessionSupportsOrigin(storageState, targetOrigin);
  console.log("SESSION COMPATIBLE:", sessionIsCompatible);
  const useStorageState = resolveSessionCompatibility(storageState, hasSession, targetOrigin, forceSession);
  console.log("FORCE SESSION:", forceSession);
  console.log("USE STORAGE STATE:", useStorageState);
  if (targetOrigin == null && hasSession) {
    console.log("No target origin found, allowing stored session");
  }

  if (keepAlive && getKeepAliveExecutionCount() >= config.maxKeepAliveExecutions) {
    return res.status(503).json({
      success: false,
      error: `Batas maksimal eksekusi keepAlive aktif (${config.maxKeepAliveExecutions}) telah tercapai`,
      code: "KEEPALIVE_LIMIT_REACHED"
    });
  }

  try {
    await runLimiter.acquire();
  } catch (err) {
    if (err?.statusCode === 503) {
      return res.status(503).json({
        success: false,
        error: err.message,
        code: err.code
      });
    }
    throw err;
  }

  let browser = null;
  let state = null;
  let shouldCloseResources = true;
  let closeTarget = null;
  let hardLimitTimer = null;

  try {
    if (!keepAlive) {
      const hardLimitMs = Math.max(120000, timeout * (steps.length + 1));
      hardLimitTimer = setTimeout(() => {
        console.warn(`[HARD LIMIT] Menutup browser paksa setelah ${hardLimitMs}ms (session=${session})`);
        browser?.close?.().catch(() => {});
      }, hardLimitMs);
      hardLimitTimer.unref?.();
    }

    browser = await chromium.launch(createBrowserOptions(headless));
    registerActiveBrowser(browser);
    const contextOptions = buildContextOptions(device, devices, viewport, userAgent, useStorageState ? sessionFile : null);

    console.log("USING STORAGE STATE:", useStorageState);
    console.log("STORAGE FILE:", sessionFile);
    const context = await browser.newContext(contextOptions);
    console.log("[CONTEXT CREATED]", `${describeContext(context)}`);

    const page = await context.newPage();
    console.log("[PAGE CREATED]", `${describeContext(context)} ${describePage(page)} url=${page.url()}`);

    setupPage(page, timeout);

    state = {
      browser,
      page,
      pages: [page],
      currentPageIndex: 0,
      context,
      results: {},
      sessionFile,
      variables: {},
      steps,
      keepAlive,
      timeout,
      executionId: null,
      waitKey: null
    };
    closeTarget = state;

    if (keepAlive) {
      const execution = createExecutionState({
        browser,
        context,
        page,
        pages: [page],
        currentPageIndex: 0,
        currentStepIndex: 0,
        variables: {},
        results: state.results,
        steps,
        timeout,
        sessionFile,
        session,
        keepAlive: true,
        saveSession: shouldSaveSession
      });
      state.executionId = execution.executionId;
      state.currentStepIndex = execution.currentStepIndex;

      const result = await executeSteps(execution, steps, { timeout });
      if (result?.status === "waiting") {
        execution.waitKey = result.waitKey;
        scheduleExecutionCleanup(execution.executionId, result.timeout || timeout);
        res.json({
          success: true,
          status: "waiting",
          executionId: execution.executionId,
          waitKey: result.waitKey,
          variables: execution.variables
        });
        shouldCloseResources = false;
        return;
      }
    } else {
      await executeSteps(state, steps, { timeout });
    }

    console.log("[VARIABLES]", Object.keys(state.variables));
    console.log("[STATE VARIABLES]", state.variables);

    if (shouldSaveSession) {
      console.log("[SESSION SAVE START]", {
        browserConnected: browser?.isConnected?.(),
        pageClosed: state.page?.isClosed?.(),
        hasContext: !!context
      });
      console.log("[SAVE SESSION] starting");
      await saveSession(context, config.sessionDir, session);
      const savedSessionFile = getSessionPath(config.sessionDir, session);
      console.log("[SAVE SESSION NAME]", session);
      console.log("[SAVE SESSION PATH]", savedSessionFile);
      console.log("[SAVE SESSION EXISTS]", fs.existsSync(savedSessionFile));
      console.log("[SAVE SESSION SIZE]", fs.existsSync(savedSessionFile) ? fs.statSync(savedSessionFile).size : 0);
      if (!fs.existsSync(savedSessionFile)) {
        throw new Error(`storageState completed but session file was not created: ${savedSessionFile}`);
      }
      console.log("[SAVE SESSION] done");
      console.log("[SESSION SAVE COMPLETE]");
      state.results.sessionSaved = true;
    }

    res.json(buildRunResponse({
      session,
      useStorageState,
      sessionIsCompatible: hasSession ? sessionIsCompatible : false,
      results: state.results,
      variables: state.variables
    }));
  } catch (err) {
    console.log("[STATE VARIABLES]", state?.variables);

    res.status(500).json({
      success: false,
      session,
      usedSession: useStorageState,
      sessionCompatible: hasSession ? sessionIsCompatible : false,
      error: err.message,
      variables: state?.variables || {}
    });
  } finally {
    if (hardLimitTimer) {
      clearTimeout(hardLimitTimer);
      hardLimitTimer = null;
    }

    if (shouldCloseResources) {
      try {
        await closeExecutionResources(closeTarget || (browser ? { browser } : null));
      } catch {}

      try {
        await browser?.close?.().catch(() => {});
      } catch {}

      if (browser) {
        unregisterActiveBrowser(browser);
      }
    }

    runLimiter.release();
  }
}
