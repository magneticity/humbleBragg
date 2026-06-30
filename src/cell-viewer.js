import * as THREE from "../node_modules/three/build/three.module.js";
import { OrbitControls } from "../node_modules/three/examples/jsm/controls/OrbitControls.js";
import { latticeVectors } from "./xrd.js?v=20260619-3";

const EDGE_INDEXES = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]];

export class CellViewer {
  constructor(container, options = {}) {
    this.container = container;
    this.applyOrientation = options.applyOrientation ?? true;
    this.enableControls = options.enableControls ?? true;
    this.view = options.view ?? "oblique";
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#f6f4ef");
    this.content = new THREE.Group();
    this.scene.add(this.content);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1000);
    this.camera.position.copy(this.initialCameraPosition(10));
    this.camera.up.set(0, 1, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.append(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enabled = this.enableControls;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight("#ffffff", "#d9dde5", 2.6));
    const keyLight = new THREE.DirectionalLight("#ffffff", 2.2);
    keyLight.position.set(6, 8, 7);
    this.scene.add(keyLight);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  configure(options = {}) {
    const nextView = options.view ?? this.view;
    const wasLocked = !this.enableControls;
    this.applyOrientation = options.applyOrientation ?? this.applyOrientation;
    this.enableControls = options.enableControls ?? this.enableControls;
    this.view = nextView;
    this.controls.enabled = this.enableControls;
    this.container.classList.toggle("locked-viewer", !this.enableControls);
    if (this.enableControls && wasLocked) {
      this.camera.position.copy(this.initialCameraPosition(10));
      this.camera.lookAt(0, 0, 0);
    }
  }

  update(state) {
    this.resize();
    this.content.clear();

    const vectors = latticeVectors(state.cell).map((vector) => labToThree(this.orientLabVector(vector, state.orientation)));
    const corners = cellCorners(vectors);
    const center = corners.reduce((sum, corner) => sum.add(corner), new THREE.Vector3()).multiplyScalar(1 / corners.length);
    const radius = Math.max(...corners.map((corner) => corner.distanceTo(center)), 1);

    const normalizedCorners = corners.map((corner) => corner.clone().sub(center));
    this.addCellEdges(normalizedCorners, radius);
    this.addAtoms(state.atoms, state.cell, state.orientation, center, radius);
    this.addAxes(vectors, center, radius);

    this.camera.near = radius / 100;
    this.camera.far = radius * 100;
    if (!this.enableControls) {
      this.camera.position.copy(this.initialCameraPosition(radius * 3.6));
      this.camera.lookAt(0, 0, 0);
    }
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  addCellEdges(corners, radius) {
    const positions = [];
    for (const [from, to] of EDGE_INDEXES) {
      positions.push(...corners[from].toArray(), ...corners[to].toArray());
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({ color: "#263140", linewidth: 2 });
    this.content.add(new THREE.LineSegments(geometry, material));

    const cornerGeometry = new THREE.SphereGeometry(radius * 0.025, 16, 12);
    const cornerMaterial = new THREE.MeshStandardMaterial({ color: "#263140", roughness: 0.45 });
    for (const corner of corners) {
      const marker = new THREE.Mesh(cornerGeometry, cornerMaterial);
      marker.position.copy(corner);
      this.content.add(marker);
    }
  }

  addAtoms(atoms, cell, orientation, center, radius) {
    const labVectors = latticeVectors(cell);
    for (const atom of atoms) {
      const labPosition = addLab(addLab(scaleLab(labVectors[0], atom.x), scaleLab(labVectors[1], atom.y)), scaleLab(labVectors[2], atom.z));
      const position = labToThree(this.orientLabVector(labPosition, orientation))
        .sub(center);
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius * atomRadius(atom.element), 32, 20),
        new THREE.MeshStandardMaterial({
          color: atomColor(atom.element),
          roughness: 0.38,
          metalness: 0.05
        })
      );
      sphere.position.copy(position);
      this.content.add(sphere);
    }
  }

  addAxes(vectors, center, radius) {
    const origin = center.clone().multiplyScalar(-1);
    const axisLength = radius * 0.42;
    const axes = [
      { vector: vectors[0], color: "#c84a31", label: "a" },
      { vector: vectors[1], color: "#2e766f", label: "b" },
      { vector: vectors[2], color: "#2f5fa8", label: "c" }
    ];

    for (const axis of axes) {
      const direction = axis.vector.clone().normalize();
      const arrow = new THREE.ArrowHelper(direction, origin, axisLength, axis.color, axisLength * 0.22, axisLength * 0.09);
      this.content.add(arrow);
      const label = makeAxisLabel(axis.label, axis.color);
      label.position.copy(origin.clone().add(direction.multiplyScalar(axisLength * 1.15)));
      label.scale.setScalar(radius * 0.13);
      this.content.add(label);
    }
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  animate() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this.animate());
  }

  initialCameraPosition(distance) {
    if (this.view === "lab-front") {
      return new THREE.Vector3(0, 0, distance);
    }
    return new THREE.Vector3(distance * 0.8, distance * 0.7, distance * 0.9);
  }

  orientLabVector(vector, orientation = {}) {
    if (!this.applyOrientation) return vector;
    return rotateLabVector(vector, orientation);
  }
}

function cellCorners(vectors) {
  return [
    new THREE.Vector3(0, 0, 0),
    vectors[0].clone(),
    vectors[1].clone(),
    vectors[2].clone(),
    vectors[0].clone().add(vectors[1]),
    vectors[0].clone().add(vectors[2]),
    vectors[1].clone().add(vectors[2]),
    vectors[0].clone().add(vectors[1]).add(vectors[2])
  ];
}

function labToThree(vector) {
  return new THREE.Vector3(vector[0], vector[2], vector[1]);
}

function rotateLabVector(point, orientation = {}) {
  const roll = degreesToRadians(orientation.roll ?? 0);
  const pitch = degreesToRadians(orientation.pitch ?? 0);
  const yaw = degreesToRadians(orientation.yaw ?? 0);
  let [x, y, z] = point;

  [y, z] = [y * Math.cos(roll) - z * Math.sin(roll), y * Math.sin(roll) + z * Math.cos(roll)];
  [x, z] = [x * Math.cos(pitch) + z * Math.sin(pitch), -x * Math.sin(pitch) + z * Math.cos(pitch)];
  [x, y] = [x * Math.cos(yaw) - y * Math.sin(yaw), x * Math.sin(yaw) + y * Math.cos(yaw)];
  return [x, y, z];
}

function addLab(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scaleLab(vector, scalar) {
  return [vector[0] * scalar, vector[1] * scalar, vector[2] * scalar];
}

function makeAxisLabel(text, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.font = "700 78px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 64, 62);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
  return new THREE.Sprite(material);
}

function atomRadius(element) {
  const radii = {
    H: 0.035,
    Li: 0.068,
    Be: 0.058,
    B: 0.056,
    C: 0.055,
    N: 0.058,
    O: 0.06,
    F: 0.058,
    Na: 0.084,
    Mg: 0.078,
    Si: 0.07,
    P: 0.07,
    S: 0.072,
    Cl: 0.072,
    K: 0.092,
    Ca: 0.088,
    Al: 0.072,
    Ti: 0.075,
    Cr: 0.074,
    Mn: 0.074,
    Fe: 0.074,
    Co: 0.074,
    Ni: 0.074,
    Cu: 0.074
  };
  return radii[element] ?? 0.066;
}

export function atomColor(element) {
  const colors = {
    H: "#ffffff",
    He: "#d9ffff",
    Li: "#cc80ff",
    Be: "#c2ff00",
    B: "#ffb5b5",
    C: "#909090",
    N: "#3050f8",
    O: "#ff0d0d",
    F: "#90e050",
    Ne: "#b3e3f5",
    Na: "#ab5cf2",
    Mg: "#8aff00",
    Al: "#bfa6a6",
    Si: "#f0c8a0",
    P: "#ff8000",
    S: "#ffff30",
    Cl: "#1ff01f",
    Ar: "#80d1e3",
    K: "#8f40d4",
    Ca: "#3dff00",
    Sc: "#e6e6e6",
    Ti: "#bfc2c7",
    V: "#a6a6ab",
    Cr: "#8a99c7",
    Mn: "#9c7ac7",
    Fe: "#e06633",
    Co: "#f090a0",
    Ni: "#50d050",
    Cu: "#c88033",
    Zn: "#7d80b0",
    Ga: "#c28f8f",
    Ge: "#668f8f",
    As: "#bd80e3",
    Se: "#ffa100",
    Br: "#a62929",
    Kr: "#5cb8d1",
    Rb: "#702eb0",
    Sr: "#00ff00",
    Y: "#94ffff",
    Zr: "#94e0e0",
    Nb: "#73c2c9",
    Mo: "#54b5b5",
    Tc: "#3b9e9e",
    Ru: "#248f8f",
    Rh: "#0a7d8c",
    Pd: "#006985",
    Ag: "#c0c0c0",
    Cd: "#ffd98f",
    In: "#a67573",
    Sn: "#668080",
    Sb: "#9e63b5",
    Te: "#d47a00",
    I: "#940094",
    Xe: "#429eb0",
    Cs: "#57178f",
    Ba: "#00c900",
    La: "#70d4ff",
    Ce: "#ffffc7",
    Pr: "#d9ffc7",
    Nd: "#c7ffc7",
    Pm: "#a3ffc7",
    Sm: "#8fffc7",
    Eu: "#61ffc7",
    Gd: "#45ffc7",
    Tb: "#30ffc7",
    Dy: "#1fffc7",
    Ho: "#00ff9c",
    Er: "#00e675",
    Tm: "#00d452",
    Yb: "#00bf38",
    Lu: "#00ab24",
    Hf: "#4dc2ff",
    Ta: "#4da6ff",
    W: "#2194d6",
    Re: "#267dab",
    Os: "#266696",
    Ir: "#175487",
    Pt: "#d0d0e0",
    Au: "#ffd123",
    Hg: "#b8b8d0",
    Tl: "#a6544d",
    Pb: "#575961",
    Bi: "#9e4fb5",
    Po: "#ab5c00",
    At: "#754f45",
    Rn: "#428296",
    Fr: "#420066",
    Ra: "#007d00",
    Ac: "#70abfa",
    Th: "#00baff",
    Pa: "#00a1ff",
    U: "#008fff"
  };
  return colors[element] ?? "#2e766f";
}

function degreesToRadians(value) {
  return value * Math.PI / 180;
}
