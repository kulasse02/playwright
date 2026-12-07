#!/usr/bin/env python3
"""
Playwright MCP Server untuk Hermes
====================================
Expose fungsi Playwright API sebagai MCP tools via HTTP ke http://playwright-api:3000.

Menggunakan stdlib Python saja — tanpa dependensi tambahan.
Protocol: JSON-RPC over stdio (MCP stdio transport).

Tambahkan ke config Hermes (~/.hermes/config/hermes.json):
  {
    "mcpServers": {
      "playwright": {
        "type": "stdio",
        "command": "python3",
        "args": ["/path/to/hermes/playwright_mcp.py"]
      }
    }
  }
"""

import json
import sys
import urllib.request
import urllib.error
import traceback

API_BASE = "http://playwright-api:3000"


def api_call(endpoint, method="GET", body=None):
    url = f"{API_BASE}{endpoint}"
    data = json.dumps(body).encode("utf-8") if body else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if body else {},
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {"success": False, "error": f"HTTP {e.code}: {raw}"}
    except Exception as e:
        return {"success": False, "error": str(e)}


TOOLS = [
    {
        "name": "health_check",
        "description": "Cek apakah Playwright API berjalan.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "run_steps",
        "description": "Jalankan langkah-langkah browser automation. Mendukung 42+ action: goto, fill, click, clickText, clickTextIfVisible, existsText, waitForText, waitForSelector, screenshot, text, html, extract, evaluate, type, press, pressKey, select, check, uncheck, wait, hover, focus, scroll, upload, reload, goBack, goForward, newPage, closePage, switchPage, waitForResponse, download, url, title, inputValue, attribute, dblclick, clickXY, pasteText, frameFill, typeOtpHuman, typeVariable, saveSession, captureRequestHeader, waitForExternalInput.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "session": {"type": "string", "description": "Nama session (default: default)"},
                "saveSession": {"type": "boolean", "description": "Simpan session setelah selesai"},
                "headless": {"type": "boolean", "description": "Mode headless (default: true)"},
                "viewport": {
                    "type": "object",
                    "properties": {
                        "width": {"type": "number"},
                        "height": {"type": "number"},
                    },
                },
                "device": {"type": "string", "description": "Nama device Playwright (misal iPhone 13)"},
                "userAgent": {"type": "string"},
                "timeout": {"type": "number", "description": "Timeout per step dalam ms (default: 30000)"},
                "keepAlive": {"type": "boolean", "description": "Jaga browser tetap hidup untuk waitForExternalInput"},
                "forceSession": {"type": "boolean", "description": "Paksa pakai session walau origin mismatch"},
                "steps": {
                    "type": "array",
                    "items": {"type": "object"},
                    "description": "Array step action",
                },
            },
            "required": ["steps"],
        },
    },
    {
        "name": "continue_execution",
        "description": "Lanjutkan eksekusi yang dijeda (misal setelah waitForExternalInput untuk input OTP).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "executionId": {"type": "string", "description": "ID eksekusi dari response run_steps"},
                "inputs": {
                    "type": "object",
                    "description": "Variable input (misal {\"otp\": \"123456\"})",
                    "additionalProperties": True,
                },
            },
            "required": ["executionId", "inputs"],
        },
    },
    {
        "name": "clear_session",
        "description": "Hapus session browser yang tersimpan.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "session": {"type": "string", "description": "Nama session (default: default)"},
            },
        },
    },
    {
        "name": "list_sessions",
        "description": "Daftar semua session browser yang tersimpan.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "session_debug",
        "description": "Lihat info detail sebuah session (cookies, origins, lastModified, dll).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Nama session"},
            },
            "required": ["name"],
        },
    },
    {
        "name": "openapi_spec",
        "description": "Ambil spesifikasi OpenAPI 3.0 Playwright API.",
        "inputSchema": {"type": "object", "properties": {}},
    },
]


def handle_tool_call(name, args):
    if name == "health_check":
        return api_call("/")

    elif name == "run_steps":
        body = {
            "session": args.get("session", "default"),
            "saveSession": args.get("saveSession", False),
            "headless": args.get("headless", True),
            "timeout": args.get("timeout", 30000),
            "keepAlive": args.get("keepAlive", False),
            "forceSession": args.get("forceSession", False),
            "steps": args.get("steps", []),
        }
        if "viewport" in args:
            body["viewport"] = args["viewport"]
        if "device" in args:
            body["device"] = args["device"]
        if "userAgent" in args:
            body["userAgent"] = args["userAgent"]
        return api_call("/run", method="POST", body=body)

    elif name == "continue_execution":
        if "executionId" not in args:
            return {"success": False, "error": "executionId wajib diisi"}
        return api_call("/run/continue", method="POST", body={
            "executionId": args["executionId"],
            "inputs": args.get("inputs", {}),
        })

    elif name == "clear_session":
        return api_call("/clear-session", method="POST", body={
            "session": args.get("session", "default"),
        })

    elif name == "list_sessions":
        return api_call("/sessions")

    elif name == "session_debug":
        if "name" not in args:
            return {"success": False, "error": "name wajib diisi"}
        safe = urllib.request.quote(args["name"], safe="")
        return api_call(f"/session/{safe}/debug")

    elif name == "openapi_spec":
        return api_call("/openapi.json")

    else:
        return {"success": False, "error": f"Tool tidak dikenal: {name}"}


def send_message(msg):
    line = json.dumps(msg, ensure_ascii=False)
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


def main():
    send_message({"jsonrpc": "2.0", "method": "initialized"})
    buffer = ""
    for line in sys.stdin:
        buffer += line
        try:
            msg = json.loads(buffer)
        except json.JSONDecodeError:
            continue
        buffer = ""

        msg_id = msg.get("id")
        method = msg.get("method")

        if method == "initialize":
            send_message({
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "serverInfo": {"name": "hermes-playwright-mcp", "version": "1.0.0"},
                    "capabilities": {"tools": {}},
                },
            })

        elif method == "notifications/initialized":
            pass

        elif method == "tools/list":
            send_message({
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {"tools": TOOLS},
            })

        elif method == "tools/call":
            name = msg["params"]["name"]
            args_msg = msg["params"].get("arguments", {})
            try:
                result = handle_tool_call(name, args_msg)
                send_message({
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(result, indent=2, ensure_ascii=False)}]
                    },
                })
            except Exception as e:
                send_message({
                    "jsonrpc": "2.0",
                    "id": msg_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps({"success": False, "error": str(e)}, indent=2)}],
                        "isError": True,
                    },
                })

        elif method is not None:
            send_message({
                "jsonrpc": "2.0",
                "id": msg_id,
                "result": {},
            })


if __name__ == "__main__":
    main()
