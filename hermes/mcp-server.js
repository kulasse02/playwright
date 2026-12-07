import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const API_BASE = "http://playwright-api:3000";

async function api(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const server = new Server(
  { name: "hermes-playwright-mcp", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "health_check",
      description: "Cek apakah Playwright API berjalan.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "run_steps",
      description: "Jalankan langkah-langkah browser automation. Step action yang didukung: goto, fill, click, clickText, clickTextIfVisible, existsText, waitForText, waitForSelector, screenshot, text, html, extract, evaluate, type, press, pressKey, select, check, uncheck, wait, hover, focus, scroll, upload, reload, goBack, goForward, newPage, closePage, switchPage, waitForResponse, download, url, title, inputValue, attribute, dblclick, clickXY, pasteText, frameFill, typeOtpHuman, typeVariable, saveSession, captureRequestHeader, waitForExternalInput.",
      inputSchema: {
        type: "object",
        properties: {
          session: { type: "string", description: "Nama session (default: default)" },
          saveSession: { type: "boolean", description: "Simpan session setelah selesai" },
          headless: { type: "boolean", description: "Mode headless (default: true)" },
          viewport: {
            type: "object",
            properties: {
              width: { type: "number" },
              height: { type: "number" },
            },
          },
          device: { type: "string", description: "Nama device Playwright (misal iPhone 13)" },
          userAgent: { type: "string" },
          timeout: { type: "number", description: "Timeout per step dalam ms (default: 30000)" },
          keepAlive: { type: "boolean", description: "Jaga browser tetap hidup" },
          steps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action: { type: "string" },
              },
            },
            description: "Array step action",
          },
        },
        required: ["steps"],
      },
    },
    {
      name: "continue_execution",
      description: "Lanjutkan eksekusi yang dijeda (misal setelah waitForExternalInput untuk input OTP).",
      inputSchema: {
        type: "object",
        properties: {
          executionId: { type: "string", description: "ID eksekusi dari response run_steps" },
          inputs: {
            type: "object",
            description: "Variable input (misal { otp: \"123456\" })",
            additionalProperties: true,
          },
        },
        required: ["executionId", "inputs"],
      },
    },
    {
      name: "clear_session",
      description: "Hapus session browser yang tersimpan.",
      inputSchema: {
        type: "object",
        properties: {
          session: { type: "string", description: "Nama session (default: default)" },
        },
      },
    },
    {
      name: "list_sessions",
      description: "Daftar semua session browser yang tersimpan.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "session_debug",
      description: "Lihat info detail sebuah session (cookies, origins, dll).",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Nama session" },
        },
        required: ["name"],
      },
    },
    {
      name: "openapi_spec",
      description: "Ambil spesifikasi OpenAPI 3.0 Playwright API.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "health_check": {
        const data = await api("/");
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "run_steps": {
        const body = {
          session: args?.session || "default",
          saveSession: args?.saveSession || false,
          headless: args?.headless ?? true,
          timeout: args?.timeout || 30000,
          keepAlive: args?.keepAlive || false,
          steps: args?.steps || [],
        };
        if (args?.viewport) body.viewport = args.viewport;
        if (args?.device) body.device = args.device;
        if (args?.userAgent) body.userAgent = args.userAgent;

        const data = await api("/run", {
          method: "POST",
          body: JSON.stringify(body),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "continue_execution": {
        if (!args?.executionId) {
          throw new Error("executionId wajib diisi");
        }
        const data = await api("/run/continue", {
          method: "POST",
          body: JSON.stringify({
            executionId: args.executionId,
            inputs: args.inputs || {},
          }),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "clear_session": {
        const data = await api("/clear-session", {
          method: "POST",
          body: JSON.stringify({ session: args?.session || "default" }),
        });
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "list_sessions": {
        const data = await api("/sessions");
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "session_debug": {
        if (!args?.name) {
          throw new Error("name wajib diisi");
        }
        const data = await api(`/session/${encodeURIComponent(args.name)}/debug`);
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      case "openapi_spec": {
        const data = await api("/openapi.json");
        return {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        };
      }

      default:
        throw new Error(`Tool tidak dikenal: ${name}`);
    }
  } catch (err) {
    return {
      content: [{ type: "text", text: JSON.stringify({ success: false, error: err.message }, null, 2) }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Hermes Playwright MCP Server berjalan di stdio");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
