import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createExecutionState, deleteExecutionState, getExecutionState } from "../src/services/execution.js";
import { getSessionPath } from "../src/services/session.js";
import { executeSteps } from "../src/steps/index.js";
import { buildRunResponse } from "../src/routes/run.js";

function createFakeLocator() {
  return {
    waitFor: async () => {},
    click: async () => {},
    clear: async () => {},
    pressSequentially: async value => {
      createFakeLocator.calls.push(value);
    }
  };
}
createFakeLocator.calls = [];

test("waitForExternalInput pauses execution and keeps state in memory", async () => {
  const browser = { close: async () => {} };
  const context = { storageState: async () => ({}) };
  const page = {
    on: () => {},
    locator: () => createFakeLocator()
  };

  const execution = createExecutionState({
    browser,
    context,
    page,
    steps: [
      { action: "waitForExternalInput", key: "stockbit_otp", timeout: 1000 }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "waiting");
  assert.equal(result.waitKey, "stockbit_otp");
  assert.equal(getExecutionState(execution.executionId) !== null, true);

  deleteExecutionState(execution.executionId);
});

test("typeVariable uses stored variable value", async () => {
  const calls = [];
  const locator = {
    waitFor: async () => {},
    click: async () => {},
    clear: async () => {},
    pressSequentially: async value => {
      calls.push(value);
    }
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      locator: () => locator,
      url: () => "https://example.com",
      waitForTimeout: async () => {}
    },
    variables: { stockbit_otp: "123456" },
    steps: [{ action: "typeVariable", selector: "#otp", variable: "stockbit_otp" }],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(calls, ["123456"]);

  deleteExecutionState(execution.executionId);
});

test("pressKey presses Enter without requiring a selector", async () => {
  const presses = [];
  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      keyboard: {
        press: async (key, options) => {
          presses.push({ key, options });
        }
      },
      locator: () => ({
        waitFor: async () => {},
        click: async () => {},
        clear: async () => {},
        pressSequentially: async () => {}
      })
    },
    steps: [{ action: "pressKey" }],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(presses, [{ key: "Enter", options: { timeout: 1000 } }]);

  deleteExecutionState(execution.executionId);
});

test("frameFill fills an element inside an iframe", async () => {
  const fills = [];
  const frameLocator = {
    locator: selector => ({
      fill: async value => {
        fills.push({ selector, value });
      }
    })
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      frameLocator: () => frameLocator,
      locator: () => ({
        waitFor: async () => {},
        click: async () => {},
        clear: async () => {},
        pressSequentially: async () => {}
      })
    },
    steps: [
      {
        action: "frameFill",
        frame: "iframe.ze_area",
        selector: "body",
        value: "Halo dari iframe"
      }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(fills, [
    { selector: "body", value: "Halo dari iframe" }
  ]);

  deleteExecutionState(execution.executionId);
});

test("captureRequestHeader stores matching request header into variables", async () => {
  const listeners = new Map();
  const page = {
    on: (event, handler) => {
      listeners.set(event, handler);
    },
    off: (event, handler) => {
      if (listeners.get(event) === handler) {
        listeners.delete(event);
      }
    },
    waitForTimeout: async () => {
      const requestHandler = listeners.get("request");
      if (requestHandler) {
        requestHandler({
          url: () => "https://exodus.stockbit.com/company-price-feed/v2/orderbook/companies/ABC",
          headers: () => ({ authorization: "Bearer eyJ.test.token" })
        });
      }
    },
    locator: () => ({
      waitFor: async () => {},
      click: async () => {},
      clear: async () => {},
      pressSequentially: async () => {}
    })
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page,
    steps: [
      {
        action: "captureRequestHeader",
        matchUrl: "https://exodus.stockbit.com/company-price-feed/v2/orderbook/companies",
        header: "authorization",
        variable: "stockbit_bearer"
      },
      { action: "wait", ms: 1 }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(execution.variables.stockbit_bearer, ["Bearer eyJ.test.token"]);

  deleteExecutionState(execution.executionId);
});

test("captureRequestHeader stores unique bearer tokens only", async () => {
  const requests = [
    "Bearer AAA",
    "Bearer AAA",
    "Bearer BBB",
    "Bearer AAA",
    "Bearer CCC"
  ];
  const listeners = new Map();
  const page = {
    on: (event, handler) => {
      listeners.set(event, handler);
    },
    off: (event, handler) => {
      if (listeners.get(event) === handler) {
        listeners.delete(event);
      }
    },
    waitForTimeout: async () => {
      const requestHandler = listeners.get("request");
      if (!requestHandler) return;
      for (const authorization of requests) {
        requestHandler({
          url: () => "https://exodus.stockbit.com/company-price-feed/v2/orderbook/companies/ABC",
          headers: () => ({ authorization })
        });
      }
    },
    locator: () => ({
      waitFor: async () => {},
      click: async () => {},
      clear: async () => {},
      pressSequentially: async () => {}
    })
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page,
    steps: [
      {
        action: "captureRequestHeader",
        matchUrl: "https://exodus.stockbit.com/company-price-feed/v2/orderbook/companies",
        header: "authorization",
        variable: "stockbit_bearers"
      },
      { action: "wait", ms: 1 }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");
  assert.deepEqual(execution.variables.stockbit_bearers, [
    "Bearer AAA",
    "Bearer BBB",
    "Bearer CCC"
  ]);

  deleteExecutionState(execution.executionId);
});

test("buildRunResponse returns variables in the API payload", () => {
  const response = buildRunResponse({
    session: "default",
    useStorageState: false,
    sessionIsCompatible: false,
    results: { ok: true },
    variables: { stockbit_bearer: ["Bearer eyJ.test.token"] }
  });

  assert.deepEqual(response, {
    success: true,
    session: "default",
    usedSession: false,
    sessionCompatible: false,
    results: { ok: true },
    variables: { stockbit_bearer: ["Bearer eyJ.test.token"] }
  });
});

test("createExecutionState preserves the provided session name", () => {
  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      locator: () => createFakeLocator()
    },
    session: "stockbit_session"
  });

  const stored = getExecutionState(execution.executionId);

  assert.equal(stored?.session, "stockbit_session");

  deleteExecutionState(execution.executionId);
});

test("save path uses the execution session name", () => {
  const sessionDir = path.join(process.cwd(), ".tmp-test-sessions");
  const savedPath = getSessionPath(sessionDir, "stockbit_session");

  assert.equal(savedPath, path.join(sessionDir, "stockbit_session.json"));

  fs.mkdirSync(sessionDir, { recursive: true });

  fs.writeFileSync(savedPath, JSON.stringify({ cookies: [], origins: [] }));
  try {
    assert.equal(fs.existsSync(savedPath), true);
  } finally {
    fs.unlinkSync(savedPath);
    fs.rmdirSync(sessionDir);
  }
});

test("stockbit smart login waits when OTP is present", async () => {
  const locator = {
    count: async () => 1,
    first: () => locator,
    isVisible: async () => true,
    innerText: async () => "Login",
    evaluate: async () => "<button>Login</button>",
    click: async () => {},
    innerHTML: async () => "<input data-cy='confirm-otp-input-box' />"
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      locator: selector => {
        if (selector === "button") return locator;
        if (selector === "input[data-cy='confirm-otp-input-box']") return locator;
        if (selector === "body") return locator;
        return {
          count: async () => 0,
          first: () => locator,
          isVisible: async () => false,
          innerHTML: async () => null
        };
      },
      evaluate: async () => null,
      url: () => "https://stockbit.com/new-device",
      waitForTimeout: async () => {},
      screenshot: async () => Buffer.from("shot")
    },
    steps: [
      {
        action: "click",
        selector: "button",
        stockbitSmartLogin: true
      }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "waiting");
  assert.equal(result.waitKey, "stockbit_otp");
  assert.equal(result.currentStepIndex, 1);

  deleteExecutionState(execution.executionId);
});

test("stockbit smart login completes when trusted device is already authenticated", async () => {
  const locator = {
    count: async () => 1,
    first: () => locator,
    isVisible: async () => true,
    innerText: async () => "Login",
    evaluate: async () => "<button>Login</button>",
    click: async () => {},
    innerHTML: async () => "<div>profile</div>"
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      locator: selector => {
        if (selector === "button") return locator;
        if (selector === "[data-cy='profile']") return locator;
        if (selector === "body") return locator;
        return {
          count: async () => 0,
          first: () => locator,
          isVisible: async () => false,
          innerHTML: async () => null
        };
      },
      evaluate: async () => null,
      url: () => "https://stockbit.com/stream",
      waitForTimeout: async () => {},
      screenshot: async () => Buffer.from("shot")
    },
    steps: [
      {
        action: "click",
        selector: "button",
        stockbitSmartLogin: true
      }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const result = await executeSteps(execution, execution.steps, { timeout: 1000 });

  assert.equal(result.status, "completed");

  deleteExecutionState(execution.executionId);
});

test("stockbit smart login failure includes diagnostics", async () => {
  const bodyLocator = {
    innerText: async () => "Sesi habis Logout Watchlist Portfolio",
    innerHTML: async () => "<div>Sesi habis Logout Watchlist Portfolio</div>"
  };

  const execution = createExecutionState({
    browser: { close: async () => {} },
    context: { storageState: async () => ({}) },
    page: {
      on: () => {},
      locator: selector => {
        if (selector === "button") {
          return {
            count: async () => 1,
            first: () => buttonLocator,
            isVisible: async () => true
          };
        }
        if (selector === "body") return bodyLocator;
        return {
          count: async () => 0,
          first: () => bodyLocator,
          isVisible: async () => false
        };
      },
      evaluate: async () => null,
      title: async () => "Stockbit",
      url: () => "https://stockbit.com/xxxxx",
      waitForTimeout: async () => {},
      screenshot: async () => Buffer.from("shot")
    },
    steps: [
      {
        action: "click",
        selector: "button",
        stockbitSmartLogin: true
      }
    ],
    timeout: 1000,
    keepAlive: true
  });

  const buttonLocator = {
    count: async () => 1,
    first: () => buttonLocator,
    isVisible: async () => true,
    innerText: async () => "Login",
    evaluate: async () => "<button>Login</button>",
    click: async () => {}
  };

  await assert.rejects(
    executeSteps(execution, execution.steps, { timeout: 1000 }),
    error => {
      assert.match(error.message, /Stockbit smart login failed\./);
      assert.match(error.message, /URL:\nhttps:\/\/stockbit\.com\/xxxxx/);
      assert.match(error.message, /OTP:\nfalse/);
      assert.match(error.message, /Profile:\nfalse/);
      assert.match(error.message, /BodyContainsWatchlist:\ntrue/);
      assert.match(error.message, /BodyContainsStream:\nfalse/);
      assert.equal(error.stockbitDebug.url, "https://stockbit.com/xxxxx");
      assert.equal(error.stockbitDebug.title, "Stockbit");
      assert.equal(error.stockbitDebug.otpExists, false);
      assert.equal(error.stockbitDebug.profileExists, false);
      assert.equal(error.stockbitDebug.bodyContains.Watchlist, true);
      assert.equal(error.stockbitDebug.bodyContains.Stream, false);
      assert.equal(typeof error.stockbitDebug.screenshot, "string");
      assert.equal(typeof error.stockbitDebug.bodyHtml, "string");
      return true;
    }
  );

  deleteExecutionState(execution.executionId);
});
