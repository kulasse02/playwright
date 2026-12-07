import test from "node:test";
import assert from "node:assert/strict";
import { executeSteps } from "../src/steps/index.js";
import { saveSessionThenClose } from "../src/services/lifecycle.js";
import { createExecutionState, deleteExecutionState } from "../src/services/execution.js";

test("saveSessionThenClose saves before closing resources when saveSession=true", async () => {
  const order = [];
  const context = {
    storageState: async ({ path }) => {
      order.push(`save:${path}`);
    }
  };
  const page = {
    close: async () => {
      order.push("page.close");
    }
  };
  const browser = {
    close: async () => {
      order.push("browser.close");
    }
  };

  await saveSessionThenClose({
    context,
    browser,
    page,
    saveSession: true,
    saveToDisk: async (ctx, sessionDir, session) => {
      order.push("save.start");
      await ctx.storageState({ path: `${sessionDir}/${session}.json` });
      order.push("save.complete");
    },
    sessionDir: "/tmp",
    session: "continuation"
  });

  assert.deepEqual(order, [
    "save.start",
    "save:/tmp/continuation.json",
    "save.complete",
    "page.close",
    "browser.close"
  ]);
});

test("saveSessionThenClose skips save when saveSession=false", async () => {
  const order = [];
  const context = {
    storageState: async () => {
      order.push("save");
    },
    close: async () => {
      order.push("context.close");
    }
  };
  const page = {
    close: async () => {
      order.push("page.close");
    }
  };
  const browser = {
    close: async () => {
      order.push("browser.close");
    }
  };

  await saveSessionThenClose({
    context,
    browser,
    page,
    saveSession: false,
    saveToDisk: async () => {
      order.push("saveToDisk");
    },
    sessionDir: "/tmp",
    session: "no-save"
  });

  assert.deepEqual(order, ["page.close", "context.close", "browser.close"]);
});

test("executeSteps keeps waiting executions alive and does not close resources", async () => {
  let pageClosed = false;
  let contextClosed = false;
  let browserClosed = false;

  const execution = createExecutionState({
    browser: {
      close: async () => {
        browserClosed = true;
      }
    },
    context: {
      close: async () => {
        contextClosed = true;
      },
      storageState: async () => ({})
    },
    page: {
      on: () => {},
      locator: () => ({
        waitFor: async () => {},
        click: async () => {},
        clear: async () => {},
        pressSequentially: async () => {}
      }),
      isClosed: () => pageClosed,
      close: async () => {
        pageClosed = true;
      }
    },
    steps: [
      { action: "waitForExternalInput", key: "otp", timeout: 1000 }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "waiting");
  assert.equal(pageClosed, false);
  assert.equal(contextClosed, false);
  assert.equal(browserClosed, false);

  deleteExecutionState(execution.executionId);
});

test("saveSession step waits for page to settle before persisting storageState", async () => {
  const order = [];
  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: {
      storageState: async (options = {}) => {
        order.push(`storageState:${options?.path || "in-memory"}`);
        return { cookies: [], origins: [] };
      }
    },
    page: {
      on: () => {},
      url: () => "https://olympicgoes.com:82/dashboard",
      waitForLoadState: async state => {
        order.push(`waitForLoadState:${state}`);
      },
      locator: () => ({
        waitFor: async () => {},
        click: async () => {},
        clear: async () => {},
        pressSequentially: async () => {}
      })
    },
    sessionFile: "/tmp/session.json",
    steps: [
      { action: "saveSession" }
    ],
    timeout: 1000
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(order, [
    "waitForLoadState:networkidle",
    "storageState:in-memory"
  ]);

  deleteExecutionState(execution.executionId);
});
