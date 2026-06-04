import fs from "fs";
import { executeSteps } from "../steps/index.js";
import { getExecutionState, deleteExecutionState, scheduleExecutionCleanup } from "../services/execution.js";
import { getSessionPath, saveToDisk } from "../services/session.js";
import { describeContext, describePage } from "../services/session.js";
import { closeExecutionResources } from "../services/lifecycle.js";
import config from "../config.js";

export default async function handleRunContinue(req, res) {
  const { executionId, inputs = {} } = req.body || {};

  if (!executionId) {
    return res.status(400).json({
      success: false,
      error: "executionId wajib diisi"
    });
  }

  const execution = getExecutionState(executionId);
  if (!execution) {
    return res.status(404).json({
      success: false,
      error: "Execution tidak ditemukan atau sudah expired"
    });
  }

  console.log("[STEP START]", `step=runContinue contextId=${describeContext(execution.context)} pageId=${describePage(execution.page)} url=${execution.page?.url?.() || ""}`);

  execution.page.on("framenavigated", frame => {
    console.log("[NAVIGATED]", frame.url());
  });

  execution.page.on("dialog", async dialog => {
    try {
      console.log("[DIALOG TYPE]", dialog.type());
      console.log("[DIALOG MESSAGE]", dialog.message());

      if (dialog.type() === "beforeunload") {
        await dialog.dismiss();
        return;
      }

      await dialog.accept();
    } catch (e) {
      // Dialog may have been dismissed already — safe to ignore
    }
  });

  execution.page.on("requestfailed", request => {
    console.log("[REQUEST FAILED]", request.url(), request.failure()?.errorText);
  });

  execution.page.on("console", msg => {
    if (msg.type() === "error") {
      console.log("[PAGE ERROR]", msg.text());
    }
  });

  const logLeaveModalIfPresent = async () => {
    const stayHereVisible = await execution.page.getByText("Stay Here", { exact: true }).isVisible().catch(() => false);
    if (stayHereVisible) {
      console.log("[LEAVE MODAL DETECTED]");
      const modalInfo = await execution.page.evaluate(() => {
        const stayHere = [...document.querySelectorAll("button, [role='button'], div, span, a")]
          .find(el => (el.textContent || "").trim() === "Stay Here");

        if (!stayHere) return null;

        const trigger = stayHere.closest("[class], [data-testid], [role='dialog']") || stayHere.parentElement;
        return {
          stayHere: stayHere.outerHTML,
          trigger: trigger ? trigger.outerHTML : null
        };
      }).catch(() => null);
      console.log("[LEAVE MODAL TRIGGER]", modalInfo);
    }
  };

  const closeExecutionResources = async (executionState) => {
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
  };

  await logLeaveModalIfPresent();

  if (execution.timer) {
    clearTimeout(execution.timer);
    execution.timer = null;
  }

  execution.variables = {
    ...(execution.variables || {}),
    ...(inputs || {})
  };
  let shouldCloseResources = true;

  try {
    const result = await executeSteps(execution, execution.steps, { timeout: execution.timeout });

    if (result?.status === "waiting") {
      scheduleExecutionCleanup(execution.executionId, result.timeout || execution.timeout);
      shouldCloseResources = false;
      return res.json({
        success: true,
        status: "waiting",
        executionId: execution.executionId,
        waitKey: result.waitKey,
        variables: execution.variables
      });
    }

    if (execution.saveSession) {
      console.log("[SESSION SAVE START]", {
        browserConnected: execution.browser?.isConnected?.(),
        pageClosed: execution.page?.isClosed?.(),
        hasContext: !!execution.context
      });
      console.log("[SAVE SESSION] starting");
      console.log("[EXECUTION SESSION]", execution.session);
      await saveToDisk(execution.context, config.sessionDir, execution.session);
      const savedSessionFile = getSessionPath(config.sessionDir, execution.session);
      console.log("[SAVE SESSION NAME]", execution.session);
      console.log("[SAVE SESSION PATH]", savedSessionFile);
      console.log("[SAVE SESSION EXISTS]", fs.existsSync(savedSessionFile));
      console.log("[SAVE SESSION SIZE]", fs.existsSync(savedSessionFile) ? fs.statSync(savedSessionFile).size : 0);
      if (!fs.existsSync(savedSessionFile)) {
        throw new Error(`storageState completed but session file was not created: ${savedSessionFile}`);
      }
      console.log("[SAVE SESSION] done");
      console.log("[SESSION SAVE COMPLETE]");
    }
    console.log("[VARIABLES]", Object.keys(execution.variables || {}));
    deleteExecutionState(execution.executionId);

    return res.json({
      success: true,
      session: execution.session,
      usedSession: true,
      sessionCompatible: true,
      results: execution.results,
      variables: execution.variables
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message,
      variables: execution?.variables || {}
    });
  } finally {
    if (shouldCloseResources) {
      await closeExecutionResources(execution);
      deleteExecutionState(execution.executionId);
    }
  }
}
