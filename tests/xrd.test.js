import test from "node:test";
import assert from "node:assert/strict";
import { dSpacing, parseAtoms, simulatePowderPattern, twoThetaFromD } from "../src/xrd.js";

test("cubic d-spacing follows a / sqrt(h^2 + k^2 + l^2)", () => {
  const cell = { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 };
  assert.equal(round(dSpacing(cell, 1, 0, 0)), 4);
  assert.equal(round(dSpacing(cell, 1, 1, 0)), round(4 / Math.sqrt(2)));
  assert.equal(round(dSpacing(cell, 1, 1, 1)), round(4 / Math.sqrt(3)));
});

test("Bragg conversion returns expected 2theta for silicon 111 with Cu K alpha", () => {
  const d111 = 5.431 / Math.sqrt(3);
  const twoTheta = twoThetaFromD(d111, 1.5406);
  assert.equal(round(twoTheta, 3), 28.442);
});

test("silicon powder pattern includes the first strong 111 peak", () => {
  const atoms = parseAtoms(`Si 0 0 0
Si 0.25 0.25 0.25
Si 0.5 0.5 0
Si 0.75 0.75 0.25
Si 0.5 0 0.5
Si 0.75 0.25 0.75
Si 0 0.5 0.5
Si 0.25 0.75 0.75`);
  const result = simulatePowderPattern({
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms,
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18
  });
  const firstPeak = result.peaks[0];
  assert.deepEqual([Math.abs(firstPeak.h), Math.abs(firstPeak.k), Math.abs(firstPeak.l)].sort(), [1, 1, 1]);
  assert.equal(round(firstPeak.twoTheta, 2), 28.44);
});

function round(value, digits = 6) {
  return Number(value.toFixed(digits));
}
