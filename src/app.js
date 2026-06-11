import { latticeVectors, parseAtoms, simulatePowderPattern } from "./xrd.js";

const form = document.querySelector("#setup-form");
const simulateButton = document.querySelector("#simulate-button");
const patternCanvas = document.querySelector("#pattern-canvas");
const cellCanvas = document.querySelector("#cell-canvas");
const geometryCanvas = document.querySelector("#geometry-canvas");
const textureCanvas = document.querySelector("#texture-canvas");
const peaksBody = document.querySelector("#peaks-body");
const peakCount = document.querySelector("#peak-count");
const orientationReadout = document.querySelector("#orientation-readout");

simulateButton.addEventListener("click", update);
form.addEventListener("input", update);
update();

function readState() {
  const data = new FormData(form);
  return {
    cell: {
      a: number(data, "a"),
      b: number(data, "b"),
      c: number(data, "c"),
      alpha: number(data, "alpha"),
      beta: number(data, "beta"),
      gamma: number(data, "gamma")
    },
    atoms: parseAtoms(data.get("atoms")),
    wavelength: number(data, "wavelength"),
    twoThetaMin: number(data, "twoThetaMin"),
    twoThetaMax: number(data, "twoThetaMax"),
    fwhm: number(data, "fwhm"),
    maxIndex: number(data, "maxIndex"),
    orientation: {
      roll: number(data, "roll"),
      pitch: number(data, "pitch"),
      yaw: number(data, "yaw"),
      texture: number(data, "texture")
    }
  };
}

function update() {
  try {
    const state = readState();
    const result = simulatePowderPattern(state);
    drawPattern(patternCanvas, result.profile, result.peaks, state);
    drawCell(cellCanvas, state);
    drawGeometry(geometryCanvas, state, result.peaks);
    drawTexture(textureCanvas, state);
    renderPeaks(result.peaks);
    peakCount.textContent = `${result.peaks.length} peaks`;
    orientationReadout.textContent = `${state.orientation.roll} / ${state.orientation.pitch} / ${state.orientation.yaw}`;
  } catch (error) {
    peakCount.textContent = error.message;
  }
}

function drawPattern(canvas, profile, peaks, state) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const pad = { left: 70, right: 24, top: 26, bottom: 58 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 5; i += 1) {
    const y = pad.top + (plotHeight * i) / 5;
    line(ctx, pad.left, y, width - pad.right, y);
  }

  for (let i = 0; i <= 8; i += 1) {
    const x = pad.left + (plotWidth * i) / 8;
    line(ctx, x, pad.top, x, height - pad.bottom);
  }

  ctx.strokeStyle = "#202938";
  ctx.lineWidth = 2;
  ctx.beginPath();
  profile.forEach((point, index) => {
    const x = pad.left + ((point.x - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = pad.top + (1 - point.y / 100) * plotHeight;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = "#d45a3a";
  ctx.lineWidth = 1;
  peaks.slice(0, 80).forEach((peak) => {
    const x = pad.left + ((peak.twoTheta - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = pad.top + (1 - peak.relativeIntensity / 100) * plotHeight;
    line(ctx, x, height - pad.bottom, x, y);
  });

  ctx.fillStyle = "#4c5668";
  ctx.font = "20px system-ui";
  ctx.fillText("2theta", pad.left + plotWidth / 2 - 28, height - 16);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 54);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("relative intensity", 0, 0);
  ctx.restore();
}

function drawCell(canvas, state) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const orientation = state.orientation;
  const vectors = latticeVectors(state.cell);
  const corners = [
    [0, 0, 0],
    vectors[0],
    vectors[1],
    vectors[2],
    add3(vectors[0], vectors[1]),
    add3(vectors[0], vectors[2]),
    add3(vectors[1], vectors[2]),
    add3(add3(vectors[0], vectors[1]), vectors[2])
  ];
  const rotated = corners.map((corner) => rotate(corner, orientation));
  const scale = 52 / Math.max(state.cell.a, state.cell.b, state.cell.c);
  const projected = rotated.map((point) => project(point, width, height, scale));
  const edges = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]];

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f6f4ef";
  ctx.fillRect(0, 0, width, height);

  const atomPoints = state.atoms.map((atom) => {
    const cartesian = add3(add3(scale3(vectors[0], atom.x), scale3(vectors[1], atom.y)), scale3(vectors[2], atom.z));
    return {
      ...project(rotate(cartesian, orientation), width, height, scale),
      element: atom.element
    };
  });

  ctx.strokeStyle = "#263140";
  ctx.lineWidth = 3;
  edges.forEach(([from, to]) => line(ctx, projected[from].x, projected[from].y, projected[to].x, projected[to].y));

  atomPoints
    .sort((a, b) => a.y - b.y)
    .forEach((atom) => {
      ctx.beginPath();
      ctx.fillStyle = atomColor(atom.element);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.arc(atom.x, atom.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

  drawAxis(ctx, width, height, rotate([2.4, 0, 0], orientation), "#c84a31", "a");
  drawAxis(ctx, width, height, rotate([0, 2.4, 0], orientation), "#2e766f", "b");
  drawAxis(ctx, width, height, rotate([0, 0, 2.4], orientation), "#2f5fa8", "c");

  ctx.fillStyle = "#263140";
  ctx.font = "16px system-ui";
  ctx.fillText("crystal axes", 34, 44);
}

function drawGeometry(canvas, state, peaks) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const sample = { x: width * 0.48, y: height * 0.58 };
  const representativePeak = peaks.find((peak) => peak.relativeIntensity > 20) ?? peaks[0];
  const twoTheta = representativePeak?.twoTheta ?? 40;
  const detectorAngle = -twoTheta * Math.PI / 180;
  const detector = {
    x: sample.x + Math.cos(detectorAngle) * 245,
    y: sample.y + Math.sin(detectorAngle) * 245
  };

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "#c4ccd9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sample.x, sample.y, 245, -Math.PI, 0.15, false);
  ctx.stroke();

  arrow(ctx, 70, sample.y, sample.x - 28, sample.y, "#d45a3a");
  arrow(ctx, sample.x + 32, sample.y, detector.x, detector.y, "#2f5fa8");

  ctx.save();
  ctx.translate(sample.x, sample.y);
  ctx.rotate(state.orientation.yaw * Math.PI / 180);
  ctx.fillStyle = "#263140";
  ctx.fillRect(-62, -8, 124, 16);
  ctx.restore();

  ctx.beginPath();
  ctx.fillStyle = "#2f5fa8";
  ctx.arc(detector.x, detector.y, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#263140";
  ctx.font = "18px system-ui";
  ctx.fillText("incident beam", 70, sample.y - 26);
  ctx.fillText("sample", sample.x - 34, sample.y + 45);
  ctx.fillText(`detector near ${twoTheta.toFixed(1)} deg`, detector.x - 86, detector.y - 28);
}

function drawTexture(canvas, state) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const center = { x: width * 0.5, y: height * 0.52 };
  const radius = Math.min(width, height) * 0.33;
  const sharpness = state.orientation.texture;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f6f4ef";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "#c4ccd9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(center.x, center.y, radius * 0.55, 0, Math.PI * 2);
  ctx.stroke();
  line(ctx, center.x - radius, center.y, center.x + radius, center.y);
  line(ctx, center.x, center.y - radius, center.x, center.y + radius);

  const spots = 54;
  for (let i = 0; i < spots; i += 1) {
    const angle = (i / spots) * Math.PI * 2;
    const spread = 1 - sharpness;
    const r = radius * (0.18 + spread * 0.68 * ((i * 37) % spots) / spots);
    const x = center.x + Math.cos(angle) * r;
    const y = center.y + Math.sin(angle) * r * 0.92;
    ctx.beginPath();
    ctx.fillStyle = `rgba(212, 90, 58, ${0.18 + sharpness * 0.62})`;
    ctx.arc(x, y, 4 + sharpness * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.fillStyle = `rgba(46, 118, 111, ${0.18 + sharpness * 0.45})`;
  ctx.arc(center.x, center.y, 14 + sharpness * 30, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#263140";
  ctx.font = "18px system-ui";
  ctx.fillText(`texture strength ${(sharpness * 100).toFixed(0)}%`, 28, 42);
}

function renderPeaks(peaks) {
  peaksBody.innerHTML = peaks
    .slice(0, 18)
    .map((peak) => `
      <tr>
        <td>${peak.h} ${peak.k} ${peak.l}</td>
        <td>${peak.d.toFixed(4)}</td>
        <td>${peak.twoTheta.toFixed(3)}</td>
        <td>${peak.relativeIntensity.toFixed(1)}</td>
      </tr>
    `)
    .join("");
}

function number(data, key) {
  return Number(data.get(key));
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function arrow(ctx, x1, y1, x2, y2, color) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4;
  line(ctx, x1, y1, x2, y2);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 16 * Math.cos(angle - 0.45), y2 - 16 * Math.sin(angle - 0.45));
  ctx.lineTo(x2 - 16 * Math.cos(angle + 0.45), y2 - 16 * Math.sin(angle + 0.45));
  ctx.closePath();
  ctx.fill();
}

function drawAxis(ctx, width, height, vector, color, label) {
  const origin = { x: width * 0.5, y: height * 0.55 };
  const end = { x: origin.x + vector[0] * 42, y: origin.y - vector[1] * 42 - vector[2] * 18 };
  arrow(ctx, origin.x, origin.y, end.x, end.y, color);
  ctx.fillStyle = color;
  ctx.font = "bold 22px system-ui";
  ctx.fillText(label, end.x + 10, end.y);
}

function rotate(point, orientation) {
  const roll = orientation.roll * Math.PI / 180;
  const pitch = orientation.pitch * Math.PI / 180;
  const yaw = orientation.yaw * Math.PI / 180;
  let [x, y, z] = point;

  [y, z] = [y * Math.cos(roll) - z * Math.sin(roll), y * Math.sin(roll) + z * Math.cos(roll)];
  [x, z] = [x * Math.cos(pitch) + z * Math.sin(pitch), -x * Math.sin(pitch) + z * Math.cos(pitch)];
  [x, y] = [x * Math.cos(yaw) - y * Math.sin(yaw), x * Math.sin(yaw) + y * Math.cos(yaw)];
  return [x, y, z];
}

function project(point, width, height, scale) {
  return {
    x: width * 0.5 + point[0] * scale + point[2] * scale * 0.35,
    y: height * 0.55 - point[1] * scale - point[2] * scale * 0.42
  };
}

function add3(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale3(vector, scalar) {
  return [vector[0] * scalar, vector[1] * scalar, vector[2] * scalar];
}

function atomColor(element) {
  const colors = {
    Si: "#7b8798",
    O: "#d45a3a",
    C: "#263140",
    H: "#c4ccd9",
    Fe: "#9f4b2f",
    Cu: "#b46f2a",
    Al: "#8a98a8",
    Ti: "#5f7897"
  };
  return colors[element] ?? "#2e766f";
}
