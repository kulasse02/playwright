# Dokumentasi Integrasi Mail.com dengan Playwright API + n8n

## Tanggal

04 Juni 2026

---

# Tujuan

Membuat otomatisasi pengiriman email melalui Mail.com menggunakan:

* n8n
* Playwright API
* Session persistence
* Mail.com Webmail

---

# Permasalahan Awal

Awalnya pendekatan menggunakan selector DOM seperti:

```css
[data-webdriver='emailLink']
```

dan

```css
[data-webdriver='to'] input.select2-input
```

Namun saat runtime ditemukan bahwa:

* Selector Compose tidak ditemukan.
* Selector field To tidak ditemukan.
* HTML yang sebelumnya diekstrak tidak sesuai dengan UI compose yang sedang aktif.
* Mail.com merender UI secara dinamis sehingga selector tidak konsisten.

Error yang muncul:

```text
page.waitForSelector: Timeout 30000ms exceeded.

waiting for locator(
'[data-webdriver=\'to\'] input.select2-input'
)
```

---

# Investigasi

## Compose Button

HTML lama:

```html
<a
  data-webdriver="emailLink"
  title="Compose E-mail">
```

Namun saat runtime:

```text
CLICK TARGET
selector: "[data-webdriver='emailLink']"
count: 0
```

Artinya:

* Tombol terlihat pada screenshot.
* Tetapi tidak ditemukan pada DOM aktif Playwright.

Kemungkinan:

* UI dirender ulang setelah login.
* Compose berada pada layout berbeda.
* DOM yang diekstrak sebelumnya sudah tidak relevan.

---

# Solusi Compose

Menggunakan koordinat layar.

```json
{
  "action": "clickXY",
  "x": 110,
  "y": 104
}
```

Hasil:

✅ Compose berhasil terbuka.

---

# Kendala Berikutnya

Action bawaan:

```json
{
  "action": "type"
}
```

ternyata membutuhkan selector.

Dari source code:

```js
page.type(selector, text)
```

bukan:

```js
page.keyboard.type(text)
```

Sehingga pendekatan:

```json
{
  "action": "clickXY",
  "x": 400,
  "y": 150
},
{
  "action": "type",
  "text": "email@example.com"
}
```

tidak dapat digunakan.

---

# Solusi Custom Action

## 1. pasteText

Ditambahkan action baru:

```json
{
  "action": "pasteText",
  "text": "example@mail.com"
}
```

Fungsi:

* Menempelkan teks ke elemen yang sedang fokus.
* Tidak membutuhkan selector.

---

## 2. pressKey

Ditambahkan action baru:

```json
{
  "action": "pressKey",
  "key": "Enter"
}
```

Implementasi:

```js
await page.keyboard.press(step.key);
```

Fungsi:

* Enter
* Tab
* Escape
* Arrow keys

tanpa membutuhkan selector.

---

# Workflow Final

## 1. Buka Mailbox

```json
{
  "action": "goto",
  "url": "{{ $('Get row(s)').item.json.link }}"
}
```

---

## 2. Tunggu Mailbox

```json
{
  "action": "wait",
  "ms": 20000
}
```

---

## 3. Klik Compose

```json
{
  "action": "clickXY",
  "x": 110,
  "y": 104
}
```

---

## 4. Isi Recipient

```json
{
  "action": "clickXY",
  "x": 430,
  "y": 145
}
```

```json
{
  "action": "pasteText",
  "text": "kulasse02@gmail.com"
}
```

```json
{
  "action": "pressKey",
  "key": "Enter"
}
```

---

## 5. Isi Subject

```json
{
  "action": "clickXY",
  "x": 430,
  "y": 180
}
```

```json
{
  "action": "pasteText",
  "text": "Test Email dari Mail.com"
}
```

---

## 6. Isi Body

```json
{
  "action": "clickXY",
  "x": 550,
  "y": 330
}
```

```json
{
  "action": "pasteText",
  "text": "Halo,\n\nIni email test dari Playwright melalui n8n.\n\nTerima kasih."
}
```

---

## 7. Screenshot Sebelum Kirim

```json
{
  "action": "screenshot",
  "name": "before_send",
  "fullPage": true
}
```

---

## 8. Klik Send

```json
{
  "action": "clickXY",
  "x": 1060,
  "y": 690
}
```

---

## 9. Screenshot Sesudah Kirim

```json
{
  "action": "screenshot",
  "name": "after_send",
  "fullPage": true
}
```

---

# Hasil Akhir

Status:

✅ Session Mail.com berhasil dipertahankan

✅ Mailbox berhasil dibuka

✅ Compose berhasil dibuka

✅ Recipient berhasil diisi

✅ Subject berhasil diisi

✅ Body email berhasil diisi

✅ Email berhasil dikirim

✅ Screenshot sebelum dan sesudah pengiriman berhasil dibuat

---

# Pelajaran Penting

Untuk aplikasi web modern seperti Mail.com:

1. Selector tidak selalu stabil.
2. Session restore dapat menghasilkan DOM berbeda.
3. Pendekatan berbasis koordinat + keyboard sering lebih robust.
4. Action custom berikut sangat membantu:

```json
{
  "action": "pasteText"
}
```

```json
{
  "action": "pressKey"
}
```

5. Kombinasi:

```text
clickXY
+
pasteText
+
pressKey
```

lebih efektif daripada mengandalkan selector dinamis.
