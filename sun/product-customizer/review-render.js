import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

let renderer;
let environment;
const models = new Map();

function getRenderer() {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    const room = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(renderer);
    environment = generator.fromScene(room, .03);
    generator.dispose();
    room.dispose();
  }
  return renderer;
}

async function getModel(url) {
  if (!models.has(url)) {
    models.set(url, new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene).catch((error) => {
      models.delete(url);
      throw error;
    }));
  }
  return models.get(url);
}

export async function renderComparison(pkg, view) {
  const calibration = view.comparison;
  const mode = pkg.displayModes.find(({ mode }) => mode === "M" || mode === "C");
  if (calibration?.projection !== "orthographic" || !mode) return null;
  const model = await getModel(new URL(mode.asset, pkg.__url).href);
  const activeRenderer = getRenderer();
  const lighting = pkg.comparisonLighting;
  activeRenderer.toneMappingExposure = lighting?.exposure ?? 1;
  const [width, height] = calibration.pixels;
  activeRenderer.setSize(width, height, false);
  const halfHeight = calibration.verticalSize / 2;
  const halfWidth = halfHeight * width / height;
  const camera = new THREE.OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, .001, 5);
  camera.position.fromArray(calibration.position);
  camera.up.fromArray(calibration.up);
  camera.lookAt(new THREE.Vector3().fromArray(calibration.target));
  const scene = new THREE.Scene();
  scene.environment = environment.texture;
  if (lighting) {
    scene.environmentIntensity = lighting.environmentIntensity;
    const key = new THREE.DirectionalLight(lighting.keyColor, lighting.keyIntensity);
    const right = new THREE.Vector3().crossVectors(camera.up, camera.position.clone().sub(new THREE.Vector3().fromArray(calibration.target))).normalize();
    key.position.copy(camera.position).addScaledVector(right, lighting.keyOffset).addScaledVector(camera.up, .18);
    scene.add(key);
  }
  const specimen = model.clone();
  const hidden = new Set((pkg.comparisonHiddenParts || []).map((id) => pkg.parts.find((part) => part.id === id)?.material));
  specimen.traverse((node) => {
    if (node.isMesh && hidden.has(node.material?.name)) node.visible = false;
    if (node.isMesh && node.visible && lighting?.materialBalance && !Array.isArray(node.material)) {
      node.material = node.material.clone();
      node.material.color.multiply(new THREE.Color().setRGB(...lighting.materialBalance));
    }
  });
  scene.add(specimen);
  activeRenderer.render(scene, camera);
  const image = activeRenderer.domElement.toDataURL("image/png");
  if (lighting?.materialBalance) {
    specimen.traverse((node) => { if (node.isMesh && node.visible && !Array.isArray(node.material)) node.material.dispose(); });
  }
  return image;
}
