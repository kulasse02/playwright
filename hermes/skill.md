# Skill: Playwright API (Browser Automation)

Gunakan skill ini ketika Anda perlu melakukan browser automation — navigasi, klik, isi form, screenshot, scraping, dll. Semua komunikasi melalui HTTP ke `http://playwright-api:3000`.

## Endpoint

### `GET /`
Health check. Response: `{ "status": "ok", "service": "playwright-api" }`

### `POST /run`
Endpoint utama untuk menjalankan langkah-langkah browser automation.

**Request Body:**
```json
{
  "session": "default",
  "saveSession": false,
  "headless": true,
  "viewport": { "width": 1366, "height": 768 },
  "timeout": 30000,
  "keepAlive": false,
  "steps": [
    { "action": "...", ... }
  ]
}
```

**Response:**
```json
{
  "success": true,
  "session": "default",
  "usedSession": false,
  "sessionCompatible": false,
  "results": { ... },
  "variables": { ... },
  "status": "completed"
}
```

### `POST /run/continue`
Melanjutkan eksekusi yang dijeda (misal menunggu input OTP).

**Request:**
```json
{
  "executionId": "string",
  "inputs": { "otp": "123456" }
}
```

### `POST /clear-session`
Hapus session yang tersimpan.

**Request:** `{ "session": "nama_session" }`

### `GET /sessions`
Daftar semua session yang tersimpan.

### `GET /session/:name/debug`
Info detail session (cookies, origins, lastModified, dll).

### `GET /openapi.json`
Download spesifikasi OpenAPI 3.0.

### `GET /api-docs`
Swagger UI interaktif.

---

## Step Actions Lengkap (42+)

| Action | Deskripsi | Parameter Wajib |
|---|---|---|
| `goto` | Navigasi ke URL | `url` |
| `fill` | Isi input | `selector` + `value`, atau `fields[]` |
| `frameFill` | Isi input di iframe | `frame`, `value` |
| `click` | Klik elemen | `selector` |
| `clickText` | Klik berdasarkan teks | `text` |
| `clickTextIfVisible` | Klik teks jika terlihat | `text` |
| `existsText` | Cek teks ada (return boolean) | `text` |
| `clickXY` | Klik di koordinat | `x`, `y` |
| `dblclick` | Klik ganda | `selector` |
| `press` | Tekan tombol di elemen | `selector`, `key` |
| `pressKey` | Tekan tombol global | `--` |
| `type` | Ketik teks (seperti manusia) | `selector`, `text` |
| `pasteText` | Tempel teks via keyboard | `text` |
| `select` | Pilih option | `selector`, `value` |
| `check` / `uncheck` | Centang / uncentang | `selector` |
| `wait` | Tunggu (ms) | `--` |
| `waitForSelector` | Tunggu elemun muncul | `selector` |
| `waitForText` | Tunggu teks terlihat | `text` |
| `waitForURL` | Tunggu URL pattern | `url` |
| `text` | Ambil teks elemen | `selector` |
| `html` | Ambil inner HTML | `selector` |
| `inputValue` | Ambil nilai input | `selector` |
| `attribute` | Ambil atribut elemen | `selector`, `attribute` |
| `url` | Ambil URL halaman | `--` |
| `title` | Ambil judul halaman | `--` |
| `screenshot` | Screenshot halaman | `--` |
| `saveSession` | Simpan session | `--` |
| `evaluate` | Jalankan JavaScript | `expression` |
| `hover` | Hover elemen | `selector` |
| `focus` | Fokus ke elemen | `selector` |
| `scroll` | Scroll halaman/elemen | `--` |
| `upload` | Upload file | `selector` |
| `reload` | Reload halaman | `--` |
| `goBack` / `goForward` | Navigasi history | `--` |
| `newPage` | Buka tab baru | `--` |
| `closePage` | Tutup tab | `--` |
| `switchPage` | Pindah tab | `--` |
| `waitForResponse` | Tunggu network response | `url` |
| `download` | Download file | `--` |
| `waitForExternalInput` | Jeda untuk input eksternal | `--` |
| `typeVariable` | Ketik dari variable | `selector`, `variable` |
| `typeOtpHuman` | Ketik OTP seperti manusia | `selector`, `value` |
| `extract` | Extract banyak data | `fields[]` |
| `captureRequestHeader` | Capture Bearer token | `matchUrl` |

---

## Contoh Penggunaan

### Login & Screenshot
```json
{
  "session": "my-session",
  "saveSession": true,
  "steps": [
    { "action": "goto", "url": "https://example.com/login" },
    { "action": "fill", "selector": "#username", "value": "user" },
    { "action": "fill", "selector": "#password", "value": "pass" },
    { "action": "click", "selector": "button[type=submit]" },
    { "action": "waitForText", "text": "Dashboard" },
    { "action": "screenshot", "name": "dashboard", "fullPage": true }
  ]
}
```

### Scrape Data
```json
{
  "steps": [
    { "action": "goto", "url": "https://example.com/products" },
    { "action": "extract", "fields": [
      { "selector": "h1", "type": "text", "name": "title" },
      { "selector": ".price", "type": "text", "name": "price" }
    ]}
  ]
}
```

### OTP Flow (keepAlive)
```json
{
  "keepAlive": true,
  "steps": [
    { "action": "goto", "url": "https://example.com/login" },
    { "action": "fill", "selector": "#phone", "value": "08123456789" },
    { "action": "click", "selector": "#send-otp" },
    { "action": "waitForExternalInput", "key": "otp" }
  ]
}
```
Kemudian lanjutkan dengan `POST /run/continue` + `{ "executionId": "...", "inputs": { "otp": "123456" } }`.
