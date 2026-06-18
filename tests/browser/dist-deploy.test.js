import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const PORT = 4176;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");

test("built dist app loads interactive viewers and plot without runtime errors", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    cwd: path.join(root, "dist"),
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1400, height: 960 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#pattern-canvas").waitFor({ state: "visible" });
      await page.waitForTimeout(2000);
      const state = await page.evaluate(() => ({
        cellCanvasCount: document.querySelectorAll("#cell-viewer canvas").length,
        geometryCanvasCount: document.querySelectorAll("#geometry-viewer canvas").length,
        patternCanvasCount: document.querySelectorAll("#pattern-canvas").length,
        peakCount: document.querySelector("#peak-count")?.textContent ?? "",
        bodyMode: document.body.dataset.mode ?? ""
      }));
      assert.equal(
        state.cellCanvasCount > 0 && state.geometryCanvasCount > 0,
        true,
        `dist app did not mount viewers: ${JSON.stringify({ state, errors })}`
      );
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE_URL);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }
  throw new Error("Timed out waiting for dist test server");
}

function collectPageErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("requestfailed", (request) => {
    errors.push(`${request.url()} failed: ${request.failure()?.errorText}`);
  });
  return errors;
}
