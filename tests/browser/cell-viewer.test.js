import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("3D unit-cell viewer mounts and renders nonblank WebGL pixels", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#cell-viewer canvas").waitFor({ state: "visible" });
      await page.locator("#geometry-viewer canvas").waitFor({ state: "visible" });
      await assertCursor(page.locator("#cell-viewer"), "grab");
      await page.locator("#show-complete-cell").check();
      await assertDisabled(page.locator("#show-complete-cell"), false);
      await page.locator("#show-complete-cell").uncheck();
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("theta-2theta");
      await page.locator("#snap-cell-view").check();
      await assertCursor(page.locator("#cell-viewer"), "default");
      await page.locator("#snap-cell-view").uncheck();
      await assertCursor(page.locator("#cell-viewer"), "grab");
      await page.waitForFunction(() => {
        const canvases = document.querySelectorAll(".cell-viewer canvas");
        const geometryCanvas = document.querySelector("#geometry-viewer canvas");
        return canvases.length === 1
          && [...canvases].every((canvas) => canvas.width > 0 && canvas.height > 0)
          && geometryCanvas?.width > 0
          && geometryCanvas?.height > 0;
      });
      const rendered = await page.evaluate(() => {
        const canvases = [document.querySelector("#cell-viewer canvas"), document.querySelector("#geometry-viewer canvas")];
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
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("COD search shows a short message for a gateway error page", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.route("**/api/cod-search?*", (route) => route.fulfill({
        status: 502,
        contentType: "text/html",
        body: "<h1>Bad gateway</h1><script>gateway details</script>"
      }));
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#cod-query").fill("Si");
      await page.locator("#cod-search-button").click();
      await page.getByText("COD search is temporarily unavailable. Please try again later.", { exact: true }).waitFor();
      assert.equal(await page.locator("#cod-results").isHidden(), true);
      assert.equal(await page.locator("#cod-search-button").isEnabled(), true);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("diffraction plot renders visible x-axis tick labels", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#pattern-canvas").waitFor({ state: "visible" });
      const labelPixels = await page.evaluate(() => {
        const canvas = document.querySelector("#pattern-canvas");
        const ctx = canvas.getContext("2d");
        const band = ctx.getImageData(60, canvas.height - 64, canvas.width - 100, 28).data;
        let darkPixels = 0;
        for (let i = 0; i < band.length; i += 4) {
          const r = band[i];
          const g = band[i + 1];
          const b = band[i + 2];
          if (r < 100 && g < 110 && b < 130) darkPixels += 1;
        }
        return darkPixels;
      });

      assert.ok(labelPixels > 80, `Expected visible dark tick-label pixels, found ${labelPixels}`);
      assert.deepEqual(errors, []);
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
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("theta-2theta");

      const rollSlider = page.locator('[data-orientation-axis="roll"]');
      const rollNumber = page.locator('[data-orientation-value="roll"]');
      await assertInputValue(rollNumber, "0");
      await rollSlider.fill("72");
      await assertInputValue(rollNumber, "72");

      await rollNumber.fill("-45");
      await assertInputValue(rollSlider, "-45");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("CIF import fills cell, structure mode, space group, and atoms", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator("#cif-input").setInputFiles(path.resolve(__dirname, "../fixtures/simple.cif"));
      await page.waitForFunction(() => document.querySelector("#cif-status")?.textContent.includes("simple.cif: imported 3 atom site"));
      await page.waitForFunction(() => document.querySelector("#cif-file-name")?.textContent === "simple.cif");

      await assertInputValue(page.locator('input[name="a"]'), "3.905");
      await assertInputValue(page.locator('input[name="alpha"]'), "90");
      assert.equal(await page.locator('select[name="structureMode"]').inputValue(), "asymmetric-unit");
      assert.equal(await page.locator('select[name="spaceGroup"]').inputValue(), "Pm-3m");
      assert.match(await page.locator('textarea[name="atoms"]').inputValue(), /Sr 0 0 0\nTi 0.5 0.5 0.5\nO 0.5 0.5 0/);
      await page.waitForFunction(() => {
        const text = document.querySelector("#cell-legend")?.textContent ?? "";
        return text.includes("Sr") && text.includes("Ti") && text.includes("O");
      });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("powder disables orientation controls while scan remains selectable", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await assertDisabled(page.locator("#crystal-orientation-fieldset"), true);
      await assertDisabled(page.locator("#snap-cell-view"), true);
      await assertDisabled(page.locator('select[name="scan"]'), false);
      await assertDisabled(page.locator('input[name="rockingAcceptance"]'), true);
      await assertDisabled(page.locator('input[name="omega"]'), true);
      await assertDisabled(page.locator('input[name="theta"]'), true);
      await assertDisabled(page.locator('input[name="texture"]'), true);
      await assertDisabled(page.locator('input[name="textureSpread"]'), true);
      await page.waitForFunction(() => document.querySelector("#calculation-summary")?.textContent === "Powder, theta-2theta: random crystallite orientation");
      assert.equal(await page.locator("#texture-canvas").count(), 0);

      await page.locator('select[name="mode"]').selectOption("textured-powder");
      await assertDisabled(page.locator("#crystal-orientation-fieldset"), false);
      await assertDisabled(page.locator("#snap-cell-view"), false);
      await assertDisabled(page.locator('input[name="rockingAcceptance"]'), true);
      await assertDisabled(page.locator('input[name="texture"]'), false);
      await assertDisabled(page.locator('input[name="textureSpread"]'), false);
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");
      await assertInputValue(page.locator('input[name="texture"]'), "100");
      await assertInputValue(page.locator('input[name="textureSpread"]'), "12");
      await page.locator('select[name="scan"]').selectOption("omega-2theta");
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");
      await page.waitForFunction(() => document.querySelector("#calculation-summary")?.textContent === "Textured powder, fixed-omega 2theta: omega 0 deg");

      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await assertDisabled(page.locator("#crystal-orientation-fieldset"), false);
      await assertDisabled(page.locator("#snap-cell-view"), false);
      await assertDisabled(page.locator('select[name="scan"]'), false);
      await assertDisabled(page.locator('input[name="rockingAcceptance"]'), false);
      await assertDisabled(page.locator('input[name="omega"]'), false);
      await assertDisabled(page.locator('input[name="theta"]'), true);
      await assertDisabled(page.locator('input[name="detectorTwoTheta"]'), true);
      await assertDisabled(page.locator('input[name="texture"]'), true);
      await assertDisabled(page.locator('input[name="textureSpread"]'), true);
      await page.waitForFunction(() => document.querySelector("#calculation-summary")?.textContent === "Single crystal, fixed-omega 2theta: omega 0 deg");
      await page.locator('select[name="scan"]').selectOption("rocking-curve");
      await assertDisabled(page.locator('input[name="omega"]'), true);
      await assertDisabled(page.locator('input[name="theta"]'), true);
      await assertDisabled(page.locator('input[name="detectorTwoTheta"]'), false);
      await page.waitForFunction(() => document.querySelector("#peak-axis-header")?.textContent === "omega");
      await page.waitForFunction(() => document.querySelector("#secondary-angle-header")?.textContent === "2theta");
      await page.waitForFunction(() => document.querySelector("#calculation-summary")?.textContent === "Single crystal, rocking curve: detector 2theta 69.1 deg");
      await page.locator('select[name="scan"]').selectOption("phi-2theta-chi");
      await page.locator('input[name="twoThetaMin"]').fill("58");
      await page.locator('input[name="twoThetaMax"]').fill("58");
      await assertDisabled(page.locator('input[name="omega"]'), false);
      await assertDisabled(page.locator('input[name="theta"]'), false);
      await assertDisabled(page.locator('input[name="detectorTwoTheta"]'), true);
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");
      await page.waitForFunction(() => document.querySelector("#peak-axis-header")?.textContent === "2theta_chi");
      await page.waitForFunction(() => document.body.dataset.geometryDetectorAzimuth === "58");
      await page.locator('select[name="scan"]').selectOption("pole-figure");
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");
      await assertDisabled(page.locator('select[name="plotView"]'), true);
      await assertDisabled(page.locator('input[name="poleH"]'), false);
      await assertDisabled(page.locator('input[name="polePsiMax"]'), false);
      await page.waitForFunction(() => document.querySelector("#calculation-summary")?.textContent === "Single crystal, pole figure: hkl 0 0 4, psi max 85 deg");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("expensive rocking curves can be switched between automatic and on-demand updates", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("textured-powder");
      await page.locator('select[name="scan"]').selectOption("rocking-curve");
      await page.waitForFunction(() => document.querySelector("#simulate-overlay")?.hidden);
      await page.locator('input[name="autoUpdateHeavy"]').uncheck();
      await page.locator('input[name="detectorTwoTheta"]').fill("68.9");
      await page.waitForFunction(() => !document.querySelector("#simulate-overlay")?.hidden);
      await page.waitForFunction(() => document.querySelector("#peak-count")?.textContent === "Simulation required");
      await page.locator("#simulate-button").click();
      await page.waitForFunction(() => document.querySelector("#simulate-overlay")?.hidden);
      await page.waitForFunction(() => /peaks$/.test(document.querySelector("#peak-count")?.textContent ?? ""));
      await page.locator('input[name="autoUpdateHeavy"]').check();
      await page.locator('input[name="detectorTwoTheta"]').fill("69.2");
      await page.waitForFunction(() => document.querySelector("#simulate-overlay")?.hidden);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("switching from pole figure back to theta-2theta redraws a nonblank diffraction plot", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("pole-figure");
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");
      await page.locator('select[name="scan"]').selectOption("theta-2theta");
      await page.waitForFunction(() => document.querySelector("#data-title")?.textContent === "Simulated data");

      const plotPixels = await page.evaluate(() => {
        const canvas = document.querySelector("#pattern-canvas");
        const ctx = canvas.getContext("2d");
        const band = ctx.getImageData(70, 40, canvas.width - 120, canvas.height - 120).data;
        let darkPixels = 0;
        for (let i = 0; i < band.length; i += 4) {
          const r = band[i];
          const g = band[i + 1];
          const b = band[i + 2];
          if (r < 120 && g < 130 && b < 150) darkPixels += 1;
        }
        return darkPixels;
      });

      assert.ok(plotPixels > 200, `Expected nonblank plot pixels after leaving pole figure, found ${plotPixels}`);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("in-plane geometry couples phi to half of 2theta_chi", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("phi-2theta-chi");
      await page.locator('input[name="a"]').fill("4");
      await page.locator('input[name="b"]').fill("4");
      await page.locator('input[name="c"]').fill("4");
      await page.locator('input[name="wavelength"]').fill("1");
      await page.locator('textarea[name="atoms"]').fill("H 0 0 0");
      await page.locator('input[name="twoThetaMin"]').fill("28");
      await page.locator('input[name="twoThetaMax"]').fill("29");
      await page.waitForTimeout(600);
      const state = await page.evaluate(() => ({
        samplePhi: document.body.dataset.geometrySamplePhi,
        detectorAzimuth: document.body.dataset.geometryDetectorAzimuth,
        rows: [...document.querySelectorAll("#peaks-body tr")].map((row) => row.textContent),
        values: Object.fromEntries([...new FormData(document.querySelector("#setup-form")).entries()])
      }));
      await page.waitForFunction(() => document.body.dataset.geometrySamplePhi !== "");
      assert.equal(Number(state.samplePhi), 14, JSON.stringify(state));
      assert.equal(Number(state.detectorAzimuth), 28, JSON.stringify(state));
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("geometry animation pause freezes the scan state", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("theta-2theta");
      await page.locator("#geometry-play-toggle").click();
      await page.waitForTimeout(900);
      await page.locator("#geometry-play-toggle").click();
      await page.waitForFunction(() => document.querySelector("#geometry-play-toggle")?.textContent === "Play");
      const paused = await page.evaluate(() => document.body.dataset.geometryDetectorAzimuth);
      await page.waitForTimeout(900);
      const after = await page.evaluate(() => document.body.dataset.geometryDetectorAzimuth);
      assert.equal(after, paused, JSON.stringify({ paused, after }));
      assert.deepEqual(errors, []);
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
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('textarea[name="atoms"]').fill("Si 0 0 0");
      await page.locator('select[name="structureMode"]').selectOption("asymmetric-unit");
      await page.locator('select[name="spaceGroup"]').selectOption("Fd-3m");
      await page.waitForFunction(() => document.querySelector("#atoms-legend")?.textContent === "Atoms: Asymmetric Unit");
      await page.waitForFunction(() => document.querySelector("#expanded-atoms")?.textContent.startsWith("1 input -> 8 atoms"));
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
});

test("3D geometry viewer receives the full sample orientation", async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    stdio: "ignore"
  });

  try {
    await waitForServer();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = collectPageErrors(page);
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.locator('select[name="mode"]').selectOption("single-crystal");
      await page.locator('select[name="scan"]').selectOption("theta-2theta");
      await page.locator('[data-orientation-value="roll"]').fill("12");
      await page.locator('[data-orientation-value="pitch"]').fill("37");
      await page.locator('[data-orientation-value="yaw"]').fill("-24");
      await page.waitForFunction(() => document.body.dataset.geometrySampleOrientation === "12,37,-24");
      assert.deepEqual(errors, []);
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

async function assertDisabled(locator, expected) {
  assert.equal(await locator.evaluate((element) => element.disabled), expected);
}

function collectPageErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}
