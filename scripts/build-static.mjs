import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

await cp(path.join(root, "src"), path.join(dist, "src"), { recursive: true });
await cp(path.join(root, "logo_braggonfly.png"), path.join(dist, "logo_braggonfly.png"));

await mkdir(path.join(dist, "vendor", "three", "build"), { recursive: true });
await mkdir(path.join(dist, "vendor", "three", "examples", "jsm", "controls"), { recursive: true });

await cp(
  path.join(root, "node_modules", "three", "build", "three.module.js"),
  path.join(dist, "vendor", "three", "build", "three.module.js")
);
await cp(
  path.join(root, "node_modules", "three", "build", "three.core.js"),
  path.join(dist, "vendor", "three", "build", "three.core.js")
);
await cp(
  path.join(root, "node_modules", "three", "examples", "jsm", "controls", "OrbitControls.js"),
  path.join(dist, "vendor", "three", "examples", "jsm", "controls", "OrbitControls.js")
);

const indexPath = path.join(root, "index.html");
let indexHtml = await readFile(indexPath, "utf8");
indexHtml = indexHtml.replace(
  '"three": "./node_modules/three/build/three.module.js"',
  '"three": "./vendor/three/build/three.module.js"'
);
indexHtml = indexHtml.replace(
  '"three/addons/": "./node_modules/three/examples/jsm/"',
  '"three/addons/": "./vendor/three/examples/jsm/"'
);

await writeFile(path.join(dist, "index.html"), indexHtml);

const distJsFiles = [
  path.join(dist, "src", "cell-viewer.js"),
  path.join(dist, "src", "geometry-viewer.js")
];

for (const filePath of distJsFiles) {
  let source = await readFile(filePath, "utf8");
  source = source.replaceAll("../node_modules/three/build/three.module.js", "../vendor/three/build/three.module.js");
  source = source.replaceAll(
    "../node_modules/three/examples/jsm/controls/OrbitControls.js",
    "../vendor/three/examples/jsm/controls/OrbitControls.js"
  );
  await writeFile(filePath, source);
}

const orbitControlsPath = path.join(dist, "vendor", "three", "examples", "jsm", "controls", "OrbitControls.js");
let orbitControlsSource = await readFile(orbitControlsPath, "utf8");
orbitControlsSource = orbitControlsSource.replace(
  "} from 'three';",
  "} from '../../../build/three.module.js';"
);
await writeFile(orbitControlsPath, orbitControlsSource);
