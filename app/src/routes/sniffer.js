import { spawn, exec } from "child_process";
import http from "http";

let snifferProcess = null;

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get("http://127.0.0.1:3001/health", { timeout: 1000 }, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve({ ok: true, data: JSON.parse(data) });
        } catch {
          resolve({ ok: false });
        }
      });
    });
    req.on("error", () => resolve({ ok: false }));
  });
}

export async function handleSnifferStart(req, res) {
  const health = await checkHealth();
  if (health.ok) {
    return res.json({ status: "already_running", health: health.data });
  }

  try {
    snifferProcess = spawn("node", ["/app/ws_bridge.cjs"], {
      detached: true,
      stdio: "ignore"
    });
    snifferProcess.unref();

    // Tunggu 3 detik untuk inisialisasi
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const postHealth = await checkHealth();

    return res.json({
      status: "started",
      pid: snifferProcess.pid,
      healthy: postHealth.ok,
      health: postHealth.data || null
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

export async function handleSnifferStop(req, res) {
  exec("pkill -f ws_bridge.cjs", (err) => {
    snifferProcess = null;
    res.json({ status: "stopped" });
  });
}

export async function handleSnifferStatus(req, res) {
  const health = await checkHealth();
  res.json({
    running: health.ok,
    health: health.data || null
  });
}
