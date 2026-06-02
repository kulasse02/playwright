import { clearSession, listSessions, getSessionDebugInfo } from "../services/session.js";
import config from "../config.js";

export function handleClearSession(req, res) {
  const { session = "default" } = req.body;
  clearSession(config.sessionDir, session);
  res.json({ success: true, session, cleared: true });
}

export function handleListSessions(req, res) {
  const sessions = listSessions(config.sessionDir);
  res.json({ success: true, sessions });
}

export function handleSessionDebug(req, res) {
  const { name } = req.params;
  const debugInfo = getSessionDebugInfo(config.sessionDir, name);
  res.json(debugInfo);
}
