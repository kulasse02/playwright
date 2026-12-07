const config = {
  port: parseInt(process.env.PORT || "3000", 10),
  sessionDir: process.env.SESSION_DIR || "/sessions",
  defaultTimeout: parseInt(process.env.DEFAULT_TIMEOUT || "30000", 10),
  defaultViewport: {
    width: parseInt(process.env.VIEWPORT_WIDTH || "1366", 10),
    height: parseInt(process.env.VIEWPORT_HEIGHT || "768", 10)
  },
  headless: process.env.HEADLESS !== "false",
  maxBodySize: process.env.MAX_BODY_SIZE || "20mb",
  maxConcurrentRuns: Math.max(1, parseInt(process.env.MAX_CONCURRENT_RUNS || "3", 10) || 3),
  maxQueueLength: (() => {
    const parsed = parseInt(process.env.MAX_QUEUE_LENGTH ?? "20", 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 20;
  })(),
  queueTimeoutMs: Math.max(1000, parseInt(process.env.QUEUE_TIMEOUT_MS || "60000", 10) || 60000),
  maxKeepAliveExecutions: Math.max(1, parseInt(process.env.MAX_KEEPALIVE_EXECUTIONS || "5", 10) || 5)
};

export default config;
