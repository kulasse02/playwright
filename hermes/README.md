# Hermes — Playwright API MCP

Hermes adalah skill + MCP server untuk menghubungkan AI agent ke **Playwright API** (`http://playwright-api:3000`).

## Struktur

```
hermes/
├── skill.md              ← Skill untuk AI agent (prompt instructions)
├── mcp-server.js         ← MCP server Node.js (via @modelcontextprotocol/sdk)
├── playwright_mcp.py     ← MCP server Python (stdlib only, tanpa deps)
├── package.json          ← Dependencies Node.js
└── README.md             ← Dokumentasi ini
```

## Auto-Summary

### Endpoint Playwright API
| Endpoint | Method | Deskripsi |
|---|---|---|
| `GET /` | GET | Health check |
| `POST /run` | POST | Jalankan step automation |
| `POST /run/continue` | POST | Lanjutkan eksekusi (OTP, dll) |
| `POST /clear-session` | POST | Hapus session |
| `GET /sessions` | GET | Daftar session |
| `GET /session/:name/debug` | GET | Debug session |
| `GET /openapi.json` | GET | OpenAPI spec |
| `GET /api-docs` | GET | Swagger UI |

### Tools MCP Server (7 tools)

| Tool | Deskripsi |
|---|---|
| `health_check` | Cek status API |
| `run_steps` | Jalankan step automation (42+ action types) |
| `continue_execution` | Lanjutkan eksekusi yang dijeda |
| `clear_session` | Hapus session browser |
| `list_sessions` | Daftar semua session |
| `session_debug` | Info detail session |
| `openapi_spec` | Ambil OpenAPI spec |

### Step Actions (42+)
`goto`, `fill`, `click`, `clickText`, `clickTextIfVisible`, `existsText`, `clickXY`, `dblclick`, `waitForSelector`, `waitForText`, `waitForURL`, `wait`, `screenshot`, `text`, `html`, `inputValue`, `attribute`, `url`, `title`, `extract`, `evaluate`, `type`, `pasteText`, `typeOtpHuman`, `typeVariable`, `press`, `pressKey`, `select`, `check`, `uncheck`, `hover`, `focus`, `scroll`, `upload`, `reload`, `goBack`, `goForward`, `newPage`, `closePage`, `switchPage`, `waitForResponse`, `download`, `saveSession`, `captureRequestHeader`, `frameFill`, `waitForExternalInput`

## Cara Pakai

### Opsi A — Python (tanpa install)
```bash
cd hermes
python3 playwright_mcp.py
```

### Opsi B — Node.js
```bash
cd hermes
npm install
node mcp-server.js
```

### Integrasi dengan opencode / hermes
Tambahkan konfigurasi MCP di `opencode.json` atau `~/.hermes/config/hermes.json`:

**Node.js:**
```json
{
  "mcpServers": {
    "playwright": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/hermes/mcp-server.js"]
    }
  }
}
```

**Python (tanpa deps):**
```json
{
  "mcpServers": {
    "playwright": {
      "type": "stdio",
      "command": "python3",
      "args": ["/path/to/hermes/playwright_mcp.py"]
    }
  }
}
```

### Integrasi sebagai Skill
Arahkan agent Anda ke `hermes/skill.md` untuk instruksi lengkap penggunaan Playwright API.
