import { chromium, devices } from "playwright";
import fs from "fs";
import { createBrowserOptions, buildContextOptions, setupPage } from "../services/browser.js";
import {
  sessionExists,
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
  scheduleExecutionCleanup
} from "../services/execution.js";
import { executeSteps } from "../steps/index.js";
import config from "../config.js";
import { closeExecutionResources } from "../services/lifecycle.js";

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
  console.log("Headers received:", JSON.stringify(req.headers, null, 2));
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

  const browser = await chromium.launch(createBrowserOptions(headless));
  const contextOptions = buildContextOptions(device, devices, viewport, userAgent, useStorageState ? sessionFile : null);
  let state;
  let shouldCloseResources = false;
  let closeTarget = null;

  try {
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
    shouldCloseResources = true;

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
      await saveToDisk(context, config.sessionDir, session);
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
    if (shouldCloseResources) {
      await closeExecutionResources(closeTarget);
    }
  }
}
