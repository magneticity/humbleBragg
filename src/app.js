import { CellViewer, atomColor } from "./cell-viewer.js?v=20260619-1";
import { GeometryViewer } from "./geometry-viewer.js?v=20260622-2";
import {
  SUPPORTED_SPACE_GROUPS,
  crystalliteOrientationSamples,
  energyKeVFromWavelength,
  momentumTransferForScan,
  parseAtoms,
  parseCif,
  prepareStructure,
  simulateReciprocalMap,
  simulateTexturedReciprocalIntensityMap,
  simulateXrd
} from "./xrd.js?v=20260619-4";

const form = document.querySelector("#setup-form");
const cifInput = document.querySelector("#cif-input");
const cifFileName = document.querySelector("#cif-file-name");
const cifStatus = document.querySelector("#cif-status");
const cifSymmetrySummary = document.querySelector("#cif-symmetry-summary");
const codQueryInput = document.querySelector("#cod-query");
const codSearchButton = document.querySelector("#cod-search-button");
const codSearchStatus = document.querySelector("#cod-search-status");
const codResults = document.querySelector("#cod-results");
const patternCanvas = document.querySelector("#pattern-canvas");
const plotStage = document.querySelector(".plot-stage");
const logScaleToggle = document.querySelector("#log-scale-toggle");
const yLogScaleInput = document.querySelector("#y-log-scale");
const simulateOverlay = document.querySelector("#simulate-overlay");
const simulateMessage = document.querySelector("#simulate-message");
const simulateButton = document.querySelector("#simulate-button");
const cellViewer = new CellViewer(document.querySelector("#cell-viewer"), { applyOrientation: false });
const geometryViewer = new GeometryViewer(document.querySelector("#geometry-viewer"));
const peaksBody = document.querySelector("#peaks-body");
const peakCount = document.querySelector("#peak-count");
const orientationReadout = document.querySelector("#orientation-readout");
const scanMinLabel = document.querySelector("#scan-min-label");
const scanMaxLabel = document.querySelector("#scan-max-label");
const peakAxisHeader = document.querySelector("#peak-axis-header");
const secondaryAngleHeader = document.querySelector("#secondary-angle-header");
const geometryModeLabel = document.querySelector("#geometry-mode-label");
const geometryAnimationControls = document.querySelector("#geometry-animation-controls");
const geometryPlayToggle = document.querySelector("#geometry-play-toggle");
const geometryResetButton = document.querySelector("#geometry-reset");
const geometryScanReadout = document.querySelector("#geometry-scan-readout");
const beamEnergy = document.querySelector("#beam-energy");
const expandedAtoms = document.querySelector("#expanded-atoms");
const atomsLegend = document.querySelector("#atoms-legend");
const atomsModeNote = document.querySelector("#atoms-mode-note");
const cellViewNote = document.querySelector("#cell-view-note");
const cellLegend = document.querySelector("#cell-legend");
const snapCellView = document.querySelector("#snap-cell-view");
const showCompleteCell = document.querySelector("#show-complete-cell");
const crystalOrientationFieldset = document.querySelector("#crystal-orientation-fieldset");
const rockingAcceptanceInput = form.elements.rockingAcceptance;
const omegaInput = form.elements.omega;
const thetaInput = form.elements.theta;
const detectorTwoThetaInput = form.elements.detectorTwoTheta;
const textureStrengthInput = form.elements.texture;
const textureSpreadInput = form.elements.textureSpread;
const plotViewSelect = form.elements.plotView;
const poleHInput = form.elements.poleH;
const poleKInput = form.elements.poleK;
const poleLInput = form.elements.poleL;
const polePsiMaxInput = form.elements.polePsiMax;
const twoThetaMinInput = form.elements.twoThetaMin;
const twoThetaMaxInput = form.elements.twoThetaMax;
const fwhmInput = form.elements.fwhm;
const rsmContentSelect = form.elements.rsmContent;
const spaceGroupSelect = form.elements.spaceGroup;
const calculationSummary = document.querySelector("#calculation-summary");
let importedCifSymmetryOperations = null;
let importedCifRawSpaceGroup = null;
let texturedRsmCache = null;
let lastSimulatedStateKey = null;
let lastSimulatedPayload = null;
let lastRenderedScan = null;
let scheduledRenderToken = 0;
let latestGeometryState = null;
let latestGeometryPeaks = [];
let geometryAnimationFrameId = 0;
let geometryAnimationPlaying = false;
let geometryAnimationStartedAt = 0;
let geometryAnimationScanValue = null;

populateSpaceGroupOptions();
form.addEventListener("input", handleFormInput);
cifInput.addEventListener("change", handleCifInput);
codSearchButton.addEventListener("click", handleCodSearch);
codQueryInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  handleCodSearch();
});
codResults.addEventListener("click", handleCodResultAction);
snapCellView.addEventListener("change", update);
showCompleteCell.addEventListener("change", update);
yLogScaleInput.addEventListener("change", update);
simulateButton.addEventListener("click", () => update({ forceSimulation: true }));
geometryPlayToggle.addEventListener("click", toggleGeometryAnimation);
geometryResetButton.addEventListener("click", resetGeometryAnimation);
update();

function readState() {
  const data = new FormData(form);
  const scan = form.elements.scan.value;
  const inputAtoms = parseAtoms(form.elements.atoms.value);
  const structure = prepareStructure(inputAtoms, {
    structureMode: form.elements.structureMode.value,
    spaceGroup: form.elements.spaceGroup.value,
    symmetryOperations: importedCifSymmetryOperations
  });
  return {
    cell: {
      a: inputNumber("a"),
      b: inputNumber("b"),
      c: inputNumber("c"),
      alpha: inputNumber("alpha"),
      beta: inputNumber("beta"),
      gamma: inputNumber("gamma")
    },
    atoms: structure.atoms,
    structure,
    structureMode: form.elements.structureMode.value,
    spaceGroup: form.elements.spaceGroup.value,
    mode: form.elements.mode.value,
    scan,
    plotView: scan === "pole-figure" ? "pattern" : form.elements.plotView.value,
    rsmContent: form.elements.rsmContent.value,
    wavelength: inputNumber("wavelength"),
    twoThetaMin: inputNumber("twoThetaMin"),
    twoThetaMax: inputNumber("twoThetaMax"),
    fwhm: inputNumber("fwhm"),
    maxIndex: inputNumber("maxIndex"),
    rockingAcceptance: inputNumber("rockingAcceptance"),
    omega: inputNumber("omega"),
    theta: inputNumber("theta"),
    detectorTwoTheta: inputNumber("detectorTwoTheta"),
    autoUpdateHeavy: form.elements.autoUpdateHeavy.checked,
    lorentzPolarization: form.elements.lorentzPolarization.checked,
    poleFigure: {
      h: inputNumber("poleH"),
      k: inputNumber("poleK"),
      l: inputNumber("poleL"),
      psiMax: inputNumber("polePsiMax"),
      requestedPsiMax: Number(form.elements.polePsiMax.value)
    },
    orientation: {
      roll: inputNumber("roll"),
      pitch: inputNumber("pitch"),
      yaw: inputNumber("yaw"),
      texture: inputNumber("texture") / 100,
      textureSpread: inputNumber("textureSpread")
    },
    logScale: yLogScaleInput.checked
  };
}

function update({ forceSimulation = false } = {}) {
  try {
    const state = readState();
    document.body.dataset.mode = state.mode;
    document.body.dataset.plotView = state.plotView;
    document.body.dataset.scan = state.scan;
    updateOrientationAvailability(state);
    cellViewer.configure(cellViewerOptions());
    cellViewer.update(cellViewerState(state));
    geometryModeLabel.textContent = geometryLabel(state);
    calculationSummary.textContent = calculationLabel(state);
    updateScanText(state);
    cellViewNote.textContent = snapCellView.checked
      ? (showCompleteCell.checked
          ? (state.mode === "powder" ? "Representative crystallite orientation with filled cell" : "Preferred crystallite orientation with filled cell")
          : (state.mode === "powder" ? "Representative crystallite orientation" : "Preferred crystallite orientation"))
      : (showCompleteCell.checked ? "Drag to inspect all atoms inside the unit cell" : "Drag to inspect the full basis");
    beamEnergy.textContent = `${energyKeVFromWavelength(state.wavelength).toFixed(3)} keV`;
    updateStructureText(state);
    updateCifSymmetryText(state);
    updateCellLegend(state.atoms);
    orientationReadout.textContent = `${state.orientation.roll} / ${state.orientation.pitch} / ${state.orientation.yaw}`;
    latestGeometryState = state;

    const expensive = requiresManualSimulation(state);
    const stateKey = simulationStateKey(state);
    if (expensive && !state.autoUpdateHeavy && !forceSimulation && stateKey !== lastSimulatedStateKey) {
      showPendingSimulation(state);
      latestGeometryPeaks = [];
      syncGeometryAnimationUI(state);
      renderGeometryFrame();
      return;
    }

    let payload = null;
    if (lastSimulatedPayload && stateKey === lastSimulatedStateKey) {
      payload = lastSimulatedPayload;
    } else {
      const result = simulateXrd(state);
      const reciprocalMap = state.plotView === "reciprocal-space-map"
        ? reciprocalMapForState(state, result)
        : null;
      payload = { result, reciprocalMap };
      lastSimulatedStateKey = stateKey;
      lastSimulatedPayload = payload;
    }

    hidePendingSimulation();
    renderSimulation(state, payload);
    latestGeometryPeaks = payload.result.peaks;
    syncGeometryAnimationUI(state);
    renderGeometryFrame();
    scheduleFollowupRender(state, payload);
    lastRenderedScan = state.scan;
  } catch (error) {
    console.error(error);
    hidePendingSimulation();
    peakCount.textContent = error.message;
  }
}

function syncGeometryAnimationUI(state) {
  const animatable = geometryAnimationSupported(state);
  geometryAnimationControls.hidden = !animatable;
  if (!animatable) {
    stopGeometryAnimation();
    return;
  }
  geometryPlayToggle.textContent = geometryAnimationPlaying ? "Pause" : "Play";
  geometryScanReadout.textContent = geometryReadoutText(state, geometryCurrentScanValue(state));
}

function geometryAnimationSupported(state) {
  return ["theta-2theta", "omega-2theta", "rocking-curve", "phi-2theta-chi"].includes(state.scan);
}

function geometryCurrentScanValue(state) {
  if (!geometryAnimationPlaying) {
    return geometryAnimationScanValue ?? state.twoThetaMin;
  }
  const span = Math.max(0.001, state.twoThetaMax - state.twoThetaMin);
  const periodMs = 5000;
  const elapsed = performance.now() - geometryAnimationStartedAt;
  const phase = (elapsed % periodMs) / periodMs;
  return state.twoThetaMin + span * phase;
}

function geometryReadoutText(state, value) {
  if (state.scan === "rocking-curve") return `omega ${value.toFixed(1)} deg`;
  if (state.scan === "phi-2theta-chi") return `2theta_chi ${value.toFixed(1)} deg`;
  return `2theta ${value.toFixed(1)} deg`;
}

function renderGeometryFrame() {
  if (!latestGeometryState) return;
  const options = {};
  if (geometryAnimationSupported(latestGeometryState)) {
    const scanValue = geometryCurrentScanValue(latestGeometryState);
    options.scanValue = scanValue;
    if (latestGeometryState.scan === "phi-2theta-chi") {
      options.representativePeak = nearestPeakForScanValue(latestGeometryPeaks, scanValue);
    }
  }
  geometryViewer.update(latestGeometryState, latestGeometryPeaks, options);
  if (geometryAnimationSupported(latestGeometryState)) {
    geometryScanReadout.textContent = geometryReadoutText(latestGeometryState, options.scanValue ?? geometryCurrentScanValue(latestGeometryState));
    geometryPlayToggle.textContent = geometryAnimationPlaying ? "Pause" : "Play";
  }
}

function nearestPeakForScanValue(peaks, scanValue) {
  let bestPeak = null;
  let bestError = Infinity;
  for (const peak of peaks) {
    if (!Number.isFinite(peak?.twoTheta) || !Number.isFinite(peak?.phi)) continue;
    const error = Math.abs(peak.twoTheta - scanValue);
    if (error < bestError) {
      bestPeak = peak;
      bestError = error;
    }
  }
  return bestPeak;
}

function toggleGeometryAnimation() {
  if (!latestGeometryState || !geometryAnimationSupported(latestGeometryState)) return;
  if (geometryAnimationPlaying) {
    geometryAnimationScanValue = geometryCurrentScanValue(latestGeometryState);
    stopGeometryAnimation();
    renderGeometryFrame();
    return;
  }
  const currentValue = geometryCurrentScanValue(latestGeometryState);
  geometryAnimationPlaying = true;
  geometryAnimationStartedAt = performance.now() - ((currentValue - latestGeometryState.twoThetaMin) / Math.max(0.001, latestGeometryState.twoThetaMax - latestGeometryState.twoThetaMin)) * 5000;
  stepGeometryAnimation();
}

function resetGeometryAnimation() {
  stopGeometryAnimation();
  if (latestGeometryState) geometryAnimationScanValue = latestGeometryState.twoThetaMin;
  renderGeometryFrame();
}

function stopGeometryAnimation() {
  geometryAnimationPlaying = false;
  if (geometryAnimationFrameId) {
    cancelAnimationFrame(geometryAnimationFrameId);
    geometryAnimationFrameId = 0;
  }
  if (geometryPlayToggle) geometryPlayToggle.textContent = "Play";
}

function stepGeometryAnimation() {
  if (!geometryAnimationPlaying) return;
  renderGeometryFrame();
  geometryAnimationFrameId = requestAnimationFrame(stepGeometryAnimation);
}

function updateOrientationAvailability(state) {
  const disabled = state.mode === "powder";
  const poleFigureScan = state.scan === "pole-figure";
  const showLogScale = state.plotView === "pattern" && !poleFigureScan;
  crystalOrientationFieldset.disabled = disabled;
  snapCellView.disabled = disabled;
  rockingAcceptanceInput.disabled = state.mode !== "single-crystal";
  omegaInput.disabled = !["omega-2theta", "phi-2theta-chi"].includes(state.scan);
  thetaInput.disabled = state.scan !== "phi-2theta-chi";
  detectorTwoThetaInput.disabled = state.scan !== "rocking-curve";
  textureStrengthInput.disabled = state.mode !== "textured-powder";
  textureSpreadInput.disabled = state.mode !== "textured-powder";
  plotViewSelect.disabled = poleFigureScan;
  rsmContentSelect.disabled = poleFigureScan || state.plotView !== "reciprocal-space-map";
  poleHInput.disabled = !poleFigureScan;
  poleKInput.disabled = !poleFigureScan;
  poleLInput.disabled = !poleFigureScan;
  polePsiMaxInput.disabled = !poleFigureScan;
  twoThetaMinInput.disabled = poleFigureScan;
  twoThetaMaxInput.disabled = poleFigureScan;
  fwhmInput.disabled = poleFigureScan;
  logScaleToggle.hidden = !showLogScale;
  if (poleFigureScan && plotViewSelect.value !== "pattern") {
    plotViewSelect.value = "pattern";
  }
  if (disabled && snapCellView.checked) {
    snapCellView.checked = false;
  }
}

function updateScanText(state) {
  const label = scanAxisLabel(state.scan);
  scanMinLabel.textContent = `${label} min`;
  scanMaxLabel.textContent = `${label} max`;
  peakAxisHeader.textContent = label;
  secondaryAngleHeader.textContent = secondaryAxisHeader(state.scan);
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
  if (event.target === form.elements.spaceGroup) {
    importedCifSymmetryOperations = null;
    importedCifRawSpaceGroup = null;
  }
  syncOrientationInputs(event);
  update();
}

function populateSpaceGroupOptions() {
  const groupsBySystem = SUPPORTED_SPACE_GROUPS.reduce((map, group) => {
    if (!map.has(group.crystalSystem)) map.set(group.crystalSystem, []);
    map.get(group.crystalSystem).push(group);
    return map;
  }, new Map());

  const previousValue = spaceGroupSelect.value || "P1";
  spaceGroupSelect.innerHTML = [...groupsBySystem.entries()].map(([system, groups]) => `
    <optgroup label="${system}">
      ${groups.map((group) => `<option value="${group.name}">${group.name} (${group.number})</option>`).join("")}
    </optgroup>
  `).join("");
  spaceGroupSelect.value = SUPPORTED_SPACE_GROUPS.some((group) => group.name === previousValue) ? previousValue : "P1";
}

async function handleCifInput(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    applyImportedCif(parseCif(await file.text()), file.name);
    update();
  } catch (error) {
    cifStatus.textContent = `${file.name}: ${error.message}`;
  } finally {
    event.target.value = "";
  }
}

async function handleCodSearch() {
  const query = codQueryInput.value.trim();
  if (!query) {
    codSearchStatus.textContent = "Enter a chemical formula.";
    codResults.hidden = true;
    codResults.replaceChildren();
    return;
  }

  codSearchButton.disabled = true;
  codSearchStatus.textContent = "Searching COD...";
  codResults.hidden = true;
  codResults.replaceChildren();

  try {
    const response = await fetch(`/api/cod-search?q=${encodeURIComponent(query)}&limit=10`);
    if (!response.ok) {
      throw new Error(await codApiErrorMessage(response, "COD search is unavailable on this host."));
    }
    const payload = await response.json();
    const results = Array.isArray(payload.results) ? payload.results : [];
    if (results.length === 0) {
      codSearchStatus.textContent = `No COD matches found for ${payload.normalizedFormula ?? query}.`;
      return;
    }
    codSearchStatus.textContent = `${results.length} COD match${results.length === 1 ? "" : "es"} found for ${payload.normalizedFormula ?? query}`;
    renderCodResults(results);
  } catch (error) {
    codSearchStatus.textContent = error.message;
  } finally {
    codSearchButton.disabled = false;
  }
}

async function handleCodResultAction(event) {
  const button = event.target.closest("button[data-cod-id]");
  if (!button) return;

  const { codId } = button.dataset;
  const sourceName = `COD ${codId}.cif`;
  const previousLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Loading...";
  cifStatus.textContent = `${sourceName}: fetching from COD...`;

  try {
    const response = await fetch(`/api/cod-cif?id=${encodeURIComponent(codId)}`);
    if (!response.ok) {
      throw new Error(await codApiErrorMessage(response, "COD CIF import is unavailable on this host."));
    }
    applyImportedCif(parseCif(await response.text()), sourceName);
    update();
  } catch (error) {
    cifStatus.textContent = `${sourceName}: ${error.message}`;
  } finally {
    button.disabled = false;
    button.textContent = previousLabel;
  }
}

function syncOrientationInputs(event) {
  const axis = event.target.dataset.orientationAxis ?? event.target.dataset.orientationValue;
  if (!axis) return;

  const value = clamp(Number(event.target.value), -180, 180);
  for (const input of form.querySelectorAll(`[data-orientation-axis="${axis}"], [data-orientation-value="${axis}"]`)) {
    input.value = String(value);
  }
}

function updateCifSymmetryText(state) {
  if (importedCifRawSpaceGroup && importedCifSymmetryOperations?.length > 0) {
    cifSymmetrySummary.textContent = `${importedCifRawSpaceGroup} from CIF (${importedCifSymmetryOperations.length} operators)`;
    return;
  }
  if (importedCifRawSpaceGroup) {
    cifSymmetrySummary.textContent = `${importedCifRawSpaceGroup} from CIF (using dropdown ${state.spaceGroup})`;
    return;
  }
  cifSymmetrySummary.textContent = `Manual entry (${state.spaceGroup})`;
}

function applyImportedCif(imported, sourceName) {
  cifFileName.textContent = sourceName;
  for (const [key, value] of Object.entries(imported.cell)) {
    form.elements[key].value = String(value);
  }
  form.elements.atoms.value = imported.atomsText;
  form.elements.structureMode.value = imported.structureMode;
  form.elements.spaceGroup.value = imported.spaceGroup;
  importedCifSymmetryOperations = imported.symmetryOperations;
  importedCifRawSpaceGroup = imported.rawSpaceGroup;
  cifStatus.textContent = imported.warnings.length > 0
    ? `${sourceName}: imported with warning - ${imported.warnings.join(" ")}`
    : `${sourceName}: imported ${imported.atomsText.split("\n").length} atom site(s), ${imported.rawSpaceGroup}`;
}

function renderCodResults(results) {
  const cards = results.map((result) => {
    const article = document.createElement("article");
    article.className = "cod-result";

    const header = document.createElement("div");
    header.className = "cod-result-header";

    const headingWrap = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = `COD ${result.id}`;
    const title = document.createElement("div");
    title.className = "cod-result-title";
    title.textContent = result.title || result.formula || "";
    headingWrap.append(strong, title);

    const button = document.createElement("button");
    button.className = "primary-button file-button";
    button.type = "button";
    button.dataset.codId = String(result.id ?? "");
    button.textContent = "Import";

    header.append(headingWrap, button);

    const meta1 = document.createElement("div");
    meta1.className = "cod-result-meta";
    meta1.append(
      metaSpan(result.formula),
      metaSpan(result.spaceGroup),
      metaSpan(result.volume ? `V ${result.volume}` : "")
    );

    const meta2 = document.createElement("div");
    meta2.className = "cod-result-meta";
    meta2.append(
      metaSpan(result.cellParameters?.lengths ? `a,b,c ${result.cellParameters.lengths}` : ""),
      metaSpan(result.cellParameters?.angles ? `alpha,beta,gamma ${result.cellParameters.angles}` : "")
    );

    const citation = document.createElement("div");
    citation.className = "cod-result-citation";
    citation.textContent = result.citation || result.bibliography || "";

    article.append(header, meta1, meta2, citation);
    return article;
  });
  codResults.replaceChildren(...cards);
  codResults.hidden = false;
}

function metaSpan(text) {
  const span = document.createElement("span");
  span.textContent = text ?? "";
  return span;
}

function cellViewerState(state) {
  const viewerAtoms = showCompleteCell.checked ? expandedAtomsForDisplayedCell(state.atoms) : state.atoms;
  if (snapCellView.checked) {
    return {
      ...state,
      atoms: viewerAtoms
    };
  }
  return {
    ...state,
    atoms: viewerAtoms,
    orientation: {
      ...state.orientation,
      roll: 0,
      pitch: 0,
      yaw: 0
    }
  };
}

function cellViewerOptions() {
  return snapCellView.checked
    ? { applyOrientation: true, enableControls: false, view: "lab-front" }
    : { applyOrientation: false, enableControls: true, view: "oblique" };
}

function expandedAtomsForDisplayedCell(atoms) {
  const expanded = new Map();
  for (const atom of atoms) {
    for (const tx of [-1, 0, 1]) {
      for (const ty of [-1, 0, 1]) {
        for (const tz of [-1, 0, 1]) {
          const x = atom.x + tx;
          const y = atom.y + ty;
          const z = atom.z + tz;
          if (!fractionInsideDisplayedCell(x) || !fractionInsideDisplayedCell(y) || !fractionInsideDisplayedCell(z)) continue;
          const key = [
            atom.element,
            roundDisplayedFraction(x),
            roundDisplayedFraction(y),
            roundDisplayedFraction(z)
          ].join("|");
          if (!expanded.has(key)) {
            expanded.set(key, {
              ...atom,
              x,
              y,
              z
            });
          }
        }
      }
    }
  }
  return [...expanded.values()].sort((left, right) => {
    return left.element.localeCompare(right.element) || left.x - right.x || left.y - right.y || left.z - right.z;
  });
}

function fractionInsideDisplayedCell(value) {
  return value >= -1e-8 && value <= 1 + 1e-8;
}

function roundDisplayedFraction(value) {
  if (Math.abs(value) < 1e-8) return 0;
  if (Math.abs(value - 1) < 1e-8) return 1;
  return Number(value.toFixed(8));
}

function updateCellLegend(atoms) {
  const uniqueElements = [...new Set(atoms.map((atom) => atom.element))].sort();
  cellLegend.innerHTML = uniqueElements
    .map((element) => `
      <span class="atom-legend-item">
        <span class="atom-swatch" style="background:${atomColor(element)}"></span>
        <span>${element}</span>
      </span>
    `)
    .join("");
}

async function codApiErrorMessage(response, fallback) {
  if (response.status === 404 || response.status === 405) {
    return fallback;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const payload = await response.json().catch(() => null);
    if (payload?.error) return payload.error;
  }
  const text = await response.text().catch(() => "");
  return text.trim() || fallback;
}

function renderSimulation(state, payload) {
  const { result, reciprocalMap } = payload;
  if (state.scan === "pole-figure") {
    drawPoleFigure(patternCanvas, result.poleFigure, state);
    peakCount.textContent = poleFigureSummary(result.poleFigure);
    peaksBody.innerHTML = "";
    return;
  }
  if (state.plotView === "reciprocal-space-map") {
    drawReciprocalMap(patternCanvas, reciprocalMap, state);
    const fullLabel = state.mode === "powder"
      ? "powder rings"
      : state.mode === "textured-powder" && state.scan === "phi-2theta-chi"
        ? "textured lattice loci"
      : state.mode === "textured-powder"
          ? "textured lattice arcs"
      : state.scan === "phi-2theta-chi"
        ? "lattice loci"
        : "lattice reflections";
    const count = state.rsmContent === "both"
      ? `${reciprocalMap.accessiblePoints.length} accessible / ${reciprocalMap.fullPoints.length} ${fullLabel}`
      : state.rsmContent === "accessible-only"
        ? `${reciprocalMap.accessiblePoints.length} accessible reflections`
        : `${reciprocalMap.fullPoints.length} ${fullLabel}`;
    peakCount.textContent = count;
    peaksBody.innerHTML = "";
    return;
  }

  drawPattern(patternCanvas, result.profile, result.peaks, state);
  const visiblePeaks = displayablePeaks(result.peaks);
  renderPeaks(visiblePeaks, state);
  peakCount.textContent = `${visiblePeaks.length} peaks`;
}

function scheduleFollowupRender(state, payload) {
  const needsFollowup = state.scan === "pole-figure" || lastRenderedScan === "pole-figure";
  if (!needsFollowup) return;

  const token = ++scheduledRenderToken;
  requestAnimationFrame(() => {
    if (token !== scheduledRenderToken) return;
    requestAnimationFrame(() => {
      if (token !== scheduledRenderToken) return;
      renderSimulation(state, payload);
    });
  });
}

function requiresManualSimulation(state) {
  return state.scan === "rocking-curve"
    || (state.scan === "pole-figure" && state.mode === "textured-powder")
    || (state.plotView === "reciprocal-space-map" && state.mode === "textured-powder");
}

function showPendingSimulation(state) {
  plotStage.classList.add("is-pending");
  simulateOverlay.hidden = false;
  simulateMessage.textContent = pendingSimulationMessage(state);
  peakCount.textContent = "Simulation required";
  peaksBody.innerHTML = "";
}

function hidePendingSimulation() {
  plotStage.classList.remove("is-pending");
  simulateOverlay.hidden = true;
}

function pendingSimulationMessage(state) {
  if (state.scan === "rocking-curve") {
    return "Automatic updates are off for heavy calculations. Adjust the setup, then run the rocking-curve calculation when you're ready.";
  }
  if (state.scan === "pole-figure" && state.mode === "textured-powder") {
    return "Automatic updates are off for heavy calculations. Change the texture or pole settings, then simulate the pole figure.";
  }
  if (state.plotView === "reciprocal-space-map" && state.mode === "textured-powder") {
    return "Automatic updates are off for heavy calculations. Change the texture or scan settings, then simulate the reciprocal-space map.";
  }
  return "This calculation updates on demand.";
}

function simulationStateKey(state) {
  return JSON.stringify({
    cell: state.cell,
    atoms: state.atoms,
    structureMode: state.structureMode,
    spaceGroup: state.spaceGroup,
    mode: state.mode,
    scan: state.scan,
    plotView: state.plotView,
    rsmContent: state.rsmContent,
    wavelength: state.wavelength,
    twoThetaMin: state.twoThetaMin,
    twoThetaMax: state.twoThetaMax,
    fwhm: state.fwhm,
    maxIndex: state.maxIndex,
    rockingAcceptance: state.rockingAcceptance,
    omega: state.omega,
    theta: state.theta,
    detectorTwoTheta: state.detectorTwoTheta,
    poleFigure: state.poleFigure,
    lorentzPolarization: state.lorentzPolarization,
    orientation: state.orientation,
    cifSymmetryOperations: importedCifSymmetryOperations,
    cifSpaceGroup: importedCifRawSpaceGroup
  });
}

function drawPattern(canvas, profile, peaks, state) {
  const ctx = resizeCanvasToDisplaySize(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { left: 70, right: 24, top: 26, bottom: 70 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const useLogScale = state.logScale;
  const logMin = 0.1;
  const yTicks = useLogScale ? logPatternTicks(logMin, 100) : [0, 20, 40, 60, 80, 100];
  const yTickStep = tickStepFromTicks(yTicks);
  const yToCanvas = (value) => {
    if (!useLogScale) return pad.top + (1 - value / 100) * plotHeight;
    const clamped = Math.max(logMin, value);
    const normalized = (Math.log10(clamped) - Math.log10(logMin)) / (Math.log10(100) - Math.log10(logMin));
    return pad.top + (1 - normalized) * plotHeight;
  };

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;

  for (const tick of yTicks) {
    const y = yToCanvas(tick);
    line(ctx, pad.left, y, width - pad.right, y);
  }

  const xTicks = axisTicks(state.twoThetaMin, state.twoThetaMax, 8);
  const xTickStep = tickStepFromTicks(xTicks);
  for (const tick of xTicks) {
    const x = pad.left + ((tick - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    line(ctx, x, pad.top, x, height - pad.bottom);
  }

  ctx.strokeStyle = "#202938";
  ctx.lineWidth = 2;
  ctx.beginPath();
  profile.forEach((point, index) => {
    const x = pad.left + ((point.x - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = yToCanvas(point.y);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = "#d45a3a";
  ctx.lineWidth = 1;
  peaks.slice(0, 80).forEach((peak) => {
    const x = pad.left + ((peak.twoTheta - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = yToCanvas(peak.relativeIntensity);
    line(ctx, x, height - pad.bottom, x, y);
  });

  ctx.strokeStyle = "#4c5668";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#202938";
  ctx.font = "15px system-ui";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const tick of yTicks) {
    const y = yToCanvas(tick);
    line(ctx, pad.left - 6, y, pad.left, y);
    ctx.fillText(formatPatternYAxisTick(tick, yTickStep, useLogScale), pad.left - 10, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of xTicks) {
    const x = pad.left + ((tick - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    line(ctx, x, height - pad.bottom, x, height - pad.bottom + 6);
    ctx.fillText(formatAxisTick(tick, xTickStep), x, height - pad.bottom + 10);
  }

  ctx.fillStyle = "#4c5668";
  ctx.font = "20px system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(scanAxisLabel(state.scan), pad.left + plotWidth / 2 - 42, height - 12);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 54);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(useLogScale ? "relative intensity (log)" : "relative intensity", 0, 0);
  ctx.restore();
}

function drawPoleFigure(canvas, poleFigure, state) {
  const ctx = resizeCanvasToDisplaySize(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = 30;
  const radius = Math.max(1, Math.min(width, height) / 2 - pad - 18);
  const cx = width / 2;
  const cy = height / 2;
  const psiMax = poleFigure?.psiMax ?? 85;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);

  if (!poleFigure) return;

  const toXY = (phiDegrees, psiDegrees) => {
    const angle = (phiDegrees - 90) * Math.PI / 180;
    const r = psiMax > 1e-9 ? radius * (psiDegrees / psiMax) : 0;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle)
    };
  };

  drawPoleFigureHeatmap(ctx, canvas, poleFigure, cx, cy, radius, psiMax);

  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;
  const psiTicks = axisTicks(0, psiMax, 5);
  const psiTickStep = tickStepFromTicks(psiTicks);
  for (const psiTick of psiTicks) {
    const ringRadius = radius * (psiTick / psiMax);
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let phi = 0; phi < 360; phi += 45) {
    const { x, y } = toXY(phi, psiMax);
    line(ctx, cx, cy, x, y);
  }

  ctx.strokeStyle = "#4c5668";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#202938";
  ctx.font = "14px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const phi of [0, 90, 180, 270]) {
    const labelPoint = toXY(phi, psiMax + 7);
    ctx.fillText(`${phi}`, labelPoint.x, labelPoint.y);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const psiTick of psiTicks.filter((value) => value > 0)) {
    const ringRadius = radius * (psiTick / psiMax);
    ctx.fillText(`${formatAxisTick(psiTick, psiTickStep)} deg`, cx + 8, cy - ringRadius);
  }

  ctx.font = "16px system-ui";
  ctx.fillText("phi (deg)", cx - 28, height - 12);
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText("psi (deg)", cx + 8, cy - radius - 10);

  const notices = [];
  if (poleFigure.familyMode === "family") {
    notices.push(`Cubic family: ${poleFigure.familyCount} equivalent poles`);
  }
  if (poleFigure.psiClamped) {
    notices.push(`psi clipped to ${formatAxisTick(poleFigure.psiMax, 1)} deg`);
  }
  if (notices.length > 0) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.fillRect(18, 18, Math.min(width - 36, 290), 24 + notices.length * 18);
    ctx.fillStyle = "#4c5668";
    ctx.font = "12px system-ui";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    notices.forEach((notice, index) => {
      ctx.fillText(notice, 28, 28 + index * 18);
    });
  }

  if (!poleFigure.accessible) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
    ctx.fillRect(cx - 168, cy - 24, 336, 48);
    ctx.fillStyle = "#202938";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Selected hkl is not accessible at this wavelength.", cx, cy);
  }
}

function drawReciprocalMap(canvas, reciprocalMap, state) {
  const ctx = resizeCanvasToDisplaySize(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { left: 70, right: 24, top: 26, bottom: 70 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const axes = reciprocalAxesForState(state);
  const { fullPoints, accessiblePoints, intensityMap } = reciprocalMap;
  const points = pointsForRsmContent(state.rsmContent, fullPoints, accessiblePoints);
  const overlay = qProbeOverlay(state);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);

  const extentPoints = [...points, ...overlayExtentPoints(overlay)];
  const qExtent = Math.max(
    0.25,
    ...extentPoints.map((point) => Math.max(Math.abs(point[axes.xKey] ?? 0), Math.abs(point[axes.yKey] ?? 0)))
  );
  const qMin = -qExtent;
  const qMax = qExtent;
  const qToX = (q) => pad.left + ((q - qMin) / (qMax - qMin)) * plotWidth;
  const qToY = (q) => pad.top + (1 - (q - qMin) / (qMax - qMin)) * plotHeight;

  if (intensityMap && state.rsmContent !== "accessible-only") {
    drawRsmHeatmap(ctx, intensityMap, qToX, qToY);
  }

  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;
  const ticks = axisTicks(qMin, qMax, 8);
  const tickStep = tickStepFromTicks(ticks);
  for (const tick of ticks) {
    const x = qToX(tick);
    const y = qToY(tick);
    line(ctx, x, pad.top, x, height - pad.bottom);
    line(ctx, pad.left, y, width - pad.right, y);
  }

  const xZero = qToX(0);
  const yZero = qToY(0);
  ctx.strokeStyle = "#6d7686";
  ctx.lineWidth = 1.5;
  line(ctx, xZero, pad.top, xZero, height - pad.bottom);
  line(ctx, pad.left, yZero, width - pad.right, yZero);

  drawQProbeOverlay(ctx, overlay, qToX, qToY, axes);

  if (state.rsmContent === "both") {
    drawRsmPoints(ctx, fullPoints, axes, qToX, qToY, "rgba(76, 86, 104, ALPHA)", 0.7, 3.2, 0.08, 0.35);
    drawRsmPoints(ctx, accessiblePoints, axes, qToX, qToY, "rgba(212, 90, 58, ALPHA)", 1.6, 4.6, 0.25, 0.85);
  } else if (state.rsmContent === "accessible-only") {
    drawRsmPoints(ctx, accessiblePoints, axes, qToX, qToY, "rgba(212, 90, 58, ALPHA)", 1.6, 4.6, 0.25, 0.85);
  } else {
    drawRsmPoints(ctx, fullPoints, axes, qToX, qToY, "rgba(76, 86, 104, ALPHA)", 0.8, 3.8, 0.12, 0.42);
  }

  ctx.strokeStyle = "#4c5668";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#202938";
  ctx.font = "15px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of ticks) {
    const x = qToX(tick);
    line(ctx, x, height - pad.bottom, x, height - pad.bottom + 6);
    ctx.fillText(formatAxisTick(tick, tickStep), x, height - pad.bottom + 10);
  }

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const tick of ticks) {
    const y = qToY(tick);
    line(ctx, pad.left - 6, y, pad.left, y);
    ctx.fillText(formatAxisTick(tick, tickStep), pad.left - 10, y);
  }

  ctx.fillStyle = "#4c5668";
  ctx.font = "20px system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${axes.xLabel} (1/A)`, pad.left + plotWidth / 2 - 42, height - 12);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 40);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${axes.yLabel} (1/A)`, 0, 0);
  ctx.restore();
}

function drawPoleFigureHeatmap(ctx, canvas, poleFigure, cx, cy, radius, psiMax) {
  const dpr = window.devicePixelRatio || 1;
  const pixelWidth = canvas.width;
  const pixelHeight = canvas.height;
  const cxPx = cx * dpr;
  const cyPx = cy * dpr;
  const radiusPx = radius * dpr;
  if (psiMax <= 1e-9) {
    const intensity = samplePoleFigureIntensity(poleFigure, 0, 0);
    const [red, green, blue] = turboColor(intensity);
    ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(4, radius * 0.02), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const image = ctx.createImageData(pixelWidth, pixelHeight);
  const data = image.data;

  for (let py = 0; py < pixelHeight; py += 1) {
    const dy = py + 0.5 - cyPx;
    for (let px = 0; px < pixelWidth; px += 1) {
      const dx = px + 0.5 - cxPx;
      const r = Math.hypot(dx, dy);
      if (r > radiusPx) continue;

      const phi = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
      const psi = (r / radiusPx) * psiMax;
      const intensity = samplePoleFigureIntensity(poleFigure, phi, psi);
      const [red, green, blue] = turboColor(intensity);
      const offset = (py * pixelWidth + px) * 4;
      data[offset] = red;
      data[offset + 1] = green;
      data[offset + 2] = blue;
      data[offset + 3] = 255;
    }
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.putImageData(image, 0, 0);
  ctx.restore();
}

function drawQProbeOverlay(ctx, overlay, qToX, qToY, axes) {
  if (!overlay) return;

  if (overlay.type === "annulus") {
    const rOuter = Math.abs(qToX(overlay.qMax) - qToX(0));
    const rInner = Math.abs(qToX(overlay.qMin) - qToX(0));
    const cx = qToX(0);
    const cy = qToY(0);
    ctx.fillStyle = "rgba(47, 95, 168, 0.11)";
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = "rgba(47, 95, 168, 0.5)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.stroke();
    if (rInner > 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }

  if (overlay.type === "path" && overlay.points.length > 1) {
    ctx.strokeStyle = "rgba(47, 95, 168, 0.75)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    overlay.points.forEach((point, index) => {
      const x = qToX(point[axes.xKey] ?? 0);
      const y = qToY(point[axes.yKey] ?? 0);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

function drawRsmHeatmap(ctx, intensityMap, qToX, qToY) {
  const halfStep = intensityMap.qExtent / Math.max(intensityMap.gridSize - 1, 1);
  for (const cell of intensityMap.cells) {
    const intensity = clamp((cell.relativeIntensity ?? 0) / 100, 0, 1);
    if (intensity < 0.02) continue;
    const x0 = qToX(cell.x - halfStep);
    const x1 = qToX(cell.x + halfStep);
    const y0 = qToY(cell.y - halfStep);
    const y1 = qToY(cell.y + halfStep);
    ctx.fillStyle = `rgba(76, 86, 104, ${0.03 + 0.3 * intensity})`;
    ctx.fillRect(
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.abs(x1 - x0) + 1,
      Math.abs(y1 - y0) + 1
    );
  }
}

function reciprocalMapForState(state, result) {
  const fullMap = fullReciprocalMapForState(state);
  const intensityMap = texturedIntensityMapForState(state, fullMap);
  const accessible = reciprocalPointsFromPeaks(state, result.peaks);
  return {
    fullPoints: fullMap,
    accessiblePoints: accessible,
    intensityMap
  };
}

function texturedIntensityMapForState(state, fullMap) {
  if (state.mode !== "textured-powder") return null;
  const extentPoints = fullMap;
  const qExtent = Math.max(
    0.25,
    ...extentPoints.map((point) => {
      if (state.scan === "phi-2theta-chi") {
        return point.kind === "phi-sweep-ring"
          ? Math.abs(point.qxy ?? 0)
          : Math.max(Math.abs(point.qx ?? 0), Math.abs(point.qy ?? 0));
      }
      if (point.kind === "powder-ring") return Math.abs(point.qMagnitude ?? 0);
      if (point.kind === "textured-arc") return Math.abs(point.qMagnitude ?? 0);
      return Math.max(Math.abs(point.qx ?? 0), Math.abs(point.qz ?? 0));
    })
  );

  const cacheKey = JSON.stringify({
    cell: state.cell,
    maxIndex: state.maxIndex,
    scan: state.scan,
    qExtent: Number(qExtent.toFixed(4)),
    orientation: state.orientation,
    atomCount: state.atoms.length,
    atomsText: state.atoms.map((atom) => `${atom.element}:${atom.x},${atom.y},${atom.z},${atom.bIso ?? ""},${atom.fp ?? ""},${atom.fpp ?? ""}`).join("|")
  });
  if (texturedRsmCache?.key === cacheKey) {
    return texturedRsmCache.value;
  }

  const map = simulateTexturedReciprocalIntensityMap({
    cell: state.cell,
    atoms: state.atoms,
    maxIndex: state.maxIndex,
    orientation: state.orientation,
    scan: state.scan,
    qExtent,
    gridSize: texturedRsmGridSize(state)
  });
  texturedRsmCache = {
    key: cacheKey,
    value: map
  };
  return map;
}

function texturedRsmGridSize(state) {
  if (state.scan === "phi-2theta-chi") return 104;
  if ((state.orientation.textureSpread ?? 0) >= 90) return 80;
  return 96;
}

function fullReciprocalMapForState(state) {
  if (state.mode === "powder") {
    return powderRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points);
  }
  if (state.mode === "textured-powder") {
    return texturedReciprocalMapForState(state);
  }
  const latticePoints = simulateReciprocalMap({ ...state, orientation: state.orientation }).points;
  return state.scan === "phi-2theta-chi"
    ? phiSweepRingsFromLatticePoints(latticePoints)
    : latticePoints;
}

function texturedReciprocalMapForState(state) {
  const textureStrength = clamp(state.orientation.texture ?? 0, 0, 1);
  const displayPoints = [];
  const randomWeight = 1 - textureStrength;

  if (randomWeight > 1e-9) {
    const powderBase = state.scan === "phi-2theta-chi"
      ? phiSweepRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points)
      : powderRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points);
    displayPoints.push(...powderBase.map((point) => ({
      ...point,
      intensity: (point.intensity ?? 0) * randomWeight,
      relativeIntensity: (point.relativeIntensity ?? 0) * randomWeight
    })));
  }

  if (textureStrength > 1e-9) {
    if (state.scan === "phi-2theta-chi") {
      const texturedSamples = crystalliteOrientationSamples(state.orientation, { density: "display" });
      const totalWeight = texturedSamples.reduce((sum, sample) => sum + sample.weight, 0) || 1;
      for (const sample of texturedSamples) {
        displayPoints.push(
          ...weightedDisplayPointsForOrientation(
            state,
            sample.orientation,
            textureStrength * sample.weight / totalWeight
          )
        );
      }
    } else {
      const baseLattice = simulateReciprocalMap({ ...state, orientation: state.orientation }).points;
      displayPoints.push(
        ...texturedArcsFromLatticePoints(baseLattice, state.orientation.textureSpread ?? 0, textureStrength)
      );
    }
  }

  return aggregateDisplayPoints(displayPoints);
}

function weightedDisplayPointsForOrientation(state, orientation, weight) {
  const latticePoints = simulateReciprocalMap({ ...state, orientation }).points;
  const displayPoints = state.scan === "phi-2theta-chi"
    ? phiSweepRingsFromLatticePoints(latticePoints)
    : latticePoints;
  return displayPoints.map((point) => ({
    ...point,
    intensity: (point.intensity ?? 0) * weight,
    relativeIntensity: (point.relativeIntensity ?? 0) * weight
  }));
}

function aggregateDisplayPoints(points) {
  const groups = new Map();
  for (const point of points) {
    const key = displayPointKey(point);
    const existing = groups.get(key);
    if (existing) {
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += point.multiplicity ?? 1;
      continue;
    }
    groups.set(key, {
      ...point,
      intensity: point.intensity ?? 0,
      multiplicity: point.multiplicity ?? 1
    });
  }

  const aggregated = [...groups.values()];
  const maxIntensity = Math.max(...aggregated.map((point) => point.intensity), 1);
  for (const point of aggregated) {
    point.relativeIntensity = 100 * point.intensity / maxIntensity;
  }
  aggregated.sort((a, b) => {
    const aMetric = pointSortMetric(a);
    const bMetric = pointSortMetric(b);
    return aMetric - bMetric;
  });
  return aggregated;
}

function displayPointKey(point) {
  if (point.kind === "powder-ring") return `powder|${(point.qMagnitude ?? 0).toFixed(5)}`;
  if (point.kind === "phi-sweep-ring") return `phi|${(point.qxy ?? 0).toFixed(5)}`;
  if (point.kind === "textured-arc") {
    return [
      "arc",
      (point.qMagnitude ?? 0).toFixed(5),
      (point.centerAngle ?? 0).toFixed(5),
      (point.arcHalfWidth ?? 0).toFixed(5)
    ].join("|");
  }
  return [
    "point",
    (point.qx ?? 0).toFixed(5),
    (point.qy ?? 0).toFixed(5),
    (point.qz ?? 0).toFixed(5)
  ].join("|");
}

function pointSortMetric(point) {
  if (point.kind === "powder-ring") return point.qMagnitude ?? 0;
  if (point.kind === "phi-sweep-ring") return point.qxy ?? 0;
  if (point.kind === "textured-arc") return point.qMagnitude ?? 0;
  return Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
}

function pointsForRsmContent(rsmContent, fullPoints, accessiblePoints) {
  if (rsmContent === "accessible-only") return accessiblePoints;
  if (rsmContent === "full-lattice") return fullPoints;
  return [...fullPoints, ...accessiblePoints];
}

function drawRsmPoints(ctx, points, axes, qToX, qToY, colorTemplate, minRadius, maxRadius, minAlpha, maxAlpha) {
  for (const point of points) {
    const intensity = clamp((point.relativeIntensity ?? 0) / 100, 0, 1);
    const radius = minRadius + (maxRadius - minRadius) * intensity;
    const alpha = minAlpha + (maxAlpha - minAlpha) * intensity;
    if (point.kind === "textured-arc") {
      const arcPoints = sampleTexturedArc(point, 48);
      if (arcPoints.length < 2) continue;
      ctx.strokeStyle = colorTemplate.replace("ALPHA", String(alpha));
      ctx.lineWidth = radius;
      ctx.beginPath();
      arcPoints.forEach((arcPoint, index) => {
        const x = qToX(arcPoint.qx);
        const y = qToY(arcPoint.qz);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      continue;
    }
    if (point.kind === "powder-ring" || point.kind === "phi-sweep-ring") {
      const centerX = qToX(0);
      const centerY = qToY(0);
      const ringRadius = point.kind === "powder-ring" ? (point.qMagnitude ?? 0) : (point.qxy ?? 0);
      const ringRadiusX = Math.abs(qToX(ringRadius) - centerX);
      const ringRadiusY = Math.abs(qToY(ringRadius) - centerY);
      if (ringRadiusX < 0.5 || ringRadiusY < 0.5) continue;
      ctx.strokeStyle = colorTemplate.replace("ALPHA", String(alpha));
      ctx.lineWidth = radius;
      ctx.beginPath();
      ctx.ellipse(centerX, centerY, ringRadiusX, ringRadiusY, 0, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }

    const x = qToX(point[axes.xKey] ?? 0);
    const y = qToY(point[axes.yKey] ?? 0);
    ctx.fillStyle = colorTemplate.replace("ALPHA", String(alpha));
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function powderRingsFromLatticePoints(points) {
  const rings = new Map();
  for (const point of points) {
    const qMagnitude = point.qMagnitude ?? Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
    if (!Number.isFinite(qMagnitude) || qMagnitude <= 0) continue;
    const key = qMagnitude.toFixed(5);
    const existing = rings.get(key);
    if (existing) {
      existing.relativeIntensity = Math.max(existing.relativeIntensity, point.relativeIntensity ?? 0);
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += 1;
      continue;
    }
    rings.set(key, {
      kind: "powder-ring",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: qMagnitude,
      qy: qMagnitude,
      qz: qMagnitude,
      qxy: qMagnitude,
      qMagnitude,
      intensity: point.intensity ?? 0,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...rings.values()].sort((a, b) => a.qMagnitude - b.qMagnitude);
}

function phiSweepRingsFromLatticePoints(points) {
  const rings = new Map();
  for (const point of points) {
    const qxy = point.qxy ?? Math.hypot(point.qx ?? 0, point.qy ?? 0);
    if (!Number.isFinite(qxy) || qxy <= 1e-10) continue;
    const key = qxy.toFixed(5);
    const existing = rings.get(key);
    if (existing) {
      existing.relativeIntensity = Math.max(existing.relativeIntensity, point.relativeIntensity ?? 0);
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += 1;
      continue;
    }
    rings.set(key, {
      kind: "phi-sweep-ring",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: qxy,
      qy: qxy,
      qz: point.qz ?? 0,
      qxy,
      qMagnitude: point.qMagnitude ?? Math.hypot(qxy, point.qz ?? 0),
      intensity: point.intensity ?? 0,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...rings.values()].sort((a, b) => a.qxy - b.qxy);
}

function texturedArcsFromLatticePoints(points, spreadDegrees, weight = 1) {
  const arcs = new Map();
  const arcHalfWidth = Math.max(0, Math.min(spreadDegrees, 180)) * Math.PI / 180;
  for (const point of points) {
    const qMagnitude = point.qMagnitude ?? Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
    if (!Number.isFinite(qMagnitude) || qMagnitude <= 1e-10) continue;
    const centerAngle = Math.atan2(point.qz ?? 0, point.qx ?? 0);
    const key = [
      qMagnitude.toFixed(5),
      centerAngle.toFixed(5),
      arcHalfWidth.toFixed(5)
    ].join("|");
    const existing = arcs.get(key);
    if (existing) {
      existing.intensity += (point.intensity ?? 0) * weight;
      existing.multiplicity += 1;
      continue;
    }
    arcs.set(key, {
      kind: "textured-arc",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: point.qx ?? 0,
      qy: point.qy ?? 0,
      qz: point.qz ?? 0,
      qMagnitude,
      centerAngle,
      arcHalfWidth,
      intensity: (point.intensity ?? 0) * weight,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...arcs.values()].sort((a, b) => a.qMagnitude - b.qMagnitude || a.centerAngle - b.centerAngle);
}

function sampleTexturedArc(point, sampleCount = 48) {
  if (point.kind !== "textured-arc") return [];
  if (!Number.isFinite(point.qMagnitude) || point.qMagnitude <= 0) return [];
  const halfWidth = point.arcHalfWidth ?? 0;
  if (halfWidth <= 1e-9) {
    return [{
      qx: point.qMagnitude * Math.cos(point.centerAngle),
      qz: point.qMagnitude * Math.sin(point.centerAngle)
    }];
  }
  const start = point.centerAngle - halfWidth;
  const stop = point.centerAngle + halfWidth;
  const points = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const fraction = index / Math.max(sampleCount - 1, 1);
    const angle = start + (stop - start) * fraction;
    points.push({
      qx: point.qMagnitude * Math.cos(angle),
      qz: point.qMagnitude * Math.sin(angle)
    });
  }
  return points;
}

function reciprocalPointsFromPeaks(state, peaks) {
  const points = peaks
    .map((peak) => reciprocalPointFromPeak(state, peak))
    .filter(Boolean)
    .map((point) => ({
      ...point,
      relativeIntensity: clamp(point.relativeIntensity, 0, 100)
    }));

  points.sort((a, b) => b.relativeIntensity - a.relativeIntensity);
  return points;
}

function reciprocalPointFromPeak(state, peak) {
  if (![peak.h, peak.k, peak.l].every((value) => Number.isFinite(value))) return null;
  const intensity = Number.isFinite(peak.relativeIntensity) ? peak.relativeIntensity : 0;
  const q = qLabForScan(state, peak.twoTheta);
  return { ...q, relativeIntensity: intensity };
}

function reciprocalAxesForState(state) {
  if (state.scan === "phi-2theta-chi") {
    return { xKey: "qx", yKey: "qy", xLabel: "Qx", yLabel: "Qy" };
  }
  return { xKey: "qx", yKey: "qz", xLabel: "Qx", yLabel: "Qz" };
}

function qProbeOverlay(state) {
  const samples = sampleRange(state.twoThetaMin, state.twoThetaMax, 160);
  return {
    type: "path",
    points: samples.map((twoTheta) => qLabForScan(state, twoTheta))
  };
}

function qLabForScan(state, twoTheta) {
  return momentumTransferForScan({
    scan: state.scan,
    twoTheta: state.scan === "rocking-curve" ? state.detectorTwoTheta : twoTheta,
    wavelength: state.wavelength,
    omega: state.scan === "rocking-curve" ? twoTheta : state.omega,
    theta: state.theta
  });
}

function overlayExtentPoints(overlay) {
  if (!overlay) return [];
  if (overlay.type === "path") return overlay.points;
  if (overlay.type === "annulus") {
    return [
      { qx: -overlay.qMax, qy: -overlay.qMax, qz: -overlay.qMax },
      { qx: overlay.qMax, qy: overlay.qMax, qz: overlay.qMax }
    ];
  }
  return [];
}

function sampleRange(min, max, sampleCount) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (Math.abs(max - min) < 1e-9) return [min];
  const samples = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const fraction = index / (sampleCount - 1);
    samples.push(min + (max - min) * fraction);
  }
  return samples;
}

function axisTicks(min, max, targetCount = 8) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const ascending = max > min;
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  const step = niceTickStep((high - low) / targetCount);
  const ticks = [];
  const first = Math.ceil(low / step) * step;
  for (let tick = first; tick <= high + step * 0.5; tick += step) {
    if (tick >= low - step * 0.5 && tick <= high + step * 0.5) {
      ticks.push(roundAxisTick(tick));
    }
  }
  return ascending ? ticks : ticks.reverse();
}

function niceTickStep(rawStep) {
  const exponent = Math.floor(Math.log10(rawStep));
  const fraction = rawStep / 10 ** exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return niceFraction * 10 ** exponent;
}

function roundAxisTick(value) {
  return Math.abs(value) < 1e-10 ? 0 : Number(value.toFixed(10));
}

function formatAxisTick(value, step = null) {
  const decimals = step === null ? defaultTickDecimals(value) : tickDecimals(step);
  return value
    .toFixed(decimals)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?)0+$/, "$1");
}

function tickStepFromTicks(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 2) return null;
  let minStep = Infinity;
  for (let index = 1; index < ticks.length; index += 1) {
    const step = Math.abs(ticks[index] - ticks[index - 1]);
    if (step > 1e-9) minStep = Math.min(minStep, step);
  }
  return Number.isFinite(minStep) ? minStep : null;
}

function logPatternTicks(minimum, maximum) {
  const ticks = [];
  for (let value = minimum; value <= maximum * (1 + 1e-9); value *= 10) {
    ticks.push(roundAxisTick(value));
    if (value === 0) break;
  }
  return ticks;
}

function formatPatternYAxisTick(value, step, useLogScale) {
  if (!useLogScale) return formatAxisTick(value, step);
  if (value >= 1) return formatAxisTick(value, step);
  if (Math.abs(value - 0.1) < 1e-9) return "0.1";
  return String(value);
}


function tickDecimals(step) {
  if (!Number.isFinite(step) || step <= 0) return 0;
  let decimals = 0;
  let scaled = step;
  while (decimals < 4 && Math.abs(Math.round(scaled) - scaled) > 1e-6) {
    decimals += 1;
    scaled *= 10;
  }
  return decimals;
}

function defaultTickDecimals(value) {
  if (Number.isInteger(value)) return 0;
  return Math.abs(value) >= 10 ? 1 : 2;
}

function resizeCanvasToDisplaySize(canvas) {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const displayWidth = Math.max(1, Math.round(rect.width));
  const displayHeight = Math.max(1, Math.round(rect.height));
  const pixelWidth = Math.round(displayWidth * dpr);
  const pixelHeight = Math.round(displayHeight * dpr);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function renderPeaks(peaks, state) {
  const isSingleCrystal = isSingleCrystalMode(state);
  peaksBody.innerHTML = peaks
    .slice(0, 18)
    .map((peak) => `
      <tr>
        <td>${peak.h} ${peak.k} ${peak.l}</td>
        <td>${peak.d.toFixed(4)}</td>
        <td>${peak.twoTheta.toFixed(3)}</td>
        <td>${peak.relativeIntensity.toFixed(1)}</td>
        <td class="single-crystal-only">${isSingleCrystal ? peak.angularError.toFixed(3) : ""}</td>
        <td class="single-crystal-only">${isSingleCrystal ? secondaryAngleValue(peak, state) : ""}</td>
      </tr>
    `)
    .join("");
}

function displayablePeaks(peaks) {
  return peaks.filter((peak) => (peak.relativeIntensity ?? 0) >= 0.05);
}

function poleFigureSummary(poleFigure) {
  if (!poleFigure) return "Pole figure";
  const hkl = `${poleFigure.h} ${poleFigure.k} ${poleFigure.l}`;
  if (!poleFigure.accessible) return `Pole figure ${hkl}: inaccessible at this wavelength`;
  const familyText = poleFigure.familyMode === "family" ? `, ${poleFigure.familyCount} poles` : "";
  return `Pole figure ${hkl}: d ${poleFigure.d.toFixed(4)} A, 2theta ${poleFigure.braggTwoTheta.toFixed(3)} deg${familyText}`;
}

function samplePoleFigureIntensity(poleFigure, phi, psi) {
  const phiCount = poleFigure.phiCount;
  const psiCount = poleFigure.psiCount;
  if (!phiCount || !psiCount) return 0;
  if (poleFigure.psiMax <= 1e-9) {
    const wrappedPhi = ((phi % 360) + 360) % 360;
    const phiPosition = (wrappedPhi / 360) * phiCount;
    const phi0 = Math.floor(phiPosition) % phiCount;
    const phi1 = (phi0 + 1) % phiCount;
    const phiFraction = phiPosition - Math.floor(phiPosition);
    const v0 = poleFigureCellIntensity(poleFigure, phi0, 0);
    const v1 = poleFigureCellIntensity(poleFigure, phi1, 0);
    return clamp((v0 * (1 - phiFraction) + v1 * phiFraction) / 100, 0, 1);
  }

  const clampedPsi = clamp(psi, 0, poleFigure.psiMax);
  const wrappedPhi = ((phi % 360) + 360) % 360;
  const phiPosition = (wrappedPhi / 360) * phiCount;
  const psiPosition = (clampedPsi / poleFigure.psiMax) * Math.max(psiCount - 1, 1);

  const phi0 = Math.floor(phiPosition) % phiCount;
  const phi1 = (phi0 + 1) % phiCount;
  const psi0 = Math.min(psiCount - 1, Math.floor(psiPosition));
  const psi1 = Math.min(psiCount - 1, psi0 + 1);
  const phiFraction = phiPosition - Math.floor(phiPosition);
  const psiFraction = psiPosition - psi0;

  const v00 = poleFigureCellIntensity(poleFigure, phi0, psi0);
  const v10 = poleFigureCellIntensity(poleFigure, phi1, psi0);
  const v01 = poleFigureCellIntensity(poleFigure, phi0, psi1);
  const v11 = poleFigureCellIntensity(poleFigure, phi1, psi1);

  const top = v00 * (1 - phiFraction) + v10 * phiFraction;
  const bottom = v01 * (1 - phiFraction) + v11 * phiFraction;
  return clamp((top * (1 - psiFraction) + bottom * psiFraction) / 100, 0, 1);
}

function poleFigureCellIntensity(poleFigure, phiIndex, psiIndex) {
  const index = psiIndex * poleFigure.phiCount + phiIndex;
  return poleFigure.cells[index]?.relativeIntensity ?? 0;
}

function isSingleCrystalMode(state) {
  return state.mode === "single-crystal";
}

function secondaryAngleValue(peak, state) {
  if (state.scan === "phi-2theta-chi") return peak.phi?.toFixed(1) ?? "";
  if (state.scan === "rocking-curve") return (peak.detectorTwoTheta ?? state.detectorTwoTheta).toFixed(1);
  return peak.detectorAzimuth.toFixed(1);
}

function geometryLabel(state) {
  if (state.scan === "pole-figure") return "selected hkl pole distribution in the sample frame";
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return "in-plane scan about lab z";
  if (state.mode === "single-crystal" && state.scan === "omega-2theta") return "fixed-omega beam plus oriented reciprocal lattice";
  if (state.mode === "single-crystal" && state.scan === "rocking-curve") return "rocking scan with fixed detector 2theta";
  if (state.mode === "single-crystal") return "symmetric single-crystal scan in the x-z plane";
  if (state.mode === "textured-powder") return "powder rings weighted by preferred orientation";
  if (state.scan === "omega-2theta") return "ideal powder fixed-omega 2theta scan";
  if (state.scan === "rocking-curve") return "rocking scan through powder or texture ensemble";
  if (state.scan === "phi-2theta-chi") return "ideal powder in-plane scan";
  return "ideal powder theta-2theta scan";
}

function calculationLabel(state) {
  if (state.plotView === "reciprocal-space-map") {
    const axes = reciprocalAxesForState(state);
    const fullLayerText = state.mode === "powder"
      ? "powder rings"
      : state.mode === "textured-powder" && state.scan === "phi-2theta-chi"
        ? "textured phi-swept lattice loci"
      : state.mode === "textured-powder"
          ? "textured reciprocal-lattice arcs"
      : state.scan === "phi-2theta-chi"
        ? "phi-swept lattice loci"
        : "full reciprocal lattice";
    const contentText = state.rsmContent === "accessible-only"
      ? "accessible reflections"
      : state.rsmContent === "full-lattice"
        ? fullLayerText
        : `accessible plus ${fullLayerText}`;
    return `Reciprocal-space map: lab ${axes.xLabel}-${axes.yLabel}, ${contentText}, max hkl ${state.maxIndex}`;
  }
  const scan = state.scan === "omega-2theta"
    ? "fixed-omega 2theta"
    : state.scan === "phi-2theta-chi"
      ? "phi-2theta_chi"
      : state.scan === "rocking-curve"
        ? "rocking curve"
        : state.scan === "pole-figure"
          ? "pole figure"
        : "theta-2theta";
  if (state.scan === "pole-figure") {
    return `${modeLabel(state.mode)}, ${scan}: hkl ${state.poleFigure.h} ${state.poleFigure.k} ${state.poleFigure.l}, psi max ${state.poleFigure.psiMax} deg`;
  }
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return `Single crystal, ${scan}: omega ${state.omega} deg, theta ${state.theta} deg`;
  if (state.scan === "rocking-curve") return `${modeLabel(state.mode)}, ${scan}: detector 2theta ${state.detectorTwoTheta} deg`;
  if (state.scan === "omega-2theta") return `${modeLabel(state.mode)}, ${scan}: omega ${state.omega} deg`;
  if (state.mode === "single-crystal") return `Single crystal, ${scan}: orientation plus rocking acceptance`;
  if (state.mode === "textured-powder") return `Textured powder, ${scan}: Gaussian orientation distribution`;
  return `Powder, ${scan}: random crystallite orientation`;
}

function scanAxisLabel(scan) {
  if (scan === "phi-2theta-chi") return "2theta_chi";
  if (scan === "rocking-curve") return "omega";
  if (scan === "pole-figure") return "phi";
  return "2theta";
}

function secondaryAxisHeader(scan) {
  if (scan === "phi-2theta-chi") return "Phi";
  if (scan === "rocking-curve") return "2theta";
  if (scan === "pole-figure") return "Psi";
  return "Azim.";
}

function modeLabel(mode) {
  if (mode === "textured-powder") return "Textured powder";
  if (mode === "single-crystal") return "Single crystal";
  return "Powder";
}

function number(data, key) {
  return Number(data.get(key));
}

function inputNumber(name) {
  return Number(form.elements[name].value);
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

function turboColor(intensity) {
  const t = clamp(intensity, 0, 1);
  const r = 34.61
    + t * (1172.33
      + t * (-10793.56
        + t * (33300.12
          + t * (-38394.49 + t * 14825.05))));
  const g = 23.31
    + t * (557.33
      + t * (1225.33
        + t * (-3574.96
          + t * (1073.77 + t * 707.56))));
  const b = 27.2
    + t * (3211.1
      + t * (-15327.97
        + t * (27814.0
          + t * (-22569.18 + t * 6838.66))));
  return [
    Math.round(clamp(r, 0, 255)),
    Math.round(clamp(g, 0, 255)),
    Math.round(clamp(b, 0, 255))
  ];
}
