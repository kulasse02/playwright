import swaggerUi from "swagger-ui-express";

const registeredActions = [
  "goto",
  "fill",
  "click",
  "evaluateClick",
  "clickTextIfVisible",
  "clickText",
  "existsText",
  "clickXY",
  "dblclick",
  "press",
  "pressKey",
  "type",
  "select",
  "check",
  "uncheck",
  "wait",
  "waitForSelector",
  "waitForText",
  "waitForURL",
  "text",
  "html",
  "inputValue",
  "attribute",
  "url",
  "title",
  "screenshot",
  "saveSession",
  "evaluate",
  "hover",
  "focus",
  "scroll",
  "upload",
  "reload",
  "goBack",
  "goForward",
  "newPage",
  "closePage",
  "switchPage",
  "waitForResponse",
  "download",
  "waitForExternalInput",
  "typeVariable",
  "typeOtpHuman",
  "extract",
  "captureRequestHeader",
  "clickCF"
];

const spec = {
  openapi: "3.0.3",
  info: {
    title: "Playwright Automation API",
    description: `Headless browser automation API using Microsoft Playwright.
Jalankan automation browser (Chromium) via HTTP — klik, isi form, screenshot, extract data, manage session, dan banyak lagi.

Cocok untuk integrasi dengan n8n, Postman, atau automation platform lainnya.`,
    version: "2.0.0",
    contact: { name: "Playwright API" }
  },
  servers: [
    { url: "http://playwright-api:3000", description: "Docker internal (via n8n network)" },
    { url: "http://localhost:3000", description: "Local development" }
  ],
  paths: {
    "/": {
      get: {
        summary: "Health check",
        description: "Cek apakah service berjalan",
        operationId: "health",
        responses: {
          "200": {
            description: "Service OK",
            content: {
              "application/json": {
                example: { status: "ok", service: "playwright-api" }
              }
            }
          }
        }
      }
    },
    "/run": {
      post: {
        summary: "Jalankan browser automation",
        description: `Endpoint utama untuk menjalankan serangkaian step automation di browser Chromium.
Setiap step memiliki \`action\` dan parameter sesuai action-nya.

**Contoh request (login + screenshot):**
\`\`\`json
{
  "session": "router192",
  "saveSession": true,
  "headless": true,
  "viewport": { "width": 1280, "height": 720 },
  "steps": [
    { "action": "goto", "url": "http://192.168.18.1/" },
    { "action": "fill", "fields": [
      { "selector": "#username", "value": "admin" },
      { "selector": "#password", "value": "secret" }
    ]},
    { "action": "click", "selector": "#login-btn" },
    { "action": "screenshot", "name": "dashboard", "fullPage": true }
  ]
}
\`\`\``,
        operationId: "run",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/RunRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Eksekusi berhasil",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/RunResponse" }
              }
            }
          },
          "400": {
            description: "Request tidak valid",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" }
              }
            }
          },
          "500": {
            description: "Error saat eksekusi",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" }
              }
            }
          }
        }
      }
    },
    "/clear-session": {
      post: {
        summary: "Hapus session tersimpan",
        description: "Menghapus file session (cookies/storage state) yang tersimpan",
        operationId: "clearSession",
        requestBody: {
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ClearSessionRequest" }
            }
          }
        },
        responses: {
          "200": {
            description: "Session berhasil dihapus",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ClearSessionResponse" }
              }
            }
          }
        }
      }
    },
    "/sessions": {
      get: {
        summary: "Daftar session tersimpan",
        description: "Mendapatkan daftar semua session yang tersimpan di disk",
        operationId: "listSessions",
        responses: {
          "200": {
            description: "Daftar session",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SessionsResponse" }
              }
            }
          }
        }
      }
    },
    "/session/{name}/debug": {
      get: {
        summary: "Debug session tersimpan",
        description: "Mengembalikan metadata dan ringkasan storageState dari file session yang tersimpan",
        operationId: "sessionDebug",
        parameters: [
          {
            name: "name",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Nama session"
          }
        ],
        responses: {
          "200": {
            description: "Informasi debug session",
            content: {
              "application/json": {
                example: {
                  session: "stockbit_session",
                  exists: true,
                  file: "/sessions/stockbit_session.json",
                  cookies: 23,
                  origins: 4,
                  cookieDomains: [".stockbit.com"],
                  originsList: ["https://stockbit.com"],
                  lastModified: "2026-06-02T00:00:00.000Z",
                  storageStateLoaded: true
                }
              }
            }
          }
        }
      }
    },
    "/openapi.json": {
      get: {
        summary: "OpenAPI JSON spec",
        description: "Download spesifikasi OpenAPI 3.0 dalam format JSON",
        operationId: "openapiJson",
        responses: { "200": { description: "OpenAPI spec JSON" } }
      }
    },
    "/api-docs": {
      get: {
        summary: "Swagger UI",
        description: "Interactive API documentation (browser)",
        operationId: "swaggerUi",
        responses: { "200": { description: "Swagger UI HTML" } }
      }
    }
  },
  components: {
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          success: { type: "boolean", example: false },
          error: { type: "string", example: "Error message" }
        }
      },
      RunRequest: {
        type: "object",
        properties: {
          session: {
            type: "string",
            description: "Nama session untuk persist cookies/storage state",
            default: "default",
            example: "router192"
          },
          saveSession: {
            type: "boolean",
            description: "Simpan session ke disk setelah semua step selesai",
            default: false
          },
          headless: {
            type: "boolean",
            description: "Jalankan browser di mode headless",
            default: true
          },
          viewport: {
            type: "object",
            description: "Ukuran viewport browser (diabaikan jika device diisi)",
            properties: {
              width: { type: "integer", default: 1366 },
              height: { type: "integer", default: 768 }
            }
          },
          device: {
            type: "string",
            description: 'Nama device Playwright (contoh: "iPhone 13", "Pixel 5"). Meng-override viewport.',
            example: "iPhone 13"
          },
          userAgent: {
            type: "string",
            description: "Custom User-Agent string",
            example: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          },
          timeout: {
            type: "integer",
            description: "Default timeout dalam ms untuk setiap action",
            default: 30000
          },
          steps: {
            type: "array",
            description: "Array langkah automation yang akan dijalankan berurutan",
            items: { $ref: "#/components/schemas/Step" }
          }
        }
      },
      RunResponse: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          session: { type: "string" },
          usedSession: { type: "boolean", description: "Apakah session yang sudah ada digunakan" },
          results: {
            type: "object",
            description: "Hasil ekstraksi data (text, html, screenshot, evaluate, dll)",
            additionalProperties: true
          }
        },
        example: {
          success: true,
          session: "router192",
          usedSession: true,
          results: {
            title: "Router Admin",
            screenshot: "base64-encoded-image-data",
            sessionSaved: true
          }
        }
      },
      ClearSessionRequest: {
        type: "object",
        properties: {
          session: { type: "string", default: "default" }
        }
      },
      ClearSessionResponse: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          session: { type: "string" },
          cleared: { type: "boolean" }
        }
      },
      SessionsResponse: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          sessions: {
            type: "array",
            items: { type: "string" }
          }
        }
      },
      Step: {
        type: "object",
        description: "Satu langkah automation. Field yang diperlukan tergantung pada action.",
        properties: {
          action: {
            type: "string",
            description: "Tipe action yang akan dijalankan",
            enum: [
              "goto", "fill", "click", "evaluateClick", "clickTextIfVisible", "clickText",
              "existsText", "clickXY", "dblclick", "press", "type", "pasteText", "select",
              "check", "uncheck", "wait", "waitForSelector", "waitForText", "waitForURL",
              "text", "html", "inputValue", "attribute", "url", "title",
              "screenshot", "saveSession",
              "evaluate", "hover", "focus", "scroll", "upload", "reload",
              "goBack", "goForward", "newPage", "closePage", "switchPage",
              "waitForResponse", "download", "waitForExternalInput", "typeVariable",
              "typeOtpHuman", "extract", "captureRequestHeader", "frameFill"
            ]
          },
          selector: {
            type: "string",
            description: "CSS selector target element"
          },
          stockbitSmartLogin: {
            type: "boolean",
            description: "Jika true, click akan memeriksa status login Stockbit setelah klik dan masuk ke flow OTP bila terdeteksi"
          },
          name: {
            type: "string",
            description: "Nama key untuk hasil ekstraksi di response results"
          },
          timeout: {
            type: "integer",
            description: "Timeout khusus untuk step ini (override global timeout)"
          },
          url: {
            type: "string",
            description: "URL untuk navigasi (goto) atau pattern matching (waitForURL, waitForResponse)"
          },
          waitUntil: {
            type: "string",
            enum: ["load", "domcontentloaded", "networkidle", "commit"],
            default: "networkidle",
            description: "Kapan navigasi dianggap selesai"
          },
          value: {
            type: "string",
            description: "Nilai untuk diisi (fill) atau dipilih (select)"
          },
          fields: {
            type: "array",
            description: "Batch field untuk fill (multi-field) atau extract (multi-extract)",
            items: { type: "object" }
          },
          key: {
            type: "string",
            description: "Tombol keyboard untuk ditekan (press)"
          },
          text: {
            type: "string",
            description: "Teks target untuk action berbasis teks (clickText, clickTextIfVisible, waitForText) atau input text untuk type/pasteText"
          },
          exact: {
            type: "boolean",
            description: "Jika false, pencocokan teks menjadi tidak exact untuk action berbasis text"
          },
          delay: {
            type: "integer",
            minimum: 0,
            description: "Delay antar karakter dalam ms untuk action type"
          },
          variable: {
            type: "string",
            description: "Nama variable sumber nilai untuk typeVariable, typeOtpHuman, atau captureRequestHeader"
          },
          matchUrl: {
            type: "string",
            description: "Substring URL yang harus cocok sebelum header ditangkap"
          },
          header: {
            type: "string",
            description: "Nama header request yang akan disalin ke variable"
          },
          x: { type: "integer", description: "Koordinat X untuk click/mouse" },
          y: { type: "integer", description: "Koordinat Y untuk click/mouse" },
          ms: { type: "integer", default: 1000, description: "Durasi wait dalam ms" },
          state: {
            type: "string",
            enum: ["attached", "detached", "visible", "hidden"],
            default: "visible",
            description: "State yang diharapkan (waitForSelector)"
          },
          fullPage: { type: "boolean", default: false, description: "Screenshot full page" },
          type: {
            type: "string",
            enum: ["jpeg", "png"],
            default: "jpeg",
            description: "Format screenshot"
          },
          quality: {
            type: "integer",
            minimum: 0,
            maximum: 100,
            default: 60,
            description: "Kualitas screenshot (jpeg only)"
          },
          attribute: {
            type: "string",
            description: "Nama atribut HTML untuk diekstrak (attribute action)"
          },
          expression: {
            type: "string",
            description: "JavaScript expression untuk dievaluasi (evaluate)",
            example: "document.title"
          },
          arg: {
            description: "Argument yang diteruskan ke fungsi evaluate",
            example: { key: "value" }
          },
          position: {
            type: "string",
            enum: ["top", "bottom", "center"],
            description: "Posisi scroll (scroll action)"
          },
          file: {
            type: "string",
            description: "Base64-encoded file content untuk diupload (upload action)"
          },
          filename: {
            type: "string",
            description: "Nama file untuk upload atau download"
          },
          mimeType: {
            type: "string",
            description: "MIME type file (upload/download)",
            example: "image/png"
          },
          files: {
            type: "array",
            description: "Multiple files untuk upload (upload action)",
            items: {
              type: "object",
              properties: {
                file: { type: "string", description: "Base64 content" },
                filename: { type: "string" },
                mimeType: { type: "string" }
              }
            }
          },
          index: {
            type: "integer",
            description: "Index page (0-based) untuk switchPage"
          }
        }
      }
    },
    examples: {
      LoginScreenshotExample: {
        summary: "Login + Screenshot",
        value: {
          session: "router192",
          saveSession: true,
          headless: true,
          viewport: { width: 1280, height: 720 },
          steps: [
            { "action": "goto", "url": "http://192.168.18.1/" },
            { "action": "waitForSelector", "selector": "#txt_Username" },
            {
              "action": "fill",
              "fields": [
                { "selector": "#txt_Username", "value": "admin" },
                { "selector": "#txt_Password", "value": "password" }
              ]
            },
            { "action": "click", "selector": "#button" },
            { "action": "wait", "ms": 3000 },
            {
              "action": "screenshot",
              "name": "dashboard",
              "fullPage": false,
              "type": "jpeg",
              "quality": 50
            }
          ]
        }
      },
      OtpTypeExample: {
        summary: "OTP input React / Stockbit flow",
        value: {
          session: "stockbit",
          steps: [
            { "action": "goto", "url": "https://example.com/otp" },
            { "action": "waitForSelector", "selector": "input[data-cy='confirm-otp-input-box']" },
            {
              "action": "type",
              "selector": "input[data-cy='confirm-otp-input-box']",
              "text": "123456",
              "delay": 75
            }
          ]
        }
      },
      ClickTextExample: {
        summary: "Click visible text",
        value: {
          session: "text-click",
          steps: [
            { "action": "clickText", "text": "Continue", "exact": true },
            { "action": "clickTextIfVisible", "text": "Skip", "exact": false },
            { "action": "waitForText", "text": "Success", "exact": false }
          ]
        }
      },
      EvaluateClickExample: {
        summary: "Click via DOM evaluate",
        value: {
          session: "evaluate-click",
          steps: [
            { "action": "evaluateClick", "selector": "#continue" }
          ]
        }
      },
      ExistsTextExample: {
        summary: "Check visible text existence",
        value: {
          session: "exists-text",
          steps: [
            { "action": "existsText", "text": "Welcome", "exact": false, "name": "welcomeExists" }
          ]
        }
      },
      TypeVariableExample: {
        summary: "Type from variable",
        value: {
          session: "type-variable",
          variables: {
            otp: "123456"
          },
          steps: [
            { "action": "typeVariable", "selector": "input[name='otp']", "variable": "otp" }
          ]
        }
      },
      TypeOtpHumanExample: {
        summary: "Human-style OTP typing",
        value: {
          session: "otp-human",
          steps: [
            {
              "action": "typeOtpHuman",
              "selector": "input[data-cy='confirm-otp-input-box']",
              "value": "123456",
              "delay": 120,
              "submitOnComplete": true
            }
          ]
        }
      },
      CaptureRequestHeaderExample: {
        summary: "Capture a request header into a workflow variable",
        value: {
          session: "capture-header",
          steps: [
            {
              "action": "captureRequestHeader",
              "matchUrl": "exodus.stockbit.com",
              "header": "authorization",
              "variable": "stockbit_bearer"
            }
          ]
        }
      },
      WaitForExternalInputExample: {
        summary: "Pause execution for external input",
        value: {
          session: "external-input",
          keepAlive: true,
          steps: [
            { "action": "waitForExternalInput", "key": "resume-later" }
          ]
        }
      },
      StockbitSmartLoginExample: {
        summary: "Click with Stockbit smart login",
        value: {
          session: "stockbit-smart-login",
          steps: [
            {
              "action": "click",
              "selector": "#login-btn",
              "stockbitSmartLogin": true,
              "stockbitOtpKey": "stockbit_otp"
            }
          ]
        }
      },
      ExtractDataExample: {
        summary: "Extract data from page",
        value: {
          session: "extract-session",
          steps: [
            { "action": "goto", "url": "https://example.com" },
            {
              "action": "extract",
              "fields": [
                { "selector": "h1", "type": "text", "name": "heading" },
                { "selector": "p", "type": "text", "name": "paragraph" },
                { "selector": "a", "type": "attribute", "attribute": "href", "name": "link" }
              ]
            },
            { "action": "evaluate", "expression": "document.title", "name": "pageTitle" }
          ]
        }
      },
      MultiTabExample: {
        summary: "Multi-tab interaction",
        value: {
          session: "multi-tab",
          steps: [
            { "action": "goto", "url": "https://example.com" },
            { "action": "newPage", "url": "https://google.com" },
            { "action": "text", "selector": "h1", "name": "googleTitle" },
            { "action": "switchPage", "index": 0 },
            { "action": "title", "name": "originalTitle" },
            { "action": "closePage" }
          ]
        }
      }
    }
  }
};

export function setupSwagger(app) {
  console.log("[OPENAPI ACTIONS]", registeredActions.join(", "));

  app.get("/openapi.json", (req, res) => {
    res.json(spec);
  });

  const cssOptions = {
    customSiteTitle: "Playwright API - Swagger UI",
    customfavIcon: "https://playwright.dev/img/playwright-logo.svg"
  };

  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(spec, cssOptions));
}
