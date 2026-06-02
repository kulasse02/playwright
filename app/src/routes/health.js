export function handleHealth(req, res) {
  res.json({ status: "ok", service: "playwright-api" });
}
