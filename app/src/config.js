const config = {
  port: parseInt(process.env.PORT || "3000", 10),
  sessionDir: process.env.SESSION_DIR || "/sessions",
  defaultTimeout: parseInt(process.env.DEFAULT_TIMEOUT || "30000", 10),
  defaultViewport: {
    width: parseInt(process.env.VIEWPORT_WIDTH || "1366", 10),
    height: parseInt(process.env.VIEWPORT_HEIGHT || "768", 10)
  },
  headless: process.env.HEADLESS !== "false",
  maxBodySize: process.env.MAX_BODY_SIZE || "20mb"
};

export default config;
