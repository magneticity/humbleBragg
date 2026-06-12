import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

test("3D unit-cell viewer mounts and renders nonblank WebGL pixels", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#orientation-viewer canvas").waitFor({ state: "visible" });
      await page.locator("#inspect-viewer canvas").waitFor({ state: "visible" });
      await assertCursor(page.locator("#orientation-viewer"), "default");
      await assertCursor(page.locator("#inspect-viewer"), "grab");
      await page.waitForFunction(() => {
        const canvases = document.querySelectorAll(".cell-viewer canvas");
        return canvases.length === 2 && [...canvases].every((canvas) => canvas.width > 0 && canvas.height > 0);
      });
      const rendered = await page.evaluate(() => {
        const canvases = [...document.querySelectorAll(".cell-viewer canvas")];
        const results = canvases.map((canvas) => {
          const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
          if (!gl) return { ok: false, reason: "No WebGL context" };

          const width = gl.drawingBufferWidth;
          const height = gl.drawingBufferHeight;
          const pixels = new Uint8Array(width * height * 4);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

          let colored = 0;
          for (let i = 0; i < pixels.length; i += 16) {
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const differsFromBackground = Math.abs(r - 246) + Math.abs(g - 244) + Math.abs(b - 239) > 35;
            if (differsFromBackground) colored += 1;
          }

          return { ok: colored > 200, colored, width, height };
        });

        return { ok: results.every((result) => result.ok), results };
      });

      assert.equal(rendered.ok, true, JSON.stringify(rendered));
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("orientation sliders and numeric inputs stay synchronized", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });

      const rollSlider = page.locator('[data-orientation-axis="roll"]');
      const rollNumber = page.locator('[data-orientation-value="roll"]');
      await rollSlider.fill("72");
      await assertInputValue(rollNumber, "72");

      await rollNumber.fill("-45");
      await assertInputValue(rollSlider, "-45");
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("space-group expansion updates the visible atom count", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('textarea[name="atoms"]').fill("Si 0 0 0");
      await page.locator('select[name="structureMode"]').selectOption("asymmetric-unit");
      await page.locator('select[name="spaceGroup"]').selectOption("Fd-3m");
      await page.waitForFunction(() => document.querySelector("#atoms-legend")?.textContent === "Atoms: Asymmetric Unit");
      await page.waitForFunction(() => document.querySelector("#expanded-atoms")?.textContent.startsWith("1 input -> 8 atoms"));
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("theta-2theta geometry sketch uses pitch for sample tilt", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal-theta-2theta");
      await page.locator('[data-orientation-value="yaw"]').fill("0");
      await page.locator('[data-orientation-value="pitch"]').fill("37");
      await page.waitForFunction(() => document.body.dataset.geometrySampleAngle === "37");
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

async function waitForServer() {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE_URL);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
  }
  throw new Error("Timed out waiting for test server");
}

async function assertInputValue(locator, expected) {
  assert.equal(await locator.inputValue(), expected);
}

async function assertCursor(locator, expected) {
  const cursor = await locator.evaluate((element) => getComputedStyle(element).cursor);
  assert.equal(cursor, expected);
}
