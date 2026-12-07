export function createBrowserOptions(headless = true) {
  return {
    headless,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled"
    ]
  };
}

export function buildContextOptions(device, devices, viewport, userAgent, storageState) {
  const options = {};

  if (device && devices[device]) {
    Object.assign(options, devices[device]);
  } else if (viewport) {
    options.viewport = {
      width: viewport.width || 1366,
      height: viewport.height || 768
    };
  }

  if (userAgent) options.userAgent = userAgent;
  if (storageState) options.storageState = storageState;

  return options;
}

export function setupPage(page, timeout) {
  page.on("dialog", async (dialog) => {
    try {
      await dialog.accept();
    } catch (e) {
      // Dialog may have been dismissed already — safe to ignore
    }
  });
  page.on("request", request => {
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

  page.on("response", async response => {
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

  page.on("requestfailed", request => {
    console.log("[REQUEST FAILED]", request.url(), request.failure()?.errorText);
  });

  page.setDefaultTimeout(timeout);
  page.setDefaultNavigationTimeout(timeout);
}
