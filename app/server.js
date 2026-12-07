import app from "./src/app.js";
import config from "./src/config.js";
import { closeAllExecutions } from "./src/services/execution.js";
import { closeAllActiveBrowsers } from "./src/services/lifecycle.js";

const server = app.listen(config.port, () => {
  console.log(`Playwright API running on port ${config.port}`);
});

let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`${signal} received, shutting down...`);

  const forceExitTimer = setTimeout(() => {
    console.warn("Shutdown timeout reached, forcing exit.");
    process.exit(1);
  }, 10000);
  forceExitTimer.unref?.();

  try {
    await new Promise((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 2000).unref?.();
    });
    await closeAllExecutions();
    await closeAllActiveBrowsers();
  } catch (err) {
    console.error("Error during shutdown:", err);
  } finally {
    clearTimeout(forceExitTimer);
    process.exit(0);
  }
}

process.on("SIGTERM", () => {
  shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  shutdown("SIGINT");
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});
