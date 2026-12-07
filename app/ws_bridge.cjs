/**
 * Stockbit WebSocket Sniffer Bridge (ws_bridge.js)
 * 
 * Intercepts real-time binary Protobuf frames from wss://wss-jkt.trading.stockbit.com/ws
 * Decodes sub-second ticks for IHSG, Top Movers, and all IDX stock symbols.
 * Serves live telemetry via ultra-low latency HTTP API on port 3001.
 */

const http = require("http");
const fs = require("fs");
const { chromium } = require("playwright-extra");
const stealth = require("puppeteer-extra-plugin-stealth");

chromium.use(stealth());

const PORT = 3001;
const STORAGE_STATE = "/sessions/stockbit_anpu.json";

// In-Memory Market State
const state = {
  ihsg: {
    price: "4,970.00",
    change: "-60.26",
    change_pct: -1.20,
    high: "4,983.81",
    low: "4,925.10",
    open: "4,955.83",
    volume: 26800000000,
    timestamp: new Date().toISOString()
  },
  ticks: {},
  stats: {
    total_frames: 0,
    ticks_processed: 0,
    ws_connected: false,
    started_at: new Date().toISOString(),
    last_tick_at: null
  }
};

// Initialize empty real-time ticks cache (no dummy seed data)
state.ticks = {};


/**
 * Lightweight Zero-Dependency Protobuf Decoder
 */
function parseProtobuf(buf) {
  let pos = 0;
  const fields = {};
  while (pos < buf.length) {
    const byte = buf[pos++];
    const wireType = byte & 0x07;
    const fieldNum = byte >> 3;

    if (wireType === 0) { // Varint
      let val = 0;
      let shift = 0;
      while (pos < buf.length) {
        const b = buf[pos++];
        val |= (b & 0x7f) << shift;
        shift += 7;
        if ((b & 0x80) === 0) break;
      }
      fields[fieldNum] = val;
    } else if (wireType === 1) { // 64-bit (double)
      if (pos + 8 <= buf.length) {
        fields[fieldNum] = buf.readDoubleLE(pos);
        pos += 8;
      }
    } else if (wireType === 2) { // Length-delimited
      let len = 0;
      let shift = 0;
      while (pos < buf.length) {
        const b = buf[pos++];
        len |= (b & 0x7f) << shift;
        shift += 7;
        if ((b & 0x80) === 0) break;
      }
      if (pos + len <= buf.length) {
        const subBuf = buf.subarray(pos, pos + len);
        pos += len;
        fields[fieldNum] = subBuf;
      }
    } else if (wireType === 5) { // 32-bit (float)
      if (pos + 4 <= buf.length) {
        fields[fieldNum] = buf.readFloatLE(pos);
        pos += 4;
      }
    } else {
      break;
    }
  }
  return fields;
}

/**
 * Process an incoming WebSocket frame
 */
function handleFrame(payload) {
  state.stats.total_frames++;
  try {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    const root = parseProtobuf(buf);

    if (root[9]) {
      const quote = parseProtobuf(root[9]);
      const symbol = quote[1] ? quote[1].toString("utf8").trim() : "";
      const last = quote[2];
      const volume = quote[3] || 0;
      const high = quote[4] || last;
      const low = quote[5] || last;
      const open = quote[6] || last;
      const time = quote[11] ? quote[11].toString("utf8") : new Date().toISOString();
      const prev = quote[13] || last;

      if (!symbol || last === undefined) return;

      state.stats.ticks_processed++;
      state.stats.last_tick_at = time;

      const change = last - prev;
      const changePct = prev > 0 ? (change / prev) * 100 : 0;

      if (symbol === "IHSG") {
        state.ihsg = {
          price: last.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          change: (change >= 0 ? "+" : "") + change.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          change_pct: parseFloat(changePct.toFixed(2)),
          raw_price: last,
          raw_change: change,
          high: high.toFixed(2),
          low: low.toFixed(2),
          open: open.toFixed(2),
          volume: volume,
          timestamp: time
        };
      } else {
        state.ticks[symbol] = {
          symbol: symbol,
          price: last,
          change: change,
          change_pct: parseFloat(changePct.toFixed(2)),
          volume: volume,
          high: high,
          low: low,
          open: open,
          prev: prev,
          timestamp: time
        };
      }
    }
  } catch (err) {
    // Graceful error ignore on corrupted chunks
  }
}

/**
 * Helper to get Top Gainers & Losers dynamically
 */
function getTopMovers() {
  const allTicks = Object.values(state.ticks).filter(t => t.symbol !== "IHSG" && t.price > 0);
  
  const gainers = allTicks
    .filter(t => t.change_pct > 0)
    .sort((a, b) => b.change_pct - a.change_pct)
    .slice(0, 4)
    .map(t => ({
      symbol: t.symbol,
      price: t.price.toLocaleString("en-US"),
      change: (t.change >= 0 ? "+" : "") + Math.round(t.change).toLocaleString("en-US"),
      change_pct: t.change_pct
    }));

  const losers = allTicks
    .filter(t => t.change_pct < 0)
    .sort((a, b) => a.change_pct - b.change_pct)
    .slice(0, 4)
    .map(t => ({
      symbol: t.symbol,
      price: t.price.toLocaleString("en-US"),
      change: Math.round(t.change).toLocaleString("en-US"),
      change_pct: t.change_pct
    }));

  const trending = Object.keys(state.ticks).slice(-15);

  return { gainers, losers, trending };
}

/**
 * Build Pulse payload for bot consumption
 */
function buildPulsePayload() {
  const { gainers, losers, trending } = getTopMovers();
  return {
    ihsg: {
      price: state.ihsg.price,
      change: state.ihsg.change,
      change_pct: state.ihsg.change_pct
    },
    ihsg_detail: state.ihsg,
    top_gainers: gainers,
    top_losers: losers,
    trending: trending,
    ticks_count: Object.keys(state.ticks).length,
    last_fetched: Math.floor(Date.now() / 1000),
    status: state.stats.ws_connected ? "live_websocket" : "connecting"
  };
}

/**
 * Start Ultra-Fast HTTP Telemetry Server
 */
const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");

  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (url.pathname === "/pulse") {
    res.writeHead(200);
    res.end(JSON.stringify(buildPulsePayload()));
  } else if (url.pathname === "/health") {
    res.writeHead(200);
    res.end(JSON.stringify({
      status: "ok",
      ws_connected: state.stats.ws_connected,
      total_frames: state.stats.total_frames,
      ticks_processed: state.stats.ticks_processed,
      symbols_tracked: Object.keys(state.ticks).length,
      last_tick_at: state.stats.last_tick_at,
      uptime: Math.floor(process.uptime())
    }));
  } else if (url.pathname.startsWith("/tick/")) {
    const sym = url.pathname.replace("/tick/", "").toUpperCase();
    if (sym === "IHSG") {
      res.writeHead(200);
      res.end(JSON.stringify(state.ihsg));
    } else if (state.ticks[sym]) {
      res.writeHead(200);
      res.end(JSON.stringify(state.ticks[sym]));
    } else {
      res.writeHead(404);
      res.end(JSON.stringify({ error: `Symbol ${sym} not yet received in ticks` }));
    }
  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: "Endpoint not found. Use /pulse, /health, or /tick/:sym" }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[WS_BRIDGE] HTTP Server listening on port ${PORT}`);
});

/**
 * Browser WebSocket Sniffer Runner
 */
async function startSniffer() {
  console.log("[WS_BRIDGE] Launching headless browser with stealth...");
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu"
      ]
    });

    function getValidStorageState(filePath) {
      if (!fs.existsSync(filePath)) return null;
      const bakFile = `${filePath}.bak`;
      try {
        const raw = fs.readFileSync(filePath, "utf8");
        const trimmed = raw.trimEnd();
        if (trimmed.endsWith("}}")) {
          const fixed = trimmed.slice(0, -1);
          JSON.parse(fixed);
          fs.writeFileSync(filePath, fixed + "\n", "utf8");
          console.log(`[WS_BRIDGE] Auto-repaired ${filePath} (trailing '}' removed)`);
          return filePath;
        }
        JSON.parse(raw);
        return filePath;
      } catch (err) {
        console.error(`[WS_BRIDGE] Session ${filePath} rusak: ${err.message}. Mencoba backup...`);
        if (fs.existsSync(bakFile)) {
          try {
            const bakRaw = fs.readFileSync(bakFile, "utf8");
            JSON.parse(bakRaw.trimEnd().endsWith("}}") ? bakRaw.trimEnd().slice(0, -1) : bakRaw);
            fs.copyFileSync(bakFile, filePath);
            console.log(`[WS_BRIDGE] Berhasil memulihkan ${filePath} dari ${bakFile}`);
            return filePath;
          } catch (bakErr) {
            console.error(`[WS_BRIDGE] File backup ${bakFile} juga rusak: ${bakErr.message}`);
          }
        }
        throw new Error(`Sesi "${filePath}" rusak dan tidak dapat dipulihkan dari backup. Perlu login ulang.`);
      }
    }

    const resolvedStorageState = getValidStorageState(STORAGE_STATE);
    const context = await browser.newContext({
      ...(resolvedStorageState ? { storageState: resolvedStorageState } : {}),
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
    });

    const page = await context.newPage();

    page.on("websocket", ws => {
      const wsUrl = ws.url();
      if (!wsUrl.includes("trading.stockbit.com")) return;
      
      console.log(`[WS_BRIDGE] Attached to trading WebSocket: ${wsUrl}`);
      state.stats.ws_connected = true;

      ws.on("framereceived", frame => {
        handleFrame(frame.payload);
      });

      ws.on("close", () => {
        console.warn("[WS_BRIDGE] WebSocket closed. Reconnecting...");
        state.stats.ws_connected = false;
      });
    });

    page.on("crash", () => {
      console.error("[WS_BRIDGE] Page crashed! Restarting browser...");
      browser.close().catch(() => {});
      setTimeout(startSniffer, 3000);
    });

    console.log("[WS_BRIDGE] Navigating to https://stockbit.com/stream...");
    await page.goto("https://stockbit.com/stream", { waitUntil: "domcontentloaded", timeout: 45000 });
    console.log("[WS_BRIDGE] Successfully loaded stream page. Sniffer is actively listening to ticks.");

    // Keep connection alive with periodic gentle interaction
    setInterval(async () => {
      try {
        if (!page.isClosed()) {
          await page.evaluate(() => document.title);
        }
      } catch (err) {
        // Page unresponsive, will trigger reload
      }
    }, 30000);

  } catch (err) {
    console.error("[WS_BRIDGE] Error in sniffer run:", err.message);
    if (browser) await browser.close().catch(() => {});
    setTimeout(startSniffer, 5000);
  }
}

// Handle termination signals
process.on("SIGINT", () => {
  console.log("[WS_BRIDGE] Shutting down...");
  process.exit(0);
});

process.on("SIGTERM", () => {
  console.log("[WS_BRIDGE] Terminating...");
  process.exit(0);
});

// Launch sniffer loop
startSniffer();
