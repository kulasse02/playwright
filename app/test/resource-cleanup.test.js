import test from "node:test";
import assert from "node:assert/strict";
import {
  closeExecutionResources,
  registerActiveBrowser,
  closeAllActiveBrowsers
} from "../src/services/lifecycle.js";
import {
  createExecutionState,
  getExecutionState,
  scheduleExecutionCleanup,
  closeAllExecutions,
  listExecutionIds,
  getKeepAliveExecutionCount,
  deleteExecutionState
} from "../src/services/execution.js";
import { createConcurrencyLimiter, QueueError } from "../src/services/concurrency.js";

test("closeExecutionResources still closes browser when page.close and context.close throw", async () => {
  let browserClosed = false;

  await closeExecutionResources({
    page: {
      close: () => {
        throw new Error("sync page close error");
      }
    },
    context: {
      close: async () => {
        throw new Error("async context close error");
      }
    },
    browser: {
      close: async () => {
        browserClosed = true;
      }
    }
  });

  assert.equal(browserClosed, true);
});

test("scheduleExecutionCleanup closes page, context, browser and deletes execution state", async () => {
  const closed = [];
  const execution = createExecutionState({
    page: { close: async () => closed.push("page") },
    context: { close: async () => closed.push("context") },
    browser: { close: async () => closed.push("browser") },
    keepAlive: true
  });

  scheduleExecutionCleanup(execution.executionId, 20);
  await new Promise((resolve) => setTimeout(resolve, 60));

  assert.deepEqual(closed, ["page", "context", "browser"]);
  assert.equal(getExecutionState(execution.executionId), null);
  assert.equal(listExecutionIds().includes(execution.executionId), false);
});

test("closeAllExecutions and closeAllActiveBrowsers close all tracked browsers", async () => {
  let execBrowserClosed = false;
  let activeBrowserClosed = false;

  const execution = createExecutionState({
    page: { close: async () => {} },
    context: { close: async () => {} },
    browser: { close: async () => { execBrowserClosed = true; } },
    keepAlive: true
  });

  registerActiveBrowser({
    close: async () => {
      activeBrowserClosed = true;
    }
  });

  await closeAllExecutions();
  await closeAllActiveBrowsers();

  assert.equal(execBrowserClosed, true);
  assert.equal(activeBrowserClosed, true);
  assert.equal(getExecutionState(execution.executionId), null);
});

test("createConcurrencyLimiter limits concurrent runs and queues excess requests", async () => {
  const limiter = createConcurrencyLimiter(2);
  let running = 0;
  let maxRunning = 0;

  const task = async () => {
    await limiter.acquire();
    try {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 25));
    } finally {
      running -= 1;
      limiter.release();
    }
  };

  await Promise.all([task(), task(), task(), task(), task()]);

  assert.equal(maxRunning, 2);
  assert.equal(limiter.getStats().active, 0);
  assert.equal(limiter.getStats().queued, 0);
});

test("createConcurrencyLimiter rejects with 503 QueueError when queue is full or times out", async () => {
  const fullLimiter = createConcurrencyLimiter({
    maxConcurrent: 1,
    maxQueueLength: 1,
    queueTimeoutMs: 500
  });

  await fullLimiter.acquire();
  const queuedPromise = fullLimiter.acquire();

  await assert.rejects(
    () => fullLimiter.acquire(),
    (err) => err instanceof QueueError && err.statusCode === 503 && err.code === "QUEUE_FULL"
  );

  fullLimiter.release();
  await queuedPromise;
  fullLimiter.release();

  const timeoutLimiter = createConcurrencyLimiter({
    maxConcurrent: 1,
    maxQueueLength: 5,
    queueTimeoutMs: 25
  });

  await timeoutLimiter.acquire();
  await assert.rejects(
    () => timeoutLimiter.acquire(),
    (err) => err instanceof QueueError && err.statusCode === 503 && err.code === "QUEUE_TIMEOUT"
  );
  timeoutLimiter.release();
});

test("getKeepAliveExecutionCount counts only active keepAlive executions", () => {
  const normal = createExecutionState({ keepAlive: false });
  const ka1 = createExecutionState({ keepAlive: true });
  const ka2 = createExecutionState({ keepAlive: true });

  assert.equal(getKeepAliveExecutionCount(), 2);

  deleteExecutionState(ka1.executionId);
  assert.equal(getKeepAliveExecutionCount(), 1);

  deleteExecutionState(normal.executionId);
  deleteExecutionState(ka2.executionId);
  assert.equal(getKeepAliveExecutionCount(), 0);
});
