import { CellViewer } from "./cell-viewer.js";
import { energyKeVFromWavelength, parseAtoms, prepareStructure, simulateXrd } from "./xrd.js";

const form = document.querySelector("#setup-form");
const simulateButton = document.querySelector("#simulate-button");
const patternCanvas = document.querySelector("#pattern-canvas");
const orientationViewer = new CellViewer(document.querySelector("#orientation-viewer"), {
  enableControls: false,
  view: "lab-front"
});
const inspectViewer = new CellViewer(document.querySelector("#inspect-viewer"), { applyOrientation: false });
const geometryCanvas = document.querySelector("#geometry-canvas");
const textureCanvas = document.querySelector("#texture-canvas");
const peaksBody = document.querySelector("#peaks-body");
const peakCount = document.querySelector("#peak-count");
const orientationReadout = document.querySelector("#orientation-readout");
const dataTitle = document.querySelector("#data-title");
const geometryModeLabel = document.querySelector("#geometry-mode-label");
const orientationViewLabel = document.querySelector("#orientation-view-label");
const beamEnergy = document.querySelector("#beam-energy");
const expandedAtoms = document.querySelector("#expanded-atoms");
const atomsLegend = document.querySelector("#atoms-legend");
const atomsModeNote = document.querySelector("#atoms-mode-note");

simulateButton.addEventListener("click", update);
form.addEventListener("input", handleFormInput);
update();

function readState() {
  const data = new FormData(form);
  const inputAtoms = parseAtoms(data.get("atoms"));
  const structure = prepareStructure(inputAtoms, {
    structureMode: data.get("structureMode"),
    spaceGroup: data.get("spaceGroup")
  });
  return {
    cell: {
      a: number(data, "a"),
      b: number(data, "b"),
      c: number(data, "c"),
      alpha: number(data, "alpha"),
      beta: number(data, "beta"),
      gamma: number(data, "gamma")
    },
    atoms: structure.atoms,
    structure,
    structureMode: data.get("structureMode"),
    spaceGroup: data.get("spaceGroup"),
    mode: data.get("mode"),
    wavelength: number(data, "wavelength"),
    twoThetaMin: number(data, "twoThetaMin"),
    twoThetaMax: number(data, "twoThetaMax"),
    fwhm: number(data, "fwhm"),
    maxIndex: number(data, "maxIndex"),
    rockingAcceptance: number(data, "rockingAcceptance"),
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
    const result = simulateXrd(state);
    drawPattern(patternCanvas, result.profile, result.peaks, state);
    orientationViewer.update(orientationViewerState(state));
    inspectViewer.update(state);
    drawGeometry(geometryCanvas, state, result.peaks);
    drawTexture(textureCanvas, state);
    renderPeaks(result.peaks, state);
    peakCount.textContent = `${result.peaks.length} peaks`;
    dataTitle.textContent = patternTitle(state.mode);
    geometryModeLabel.textContent = geometryLabel(state.mode);
    orientationViewLabel.textContent = isSingleCrystalMode(state.mode) ? "crystal orientation used by simulation" : "representative powder crystallite";
    beamEnergy.textContent = `${energyKeVFromWavelength(state.wavelength).toFixed(3)} keV`;
    updateStructureText(state);
    orientationReadout.textContent = `${state.orientation.roll} / ${state.orientation.pitch} / ${state.orientation.yaw}`;
  } catch (error) {
    peakCount.textContent = error.message;
  }
}

function updateStructureText(state) {
  if (state.structureMode === "asymmetric-unit") {
    atomsLegend.textContent = "Atoms: Asymmetric Unit";
    atomsModeNote.textContent = `Enter only the unique crystallographic site(s) before ${state.spaceGroup} symmetry is applied. Multiple inequivalent sites are allowed.`;
    const duplicateText = state.structure.duplicateAtomCount > 0 ? `, ${state.structure.duplicateAtomCount} duplicates merged` : "";
    expandedAtoms.textContent = `${state.structure.inputAtomCount} input -> ${state.atoms.length} atoms${duplicateText}`;
  } else {
    atomsLegend.textContent = "Atoms: Full Basis";
    atomsModeNote.textContent = "Enter every atom in the full unit-cell basis. No symmetry expansion is applied.";
    expandedAtoms.textContent = `${state.atoms.length} atoms`;
  }
}

function handleFormInput(event) {
  syncOrientationInputs(event);
  update();
}

function syncOrientationInputs(event) {
  const axis = event.target.dataset.orientationAxis ?? event.target.dataset.orientationValue;
  if (!axis) return;

  const value = clamp(Number(event.target.value), -180, 180);
  for (const input of form.querySelectorAll(`[data-orientation-axis="${axis}"], [data-orientation-value="${axis}"]`)) {
    input.value = String(value);
  }
}

function orientationViewerState(state) {
  if (isSingleCrystalMode(state.mode)) return state;
  return {
    ...state,
    orientation: {
      ...state.orientation,
      roll: 0,
      pitch: 0,
      yaw: 0
    }
  };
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

function drawGeometry(canvas, state, peaks) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const sample = { x: width * 0.48, y: height * 0.58 };
  const representativePeak = peaks.find((peak) => peak.relativeIntensity > 20) ?? peaks[0];
  const twoTheta = representativePeak?.twoTheta ?? 40;
  const isThetaTwoTheta = state.mode === "single-crystal-theta-2theta";
  const theta = twoTheta / 2;
  const detectorAngle = isThetaTwoTheta ? -theta * Math.PI / 180 : -twoTheta * Math.PI / 180;
  const detector = isThetaTwoTheta
    ? {
        x: sample.x + Math.cos(detectorAngle) * 245,
        y: sample.y + Math.sin(detectorAngle) * 245
      }
    : {
        x: sample.x + Math.cos(detectorAngle) * 245,
        y: sample.y + Math.sin(detectorAngle) * 245
      };

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);
  drawLabAxes(ctx, width - 150, height - 74, 52);

  ctx.strokeStyle = "#c4ccd9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sample.x, sample.y, 245, -Math.PI, 0.15, false);
  ctx.stroke();

  if (isThetaTwoTheta) {
    const incidentStart = {
      x: sample.x - Math.cos(theta * Math.PI / 180) * 245,
      y: sample.y - Math.sin(theta * Math.PI / 180) * 245
    };
    arrow(ctx, incidentStart.x, incidentStart.y, sample.x - 20, sample.y - 2, "#d45a3a");
    arrow(ctx, sample.x + 20, sample.y - 2, detector.x, detector.y, "#2f5fa8");
  } else {
    arrow(ctx, 70, sample.y, sample.x - 28, sample.y, "#d45a3a");
    arrow(ctx, sample.x + 32, sample.y, detector.x, detector.y, "#2f5fa8");
  }

  ctx.save();
  ctx.translate(sample.x, sample.y);
  ctx.rotate(sampleSketchAngle(state) * Math.PI / 180);
  ctx.fillStyle = "#263140";
  ctx.fillRect(-62, -8, 124, 16);
  ctx.restore();

  ctx.beginPath();
  ctx.fillStyle = "#2f5fa8";
  ctx.arc(detector.x, detector.y, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#263140";
  ctx.font = "18px system-ui";
  ctx.fillText(incidentBeamLabel(state.mode), 70, sample.y - 26);
  ctx.fillText("sample", sample.x - 34, sample.y + 45);
  ctx.fillText(`detector near ${twoTheta.toFixed(1)} deg`, detector.x - 86, detector.y - 28);
  if (isThetaTwoTheta) {
    ctx.fillText(`theta ${theta.toFixed(1)} deg`, sample.x - 24, sample.y - 64);
  }
}

function sampleSketchAngle(state) {
  const angle = sampleSketchAngleValue(state);
  document.body.dataset.geometrySampleAngle = String(angle);
  return angle;
}

function sampleSketchAngleValue(state) {
  if (state.mode === "single-crystal-theta-2theta") {
    return state.orientation.pitch;
  }
  return 0;
}

function drawLabAxes(ctx, x, y, size) {
  ctx.save();
  ctx.lineWidth = 3;
  arrow(ctx, x, y, x + size, y, "#c84a31", 10);
  arrow(ctx, x, y, x, y - size, "#2f5fa8", 10);
  ctx.beginPath();
  ctx.strokeStyle = "#2e766f";
  ctx.fillStyle = "#2e766f";
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#263140";
  ctx.font = "bold 15px system-ui";
  ctx.fillText("x", x + size + 10, y + 5);
  ctx.fillText("z", x - 5, y - size - 12);
  ctx.fillText("y", x + 15, y + 22);
  ctx.font = "13px system-ui";
  ctx.fillText("lab axes", x - 22, y + 42);
  ctx.restore();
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

function renderPeaks(peaks, state) {
  const isSingleCrystal = isSingleCrystalMode(state.mode);
  peaksBody.innerHTML = peaks
    .slice(0, 18)
    .map((peak) => `
      <tr>
        <td>${peak.h} ${peak.k} ${peak.l}</td>
        <td>${peak.d.toFixed(4)}</td>
        <td>${peak.twoTheta.toFixed(3)}</td>
        <td>${peak.relativeIntensity.toFixed(1)}</td>
        <td class="single-crystal-only">${isSingleCrystal ? peak.angularError.toFixed(3) : ""}</td>
        <td class="single-crystal-only">${isSingleCrystal ? peak.detectorAzimuth.toFixed(1) : ""}</td>
      </tr>
    `)
    .join("");
  document.body.dataset.mode = state.mode;
}

function isSingleCrystalMode(mode) {
  return mode === "single-crystal" || mode === "single-crystal-theta-2theta";
}

function patternTitle(mode) {
  if (mode === "single-crystal") return "Fixed Single-Crystal Reflections";
  if (mode === "single-crystal-theta-2theta") return "Single-Crystal Theta-2Theta";
  return "Powder Pattern";
}

function geometryLabel(mode) {
  if (mode === "single-crystal") return "fixed beam plus oriented reciprocal lattice";
  if (mode === "single-crystal-theta-2theta") return "symmetric scan in the x-z plane";
  return "ideal powder 2theta scan";
}

function incidentBeamLabel(mode) {
  if (mode === "single-crystal") return "fixed incident beam";
  if (mode === "powder") return "representative beam";
  return "incident beam";
}

function number(data, key) {
  return Number(data.get(key));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function arrow(ctx, x1, y1, x2, y2, color, headSize = 16) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4;
  line(ctx, x1, y1, x2, y2);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headSize * Math.cos(angle - 0.45), y2 - headSize * Math.sin(angle - 0.45));
  ctx.lineTo(x2 - headSize * Math.cos(angle + 0.45), y2 - headSize * Math.sin(angle + 0.45));
  ctx.closePath();
  ctx.fill();
}
