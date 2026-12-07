import express from "express";
import { handleHealth } from "./routes/health.js";
import handleRun from "./routes/run.js";
import handleRunContinue from "./routes/runContinue.js";
import { handleClearSession, handleListSessions, handleSessionDebug } from "./routes/session.js";
import { handleSnifferStart, handleSnifferStop, handleSnifferStatus } from "./routes/sniffer.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { setupSwagger } from "../openapi.js";
import config from "./config.js";

const app = express();

// Middleware untuk log request sebelum diproses
app.use((req, res, next) => {
  if (req.method === "POST") {
    console.log(`[${new Date().toISOString()}] POST ${req.url}`);
  }
  next();
});

app.use(express.json({ limit: config.maxBodySize }));
app.use(express.urlencoded({ extended: true, limit: config.maxBodySize }));

setupSwagger(app);

app.get("/", handleHealth);
app.post("/run", handleRun);
app.post("/run/continue", handleRunContinue);
app.post("/clear-session", handleClearSession);
app.get("/sessions", handleListSessions);
app.get("/session/:name/debug", handleSessionDebug);

// WebSocket Sniffer Telemetry Endpoints
app.post("/sniffer/start", handleSnifferStart);
app.post("/sniffer/stop", handleSnifferStop);
app.get("/sniffer/status", handleSnifferStatus);

app.use(errorHandler);

export default app;
