import fs from "fs";
import { describeContext, describePage, saveSession } from "../services/session.js";

function createUrlMatcher(pattern) {
  if (
    typeof pattern === "string" &&
    pattern.startsWith("/") &&
    pattern.endsWith("/") &&
    pattern.length > 1
  ) {
    const regex = new RegExp(pattern.slice(1, -1));
    return (url) => regex.test(url);
  }
  return (url) => url.includes(pattern);
}

function isSessionExpiredText(text = "") {
  const value = String(text);
  return value.includes("Sesi habis") || value.includes("Session expired");
}

async function hasSessionExpiredIndicators(page) {
  const url = page.url();
  if (url.includes("/auth/websocket/key")) return true;

  const bodyText = await page.locator("body").innerText().catch(() => "");
  return isSessionExpiredText(bodyText);
}

async function clickVisibleText(page, text, exact = true) {
  const locator = await findVisibleTextLocator(page, text, exact);
  if (!locator) return false;
  await locator.click();
  return true;
}

async function recoverExpiredSession(state) {
  if (state._sessionRecoveryRunning) return false;
  state._sessionRecoveryRunning = true;

  try {
    console.log("[CLICK RECOVERY BUTTON]");
    const clicked = await clickVisibleText(state.page, "Kembali ke Halaman Utama", true);
    if (!clicked) {
      return false;
    }

    await state.page.waitForNavigation({
      waitUntil: "domcontentloaded",
      timeout: state.timeout || 30000
    }).catch(() => {});
    console.log("[RECOVERY URL]", state.page.url());
    return true;
  } finally {
    state._sessionRecoveryRunning = false;
  }
}

async function detectAndRecoverSessionExpired(state, responseOrPage) {
  let detected = false;
  const response = responseOrPage?.response ? responseOrPage.response : responseOrPage;

  if (response && typeof response.status === "function") {
    const url = response.url();
    if (url.includes("/auth/websocket/key") && response.status() === 401) {
      detected = true;
    }
  }

  if (!detected && state.page) {
    detected = await hasSessionExpiredIndicators(state.page).catch(() => false);
  }

  if (!detected) return false;

  console.log("[SESSION EXPIRED DETECTED]");
  return recoverExpiredSession(state);
}

function logPageState(prefix, step, state) {
  const contextId = describeContext(state.context);
  const pageId = describePage(state.page);
  let url = "";
  try {
    url = state.page?.url?.() || "";
  } catch {}
  console.log(prefix, `step=${step}`, `${contextId}`, `${pageId}`, `url=${url}`);
}

async function findVisibleTextLocator(page, text, exact = true) {
  const roleLocator = page.getByRole("button", {
    name: text,
    exact
  });

  if (await roleLocator.count()) {
    const visible = await roleLocator.first().isVisible().catch(() => false);
    if (visible) return roleLocator.first();
  }

  const textLocator = page.getByText(text, { exact });
  if (await textLocator.count()) {
    const visible = await textLocator.first().isVisible().catch(() => false);
    if (visible) return textLocator.first();
  }

  return null;
}

async function logClickTarget(page, selector) {
  const info = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return null;

    return {
      outerHTML: el.outerHTML,
      tagName: el.tagName,
      role: el.getAttribute("role"),
      onclick: el.getAttribute("onclick"),
      hasReactProps: Boolean(el[Object.keys(el).find(k => k.startsWith("__reactProps"))])
    };
  }, selector).catch(() => null);

  console.log("[CLICK HANDLERS]", selector, info);
}

async function isElementVisible(page, selector) {
  const locator = page.locator(selector);
  const count = await locator.count().catch(() => 0);
  if (!count) return false;

  return locator.first().isVisible().catch(() => false);
}

async function detectStockbitLoginState(page) {
  const url = page.url();
  const successPathMatch =
    url.includes("/stream") ||
    url.includes("/watchlist") ||
    url.includes("/market");

  if (successPathMatch) {
    return { status: "success", reason: "url" };
  }

  const profileSelectors = [
    "[data-cy='profile']",
    "[data-testid*='profile']",
    "[data-cy*='profile']",
    "a[href*='/profile']"
  ];

  for (const selector of profileSelectors) {
    if (await isElementVisible(page, selector)) {
      return { status: "success", reason: `profile:${selector}` };
    }
  }

  const otpSelectors = [
    "input[data-cy='confirm-otp-input-box']",
    "input[data-cy*='otp']",
    "input[data-cy*='OTP']",
    "input[name*='otp']",
    "input[name*='OTP']",
    "input[placeholder*='OTP']",
    "input[placeholder*='otp']",
    "input[placeholder*='Kode']",
    "input[autocomplete='one-time-code']",
    "input[id*='otp']",
    "input[id*='OTP']",
    "input[type='tel']",
    "[data-cy*='otp'] input",
    "[data-cy*='OTP'] input",
    ".otp-input input",
    ".otp-box input",
    "input[inputmode='numeric']:not([type='hidden'])"
  ];

  for (const selector of otpSelectors) {
    if (await isElementVisible(page, selector)) {
      return { status: "otp", detectedBy: selector };
    }
  }

  return { status: "unknown" };
}

async function captureStockbitDebugArtifacts(page) {
  const otpSelector = "input[data-cy='confirm-otp-input-box']";
  const profileSelector = "[data-cy='profile']";
  const [title, otpExists, profileExists, bodyText, screenshot, bodyHtml] = await Promise.all([
    page.title().catch(() => null),
    isElementVisible(page, otpSelector),
    isElementVisible(page, profileSelector),
    page.locator("body").innerText().catch(() => ""),
    page.screenshot({ fullPage: true, type: "png" }).then(buffer => buffer.toString("base64")).catch(() => null),
    page.locator("body").innerHTML().catch(() => null)
  ]);

  const bodyContains = {
    SesiHabis: bodyText.includes("Sesi habis"),
    Logout: bodyText.includes("Logout"),
    Watchlist: bodyText.includes("Watchlist"),
    Portfolio: bodyText.includes("Portfolio"),
    Stream: bodyText.includes("Stream")
  };

  return {
    url: page.url(),
    title,
    otpExists,
    profileExists,
    bodyContains,
    screenshot,
    bodyHtml
  };
}

function removePageListener(page, eventName, handler) {
  if (typeof page.off === "function") {
    page.off(eventName, handler);
    return;
  }

  if (typeof page.removeListener === "function") {
    page.removeListener(eventName, handler);
  }
}

const handlers = {

  goto: async (state, step, timeout) => {
    await state.page.goto(step.url, {
      waitUntil: step.waitUntil || "networkidle",
      timeout: step.timeout || timeout
    });
  },

  fill: async (state, step, timeout) => {
    if (Array.isArray(step.fields)) {
      for (const field of step.fields) {
        await state.page.fill(field.selector, field.value ?? "", {
          timeout: field.timeout || timeout
        });
      }
    } else {
      await state.page.fill(step.selector, step.value ?? "", {
        timeout: step.timeout || timeout
      });
    }
  },

  frameFill: async (state, step, timeout) => {
    if (typeof step.frame !== "string" || !step.frame.trim()) {
      throw new Error("Action frameFill membutuhkan frame selector yang valid");
    }

    const frameLocator = state.page.frameLocator(step.frame);
    const targetSelector = typeof step.selector === "string" && step.selector.trim()
      ? step.selector
      : "body";

    await frameLocator.locator(targetSelector).fill(step.value ?? "", {
      timeout: step.timeout || timeout
    });
  },

  click: async (state, step, timeout) => {
    console.log("[URL BEFORE CLICK]", state.page.url());
    console.log("[CLICK BEFORE]", step.selector);
    const baseLocator = state.page.locator(step.selector);
    const locator = baseLocator.first();
    const count = await baseLocator.count();
    const text = await locator.innerText().catch(() => null);
    const html = await locator.evaluate(el => el.outerHTML).catch(() => null);

    console.log("[CLICK TARGET]", {
      selector: step.selector,
      count,
      text,
      html
    });

    if (count > 1) {
      console.log("[CLICK WARNING] selector matches multiple elements", step.selector);
    }

    if (step.expectText) {
      const actualText = await locator.innerText().catch(() => null);
      if (!actualText || !actualText.includes(step.expectText)) {
        throw new Error(
          `Click target mismatch. Expected text "${step.expectText}" but got "${actualText}"`
        );
      }
    }

    await locator.click({
      timeout: step.timeout || timeout
    });
    console.log("[CLICK SUCCESS]", {
      selector: step.selector,
      url: state.page.url()
    });
    console.log("[CLICK AFTER]", step.selector);
    await state.page.waitForTimeout(1000);
    console.log("[URL AFTER CLICK]", state.page.url());

    if (step.stockbitSmartLogin === true) {
      await state.page.waitForTimeout(10000);

      const loginState = await detectStockbitLoginState(state.page);
      if (loginState.status === "otp") {
        state.waitKey = step.waitKey || step.stockbitOtpKey || "stockbit_otp";
        state.currentStepIndex += 1;
        return {
          status: "waiting",
          waitKey: state.waitKey
        };
      }

      if (loginState.status === "success") {
        return {
          status: "completed"
        };
      }

      const debug = await captureStockbitDebugArtifacts(state.page);
      const failureMessage = [
        "Stockbit smart login failed.",
        `URL:`,
        `${debug.url}`,
        ``,
        `Title:`,
        `${debug.title ?? ""}`,
        ``,
        `OTP:`,
        `${debug.otpExists}`,
        ``,
        `Profile:`,
        `${debug.profileExists}`,
        ``,
        `BodyContainsSesiHabis:`,
        `${debug.bodyContains.SesiHabis}`,
        ``,
        `BodyContainsLogout:`,
        `${debug.bodyContains.Logout}`,
        ``,
        `BodyContainsWatchlist:`,
        `${debug.bodyContains.Watchlist}`,
        ``,
        `BodyContainsPortfolio:`,
        `${debug.bodyContains.Portfolio}`,
        ``,
        `BodyContainsStream:`,
        `${debug.bodyContains.Stream}`
      ].join("\n");
      const error = new Error(
        failureMessage
      );
      error.stockbitDebug = debug;
      throw error;
    }
  },

  evaluateClick: async (state, step) => {
    const selector = step.selector;
    console.log("[EVALUATE CLICK BEFORE]", selector);
    await state.page.evaluate(sel => {
      const el = document.querySelector(sel);

      if (!el) {
        throw new Error(`Element not found: ${sel}`);
      }

      el.click();
    }, selector);
    console.log("[EVALUATE CLICK AFTER]", selector);
  },

  clickTextIfVisible: async (state, step) => {
    const text = step.text;
    const exact = step.exact !== false;
    const locator = await findVisibleTextLocator(state.page, text, exact);

    if (!locator) {
      console.log("[TEXT NOT FOUND]", text);
      return false;
    }

    await locator.click();
    console.log("[TEXT CLICKED]", text);
    return true;
  },

  clickText: async (state, step, timeout) => {
    const text = step.text;
    const exact = step.exact !== false;
    console.log("[CLICK TEXT]", text);

    const locator = await findVisibleTextLocator(state.page, text, exact);
    if (!locator) {
      throw new Error(`Visible text not found: ${text}`);
    }

    await Promise.all([
      state.page.waitForNavigation({
        waitUntil: step.waitUntil || "domcontentloaded",
        timeout: step.timeout || timeout
      }).catch(() => null),
      locator.click({ timeout: step.timeout || timeout })
    ]);

    console.log("[CLICK TEXT SUCCESS]", {
      text,
      url: state.page.url()
    });
    return true;
  },

  existsText: async (state, step) => {
    const text = step.text;
    const exact = step.exact !== false;
    const locator = await findVisibleTextLocator(state.page, text, exact);
    const exists = Boolean(locator);

    state.results[step.name || text] = exists;
    return exists;
  },

  clickXY: async (state, step) => {
    await state.page.mouse.click(step.x, step.y);
  },

  clickCF: async (state, step, timeout) => {
    const optTimeout = step.timeout || timeout || 20000;
    console.log("[CLICK_CF START] Memulai proses penyelesaian Cloudflare / Turnstile (Smart Solver)...");

    const currentUrl = state.page.url();
    const siteKey = step.siteKey || step.sitekey || "0x4AAAAAAD1B9GOEfUpOVP4w";
    const solverEndpoints = [
      step.solverUrl,
      "http://172.17.18.254:5000/cloudflare",
      "http://172.19.0.1:5000/cloudflare"
    ].filter(Boolean);

    // 1. Ambil token Turnstile instan melalui service cf-bypass solver
    for (const endpoint of solverEndpoints) {
      try {
        console.log(`[CLICK_CF SOLVER] Meminta token Turnstile ke ${endpoint}...`);
        const urlObj = new URL(currentUrl);
        const domain = `${urlObj.protocol}//${urlObj.host}`;

        const controller = new AbortController();
        const fetchTimeout = setTimeout(() => controller.abort(), 12000);

        const solverResp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "turnstile",
            domain: domain,
            siteKey: siteKey
          }),
          signal: controller.signal
        });
        clearTimeout(fetchTimeout);

        if (solverResp.ok) {
          const solverData = await solverResp.json();
          const token = solverData.token;

          if (token && typeof token === "string" && token.length > 20) {
            console.log(`[CLICK_CF SOLVER SUCCESS] Token Turnstile didapatkan via ${endpoint}! (${solverData.elapsed || "instant"})`);
            
            // Suntikkan token ke DOM dan panggil onTurnstileSuccess
            await state.page.evaluate((tok) => {
              const inputs = document.querySelectorAll('input[name="cf-turnstile-response"], input[id*="cf-chl-widget"]');
              inputs.forEach(i => i.value = tok);
              if (typeof onTurnstileSuccess === "function") {
                onTurnstileSuccess(tok);
              }
            }, token).catch(() => {});

            if (step.name) state.results[step.name] = token;
            return token;
          }
        }
      } catch (solverErr) {
        console.log(`[CLICK_CF SOLVER RETRY] Gagal via ${endpoint}: ${solverErr.message}`);
      }
    }

    // 2. Fallback: Klik manual / frameLocator jika solver tidak merespons
    await state.page.evaluate(() => {
      if (typeof triggerTurnstileRender === "function") triggerTurnstileRender();
      if (typeof maybeRenderTurnstile === "function") {
        window.captchaNeeded = true;
        window.turnstileTriggered = true;
        maybeRenderTurnstile();
      }
    }).catch(() => {});

    const iframeSelector = step.selector || "iframe[src*='challenges.cloudflare.com'], iframe[src*='turnstile'], #turnstile-widget iframe, .cf-turnstile iframe";
    let clicked = false;
    const startTime = Date.now();

    while (Date.now() - startTime < optTimeout) {
      try {
        const tokenVal = await state.page.evaluate(() => {
          const input = document.querySelector('input[name="cf-turnstile-response"]') || document.querySelector('input[id*="cf-chl-widget"]');
          return input ? input.value : "";
        });

        if (tokenVal && tokenVal.length > 20) {
          console.log("[CLICK_CF] Token Turnstile sudah terisi!", tokenVal.slice(0, 30) + "...");
          await state.page.evaluate((tok) => {
            if (typeof onTurnstileSuccess === "function") onTurnstileSuccess(tok);
          }, tokenVal).catch(() => {});

          if (step.name) state.results[step.name] = tokenVal;
          return tokenVal;
        }

        try {
          const cfFrame = state.page.frameLocator('iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"]').first();
          const checkbox = cfFrame.locator('input[type="checkbox"], .ctp-checkbox-label, #challenge-stage, label, body').first();
          const isVisible = await checkbox.isVisible({ timeout: 1500 }).catch(() => false);
          if (isVisible) {
            console.log("[CLICK_CF] Mengklik Turnstile checkbox via FrameLocator...");
            await checkbox.click({ timeout: 2000, force: true }).catch(() => {});
            clicked = true;
            await state.page.waitForTimeout(1000);
          }
        } catch (frameErr) {}

        const iframeElement = await state.page.$(iframeSelector);
        if (iframeElement) {
          const box = await iframeElement.boundingBox();
          if (box && box.width > 20 && box.height > 20) {
            const targetX = Math.round(box.x + Math.min(32, box.width / 4));
            const targetY = Math.round(box.y + box.height / 2);
            await state.page.mouse.move(targetX, targetY, { steps: 18 });
            await state.page.waitForTimeout(100);
            await state.page.mouse.down();
            await state.page.waitForTimeout(60);
            await state.page.mouse.up();
            clicked = true;
            break;
          }
        }
      } catch (err) {}
      await state.page.waitForTimeout(600);
    }

    if (step.name) state.results[step.name] = clicked;
    return clicked;
  },

  dblclick: async (state, step, timeout) => {
    await state.page.dblclick(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  press: async (state, step, timeout) => {
    await state.page.press(step.selector, step.key, {
      timeout: step.timeout || timeout
    });
  },

  pressKey: async (state, step, timeout) => {
    const key = typeof step.key === "string" && step.key.trim() ? step.key : "Enter";
    const optTimeout = step.timeout || timeout;

    if (typeof step.selector === "string" && step.selector.trim()) {
      await state.page.press(step.selector, key, {
        timeout: optTimeout
      });
      return;
    }

    if (typeof state.page.keyboard?.press !== "function") {
      throw new Error("Action pressKey membutuhkan keyboard page yang valid");
    }

    await state.page.keyboard.press(key, {
      timeout: optTimeout
    });
  },

  type: async (state, step, timeout) => {
    if (typeof step.selector !== "string" || !step.selector.trim()) {
      throw new Error("Action type membutuhkan selector yang valid");
    }
    if (typeof step.text !== "string") {
      throw new Error("Action type membutuhkan text bertipe string");
    }
    if (step.delay !== undefined && (!Number.isInteger(step.delay) || step.delay < 0)) {
      throw new Error("Action type: delay harus integer >= 0");
    }

    const locator = state.page.locator(step.selector);
    const optTimeout = step.timeout || timeout;

    await locator.waitFor({
      state: "visible",
      timeout: optTimeout
    });

    await locator.click({ timeout: optTimeout });
    await locator.clear({ timeout: optTimeout });
    await locator.pressSequentially(step.text, {
      delay: step.delay ?? 50
    });
  },

  pasteText: async (state, step, timeout) => {
    if (typeof step.text !== "string") {
      throw new Error("Action pasteText membutuhkan text bertipe string");
    }

    const optTimeout = step.timeout || timeout;

    if (typeof step.selector === "string" && step.selector.trim()) {
      const locator = state.page.locator(step.selector);
      await locator.waitFor({
        state: "visible",
        timeout: optTimeout
      });
      await locator.click({ timeout: optTimeout });
    }

    await state.page.keyboard.insertText(step.text);
  },

  select: async (state, step, timeout) => {
    await state.page.selectOption(step.selector, step.value, {
      timeout: step.timeout || timeout
    });
  },

  check: async (state, step, timeout) => {
    await state.page.check(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  uncheck: async (state, step, timeout) => {
    await state.page.uncheck(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  wait: async (state, step) => {
    await state.page.waitForTimeout(step.ms || 1000);
  },

  waitForSelector: async (state, step, timeout) => {
    await state.page.waitForSelector(step.selector, {
      state: step.state || "visible",
      timeout: step.timeout || timeout
    });
  },

  waitForText: async (state, step, timeout) => {
    const locator = state.page.getByText(step.text, { exact: step.exact !== false });
    await locator.waitFor({
      state: "visible",
      timeout: step.timeout || timeout
    });
  },

  waitForURL: async (state, step, timeout) => {
    await state.page.waitForURL(step.url, {
      timeout: step.timeout || timeout
    });
  },

  text: async (state, step, timeout) => {
    state.results[step.name || step.selector] = await state.page.textContent(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  html: async (state, step, timeout) => {
    state.results[step.name || step.selector] = await state.page.innerHTML(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  inputValue: async (state, step, timeout) => {
    state.results[step.name || step.selector] = await state.page.inputValue(step.selector, {
      timeout: step.timeout || timeout
    });
  },

  attribute: async (state, step, timeout) => {
    state.results[step.name || `${step.selector}_${step.attribute}`] =
      await state.page.getAttribute(step.selector, step.attribute, {
        timeout: step.timeout || timeout
      });
  },

  url: async (state, step) => {
    state.results[step.name || "url"] = state.page.url();
  },

  title: async (state, step) => {
    state.results[step.name || "title"] = await state.page.title();
  },

  screenshot: async (state, step) => {
    const options = {
      fullPage: step.fullPage ?? false,
      type: step.type || "png"
    };
    if ((step.type || "png") === "jpeg") {
      options.quality = step.quality || 60;
    }
    const buffer = await state.page.screenshot(options);
    state.results[step.name || "screenshot"] = buffer.toString("base64");
  },


  saveSession: async (state) => {
    if (state.sessionFile) {
      await state.page?.waitForLoadState?.("networkidle", { timeout: state.timeout || 30000 }).catch(() => {});
      console.log("[SAVE SESSION]", `contextId=${describeContext(state.context)}`, `pageCount=${state.pages?.length || 0}`, `pageUrls=${JSON.stringify((state.pages || []).map(page => {
        try { return page.url(); } catch { return ""; }
      }))}`);
      await saveSession(state.context, state.sessionFile);
      state.results.sessionSaved = true;
    }
  },

  evaluate: async (state, step, timeout) => {
    const result = step.arg !== undefined
      ? await state.page.evaluate(step.expression, step.arg)
      : await state.page.evaluate(step.expression);
    state.results[step.name || "evaluate"] = result;
  },

  hover: async (state, step, timeout) => {
    await state.page.hover(step.selector, { timeout: step.timeout || timeout });
  },

  focus: async (state, step, timeout) => {
    await state.page.focus(step.selector, { timeout: step.timeout || timeout });
  },

  scroll: async (state, step) => {
    if (step.selector) {
      if (step.position === "top") {
        await state.page.locator(step.selector).scrollIntoViewIfNeeded({ block: "start" });
      } else if (step.position === "center") {
        await state.page.locator(step.selector).scrollIntoViewIfNeeded({ block: "center" });
      } else {
        await state.page.locator(step.selector).scrollIntoViewIfNeeded();
      }
    } else if (step.position === "top") {
      await state.page.evaluate(() => window.scrollTo(0, 0));
    } else if (step.position === "bottom") {
      await state.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    } else if (step.x !== undefined || step.y !== undefined) {
      await state.page.evaluate(({ x, y }) => window.scrollTo(x || 0, y || 0), { x: step.x || 0, y: step.y || 0 });
    }
  },

  upload: async (state, step, timeout) => {
    if (Array.isArray(step.files)) {
      const fileObjects = step.files.map(f => ({
        name: f.filename || "file",
        mimeType: f.mimeType || "application/octet-stream",
        buffer: Buffer.from(f.file, "base64")
      }));
      await state.page.setInputFiles(step.selector, fileObjects);
    } else {
      const fileBuffer = Buffer.from(step.file, "base64");
      await state.page.setInputFiles(step.selector, {
        name: step.filename || "file",
        mimeType: step.mimeType || "application/octet-stream",
        buffer: fileBuffer
      });
    }
  },

  reload: async (state, step, timeout) => {
    await state.page.reload({
      waitUntil: step.waitUntil || "networkidle",
      timeout: step.timeout || timeout
    });
  },

  goBack: async (state, step, timeout) => {
    await state.page.goBack({
      waitUntil: step.waitUntil || "networkidle",
      timeout: step.timeout || timeout
    });
  },

  goForward: async (state, step, timeout) => {
    await state.page.goForward({
      waitUntil: step.waitUntil || "networkidle",
      timeout: step.timeout || timeout
    });
  },

  newPage: async (state, step, timeout) => {
    const newPage = await state.context.newPage();
    console.log("[PAGE CREATED]", `contextId=${describeContext(state.context)}`, `pageId=${describePage(newPage)}`, `url=${newPage.url()}`);
    state.page = newPage;
    state.pages.push(newPage);
    state.currentPageIndex = state.pages.length - 1;
    newPage.on("dialog", async (dialog) => {
      try {
        await dialog.accept();
      } catch (e) {
        // Dialog may have been dismissed already — safe to ignore
      }
    });
    newPage.on("request", request => {
      const url = request.url();

      if (
        url.includes("otp") ||
        url.includes("verify") ||
        url.includes("device") ||
        url.includes("auth")
      ) {
        console.log("[REQUEST]", request.method(), url);
      }
    });
    newPage.on("response", async response => {
      const url = response.url();

      if (
        url.includes("otp") ||
        url.includes("verify") ||
        url.includes("device") ||
        url.includes("auth")
      ) {
        console.log("[RESPONSE]", response.status(), url);
      }
    });
    newPage.on("requestfailed", request => {
      console.log("[REQUEST FAILED]", request.url(), request.failure()?.errorText);
    });
    newPage.on("response", async response => {
      await detectAndRecoverSessionExpired(state, response).catch(() => {});
    });
    newPage.setDefaultTimeout(timeout);
    newPage.setDefaultNavigationTimeout(timeout);

    if (Array.isArray(state.captureRequestHeaderListeners)) {
      for (const listener of state.captureRequestHeaderListeners) {
        newPage.on("request", listener);
        console.log("[REQUEST HEADER LISTENER REATTACHED]", {
          pageIndex: state.currentPageIndex,
          matchUrl: listener.matchUrl,
          header: listener.header,
          variable: listener.variable
        });
      }
    }

    if (step.url) {
      await newPage.goto(step.url, {
        waitUntil: step.waitUntil || "networkidle",
        timeout: step.timeout || timeout
      });
    }

    if (step.name) {
      state.results[step.name] = state.currentPageIndex;
    }
  },

  closePage: async (state) => {
    if (state.pages.length <= 1) {
      throw new Error("Cannot close the last remaining page");
    }
    await state.page.close();
    state.pages.splice(state.currentPageIndex, 1);
    state.currentPageIndex = Math.min(state.currentPageIndex, state.pages.length - 1);
    state.page = state.pages[state.currentPageIndex];
  },

  switchPage: async (state, step) => {
    if (step.index !== undefined) {
      if (step.index < 0 || step.index >= state.pages.length) {
        throw new Error(`Page index ${step.index} out of range (0-${state.pages.length - 1})`);
      }
      state.currentPageIndex = step.index;
    } else if (step.url) {
      const currentUrls = await Promise.all(state.pages.map(p => p.url()));
      const idx = currentUrls.findIndex(u => u.includes(step.url));
      if (idx === -1) throw new Error(`No page found with URL containing: ${step.url}`);
      state.currentPageIndex = idx;
    } else {
      throw new Error("switchPage requires index or url parameter");
    }
    state.page = state.pages[state.currentPageIndex];
    console.log("[STEP END]", `step=switchPage`, `contextId=${describeContext(state.context)}`, `pageId=${describePage(state.page)}`, `url=${state.page.url()}`);
  },

  waitForResponse: async (state, step, timeout) => {
    const matcher = createUrlMatcher(step.url);
    const response = await state.page.waitForResponse(
      resp => matcher(resp.url()),
      { timeout: step.timeout || timeout }
    );

    const body = await response.body();
    const contentType = response.headers()["content-type"] || "";
    const isJson = contentType.includes("json");

    state.results[step.name || "response"] = {
      status: response.status(),
      statusText: response.statusText(),
      headers: response.headers(),
      body: isJson ? JSON.parse(body.toString("utf-8")) : body.toString("utf-8")
    };
  },

  download: async (state, step, timeout) => {
    const optTimeout = step.timeout || timeout;

    let download;
    if (step.selector) {
      [download] = await Promise.all([
        state.page.waitForEvent("download", { timeout: optTimeout }),
        state.page.click(step.selector, { timeout: optTimeout })
      ]);
    } else {
      download = await state.page.waitForEvent("download", { timeout: optTimeout });
    }

    const filePath = await download.path();
    const buffer = fs.readFileSync(filePath);
    const suggestedFilename = download.suggestedFilename();

    state.results[step.name || "download"] = {
      filename: suggestedFilename,
      mimeType: step.mimeType || "application/octet-stream",
      data: buffer.toString("base64")
    };
  },

  captureRequestHeader: async (state, step) => {
    const matchUrl = step.matchUrl;
    const headerName = step.header?.toLowerCase();
    const variableName = step.variable;

    if (typeof matchUrl !== "string" || !matchUrl.trim()) {
      throw new Error("captureRequestHeader membutuhkan matchUrl yang valid");
    }
    if (typeof headerName !== "string" || !headerName.trim()) {
      throw new Error("captureRequestHeader membutuhkan header yang valid");
    }
    if (typeof variableName !== "string" || !variableName.trim()) {
      throw new Error("captureRequestHeader membutuhkan variable yang valid");
    }

    const handler = request => {
      const url = request.url();
      console.log("[CAPTURE HEADER START]", {
        url,
        matchUrl,
        header: step.header,
        variable: variableName
      });
      if (!url.startsWith(matchUrl)) return;

      console.log("[CAPTURE HEADER MATCH]", {
        url,
        matchUrl,
        header: step.header,
        variable: variableName
      });

      const headers = request.headers();
      const value = headers[headerName] ?? headers[step.header];
      console.log("[REQUEST HEADER VALUE]", {
        exists: typeof value === "string",
        length: typeof value === "string" ? value.length : 0,
        preview: typeof value === "string" ? value.slice(0, 120) : null
      });
      if (typeof value !== "string" || !value.startsWith("Bearer ")) return;

      if (!Array.isArray(state.variables[variableName])) {
        state.variables[variableName] = [];
      }

      if (!state.variables[variableName].includes(value)) {
        state.variables[variableName].push(value);
        state.results[variableName] = [...state.variables[variableName]];
        console.log("[BEARER ADDED]", {
          variable: step.variable,
          count: state.variables[variableName].length
        });
      } else {
        state.results[variableName] = [...state.variables[variableName]];
        console.log("[BEARER DUPLICATE SKIPPED]");
      }
      console.log("[TOTAL UNIQUE BEARERS]", {
        variable: step.variable,
        count: state.variables[variableName].length
      });
    };

    state.page.on("request", handler);
    state.captureRequestHeaderListeners = state.captureRequestHeaderListeners || [];
    handler.matchUrl = matchUrl;
    handler.header = step.header;
    handler.variable = variableName;
    state.captureRequestHeaderListeners.push(handler);
    state.cleanupCallbacks = state.cleanupCallbacks || [];
    state.cleanupCallbacks.push(() => {
      for (const page of state.pages || [state.page]) {
        removePageListener(page, "request", handler);
      }
    });

    console.log("[REQUEST HEADER LISTENER REGISTERED]", {
      matchUrl,
      header: step.header,
      variable: variableName
    });
  },

  waitForExternalInput: async (state, step, timeout) => {
    if (!state.keepAlive) {
      throw new Error("waitForExternalInput requires keepAlive=true");
    }

    state.waitKey = step.key || null;
    state.currentStepIndex += 1;
    throw Object.assign(new Error("EXECUTION_WAIT"), {
      code: "EXECUTION_WAIT",
      waitKey: state.waitKey,
      timeout: step.timeout || timeout
    });
  },

  typeVariable: async (state, step, timeout) => {
    const value = state.variables?.[step.variable];
    if (typeof value !== "string") {
      throw new Error(`Variable ${step.variable} tidak tersedia atau bukan string`);
    }

    const locator = state.page.locator(step.selector);
    const optTimeout = step.timeout || timeout;

    await locator.waitFor({
      state: "visible",
      timeout: optTimeout
    });

    console.log("[URL BEFORE CLICK]", state.page.url());
    console.log("[CLICK BEFORE]", step.selector);
    await locator.click({ timeout: optTimeout });
    console.log("[CLICK AFTER]", step.selector);
    await state.page.waitForTimeout(1000);
    console.log("[URL AFTER CLICK]", state.page.url());
    await locator.clear({ timeout: optTimeout });
    await locator.pressSequentially(value, {
      delay: step.delay ?? 50
    });
  },

  typeOtpHuman: async (state, step, timeout) => {
    const optTimeout = step.timeout || timeout;
    const selector = step.selector;
    const value =
      typeof step.value === "string"
        ? step.value
        : state.variables?.[step.variable];

    if (!selector) {
      throw new Error("typeOtpHuman membutuhkan selector yang valid");
    }

    if (!value) {
      throw new Error(
        `OTP value not found. value=${step.value} variable=${step.variable}`
      );
    }

    console.log("[OTP START]");
    console.log("[OTP VALUE]", value);

    const locator = state.page.locator(selector);
    await locator.waitFor({
      state: "visible",
      timeout: optTimeout
    });

    await logClickTarget(state.page, selector);

    await locator.focus({ timeout: optTimeout });
    const focused = await locator.evaluate(el => document.activeElement === el);
    console.log("[OTP FOCUSED]", focused);

    await locator.pressSequentially(value, {
      delay: step.delay || 120
    });

    const finalValue = await locator.inputValue();
    console.log("[OTP FINAL VALUE]", finalValue);

    if (finalValue !== value) {
      throw new Error(`OTP typing failed. expected=${value} actual=${finalValue}`);
    }

    await state.page.waitForTimeout(500);

    if (step.submitOnComplete === true) {
      await locator.press("Enter");
    }

    console.log("[ACTIVE ELEMENT]", await state.page.evaluate(() => document.activeElement?.outerHTML));
    console.log("[OTP END]");
  },

  extract: async (state, step, timeout) => {
    const fields = step.fields || [];
    for (const field of fields) {
      const name = field.name || field.selector;
      const ft = field.timeout || timeout;

      switch (field.type || "text") {
        case "text":
          state.results[name] = await state.page.textContent(field.selector, { timeout: ft });
          break;
        case "html":
          state.results[name] = await state.page.innerHTML(field.selector, { timeout: ft });
          break;
        case "inputValue":
          state.results[name] = await state.page.inputValue(field.selector, { timeout: ft });
          break;
        case "attribute":
          state.results[name] = await state.page.getAttribute(field.selector, field.attribute, { timeout: ft });
          break;
        case "count":
          state.results[name] = await state.page.locator(field.selector).count();
          break;
        case "allText":
          state.results[name] = await state.page.locator(field.selector).allTextContents();
          break;
        default:
          throw new Error(`Unknown extract type: ${field.type}`);
      }
    }
  }

};

export async function executeSteps(state, steps, options = {}) {
  const timeout = options.timeout || 30000;
  const startIndex = state.currentStepIndex || 0;

  state.page.on("response", async response => {
    await detectAndRecoverSessionExpired(state, response).catch(() => {});
  });

  for (let index = startIndex; index < steps.length; index += 1) {
    const step = steps[index];
    const handler = handlers[step.action];
    if (!handler) {
      throw new Error(`Action tidak dikenal: ${step.action}`);
    }
    logPageState("[STEP START]", step.action, state);
    state.currentStepIndex = index;
    console.log("[RESUME] step index", index);
    console.log("[RESUME] executing", step.action);
    try {
      const effectiveStep =
        step.action === "pressKey" && typeof step.key !== "string"
          ? { ...step, key: "Enter" }
          : step;
      const result = await handler(state, effectiveStep, timeout);
      if (result?.status === "waiting") {
        return {
          status: "waiting",
          executionId: state.executionId,
          waitKey: result.waitKey || state.waitKey || step.key || null,
          currentStepIndex: state.currentStepIndex
        };
      }
      console.log("[RESUME] finished", step.action);
      logPageState("[STEP END]", step.action, state);
    } catch (err) {
      if (err?.code === "EXECUTION_WAIT") {
        logPageState("[STEP END]", step.action, state);
        return {
          status: "waiting",
          executionId: state.executionId,
          waitKey: err.waitKey || state.waitKey || step.key || null,
          currentStepIndex: state.currentStepIndex
        };
      }
      throw err;
    }
  }

  return {
    status: "completed",
    currentStepIndex: steps.length
  };
}
