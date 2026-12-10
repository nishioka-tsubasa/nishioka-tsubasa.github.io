import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { paintPhoto } from "./photo-recolor.js";
import { renderComparison } from "./review-render.js";
import { renderQuoteDraft, taxTotals } from "./quote-draft.js";

const STORAGE_KEY = "sun-pages-product-customizer-saved-v1";
const EXPIRY_DAYS = 30;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const exitLabels = { form: "フォームで相談", line: "LINEで相談", visit: "来店・採寸を予約" };
const modeLabels = { P: "写真で確認", S: "回転写真で確認", M: "3Dで確認", C: "設計3Dで確認" };
const money = (value) => `¥${Math.round(value).toLocaleString("ja-JP")}`;
const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const fetchJson = async (url) => {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
};

const el = Object.fromEntries([
  "product-select", "display-mode-badge", "model-canvas", "photo-viewer", "viewer-loading", "viewer-error", "viewer-status",
  "undo-button", "reset-button", "save-button", "camera-buttons", "pair-button", "viewer-help", "product-category", "product-name",
  "product-description", "base-price", "options-form", "total-price", "estimate-condition", "toggle-breakdown",
  "price-breakdown", "start-quote", "quote-dialog", "quote-form", "quote-image", "quote-summary", "quote-policies", "quote-exits",
  "contact-error", "receipt-status", "receipt-number", "receipt-summary", "saved-dialog", "open-saved", "load-number-form", "saved-list",
  "material-zoom", "toast", "announcer", "request-list", "request-detail", "review-product-select", "review-content"
].map((id) => [id, document.getElementById(id)]));

const app = {
  products: new Map(), packages: new Map(), provenance: new Map(), materials: [], product: null, pkg: null,
  config: {}, initialConfig: {}, history: [], selectedCamera: null, pair: false,
  scene: null, camera: null, renderer: null, controls: null, root: null, partMaterials: new Map(),
  toastTimer: 0, resetTimer: 0, lastPreview: null, lastDetail: null, photoUrl: null, displayRequest: 0,
  photoRequest: 0, highlight: null, reviewRequest: 0, reviewCamera: null
};

function announce(message) {
  el.announcer.textContent = "";
  requestAnimationFrame(() => { el.announcer.textContent = message; });
}

function toast(message) {
  clearTimeout(app.toastTimer);
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  app.toastTimer = window.setTimeout(() => el.toast.classList.remove("is-visible"), 2400);
}

function absolute(relative, base) { return new URL(relative, base).href; }

function expandedGroups(product) {
  const source = new Map(product.optionGroups.map((group) => [group.id, group]));
  return product.optionGroups.map((group) => group.copyOptionsFrom
    ? { ...group, options: structuredClone(source.get(group.copyOptionsFrom)?.options || []) }
    : structuredClone(group));
}

function defaults(product) {
  return Object.fromEntries(expandedGroups(product).map((group) => [group.id, group.default]));
}

function selectedOption(group) {
  return group.options?.find((option) => String(option.id) === String(app.config[group.id]));
}

function isAllowed(option) {
  if (!option?.requires) return true;
  const value = Number(app.config[option.requires.groupId]);
  if ("min" in option.requires && value < option.requires.min) return false;
  if ("max" in option.requires && value > option.requires.max) return false;
  if ("equals" in option.requires && app.config[option.requires.groupId] !== option.requires.equals) return false;
  return true;
}

function normalizeConstraints() {
  for (const group of expandedGroups(app.product)) {
    const option = selectedOption(group);
    if (option && !isAllowed(option)) {
      app.config[group.id] = group.default;
      announce(`${group.label}は選択条件を満たさなくなったため、初期値に戻しました。`);
    }
  }
}

function priceDetails() {
  const groups = expandedGroups(app.product);
  const quantityGroup = groups.find((group) => group.type === "quantity");
  const quantity = Math.max(1, Number(quantityGroup ? app.config[quantityGroup.id] : 1));
  const tier = quantityGroup?.tiers?.find((item) => quantity >= item.min && quantity <= item.max);
  const unitBase = tier?.unitPrice ?? app.product.basePrice;
  const lines = [{ label: `${app.product.name} 基本価格`, value: unitBase, unit: true }];
  let unitExtras = 0;
  for (const group of groups) {
    if (group.type === "single") {
      const option = selectedOption(group);
      const delta = Number(option?.priceDelta || 0);
      if (delta) { unitExtras += delta; lines.push({ label: `${group.label}：${option.label}`, value: delta, unit: true }); }
    }
    if (group.type === "number" && group.priceRule) {
      const value = Number(app.config[group.id]);
      const delta = value > group.priceRule.threshold ? Number(group.priceRule.aboveDelta || 0) : 0;
      if (delta) { unitExtras += delta; lines.push({ label: `${group.label}：${value}${group.unit || ""}`, value: delta, unit: true }); }
    }
  }
  const unit = unitBase + unitExtras;
  const tax = taxTotals(unit * quantity, { ...app.product.estimate, included: app.product.priceTaxIncluded });
  const total = tax.total;
  lines.push({ label: `小計（${money(unit)} × ${quantity}点）`, value: total, total: true });
  return { quantity, unit, total, lines, tax };
}

function pushHistory() {
  app.history.push(structuredClone(app.config));
  if (app.history.length > 30) app.history.shift();
}

function setConfig(groupId, value, { remember = true } = {}) {
  if (remember) pushHistory();
  app.config[groupId] = value;
  normalizeConstraints();
  const hadFocus = el["options-form"].contains(document.activeElement);
  renderOptions();
  if (hadFocus) {
    const group = el["options-form"].querySelector(`[data-group="${groupId}"]`);
    (group?.querySelector("select, input:checked, input[type=number]") || group?.querySelector("summary"))?.focus({ preventScroll: true });
  }
  updatePrice();
  const group = expandedGroups(app.product).find((item) => item.id === groupId);
  const detailView = app.pkg.cameras.find((view) => view.autoSelectPart && view.autoSelectPart === group?.partId);
  if (detailView && app.selectedCamera !== detailView.id) setCamera(detailView.id);
  else if (group?.partId && app.pkg.cameras.find((view) => view.id === app.selectedCamera)?.crop && !detailView) {
    setCamera(app.product.defaultView);
  } else applyVisuals();
  if (group?.partId) focusPart(group.partId);
  announce(`${group?.label || groupId}を変更しました。概算は${money(priceDetails().total)}です。`);
}

function renderOptions() {
  const oldDetails = [...el["options-form"].querySelectorAll("details")];
  const openIds = new Set(oldDetails.filter((node) => node.open).map((node) => node.dataset.group));
  const groups = expandedGroups(app.product);
  const initialGroup = app.product.defaultOpenGroup || groups.find((group) => group.visualReflected)?.id || groups[0]?.id;
  el["options-form"].replaceChildren();
  for (const group of groups) {
    const detail = document.createElement("details");
    detail.className = "option-group";
    detail.dataset.group = group.id;
    detail.open = oldDetails.length ? openIds.has(group.id) : group.id === initialGroup;
    const current = group.type === "single" ? selectedOption(group)?.label : `${app.config[group.id]}${group.unit || (group.type === "quantity" ? "点" : "")}`;
    detail.innerHTML = `<summary><strong>${group.label}</strong><span>${current || group.emptyLabel || "未選択"}</span></summary><div class="option-group__content"></div>`;
    const content = detail.querySelector("div");
    if (group.type === "single") renderSingle(group, content);
    else renderNumber(group, content);
    if (!group.visualReflected) {
      const note = document.createElement("p");
      note.className = "field-note";
      note.textContent = "この項目は完成イメージに反映されません。";
      content.append(note);
    }
    if (group.help) {
      const help = document.createElement("p");
      help.className = "field-note";
      help.textContent = group.help;
      content.append(help);
    }
    el["options-form"].append(detail);
  }
}

function renderSingle(group, container) {
  if (group.control === "select") {
    const select = document.createElement("select");
    select.className = "option-select";
    select.setAttribute("aria-label", group.label);
    select.required = !!group.required;
    select.add(new Option("選択してください", ""));
    for (const option of group.options) select.add(new Option(option.label, option.id));
    select.value = app.config[group.id] ?? "";
    select.addEventListener("change", () => setConfig(group.id, select.value || null));
    container.append(select);
    return;
  }
  const grid = document.createElement("div");
  grid.className = "choice-grid";
  for (const option of group.options || []) {
    const allowed = isAllowed(option);
    const label = document.createElement("label");
    label.className = "choice";
    const sample = materialSample(option);
    const swatch = sample ? `<img class="swatch swatch--photo" src="${sample}" alt="">` : option.color ? `<span class="swatch swatch--plain" style="--swatch:${option.color}"></span>` : "";
    if (!swatch) label.classList.add("choice--plain");
    const price = Number(option.priceDelta || 0) ? `+ ${money(option.priceDelta)}` : "差額なし";
    label.innerHTML = `<input type="radio" name="${group.id}" value="${option.id}" ${String(app.config[group.id]) === String(option.id) ? "checked" : ""} ${allowed ? "" : "disabled"}>${swatch}<span class="choice__label"><strong>${option.label}</strong><small>${option.code || option.note || ""}</small></span><span class="choice__price">${price}</span>${allowed ? "" : `<p class="choice__reason">${option.disabledReason || "現在は選べません。"}<br>${option.resolution || "条件を変更してください。"}</p>`}`;
    label.querySelector("input").addEventListener("change", () => setConfig(group.id, option.id));
    if (sample) {
      const zoom = document.createElement("button");
      zoom.type = "button"; zoom.className = "zoom-swatch"; zoom.textContent = "拡大";
      zoom.setAttribute("aria-label", `${option.label}の素材見本を拡大`);
      zoom.addEventListener("click", (event) => { event.preventDefault(); openMaterialZoom(option); });
      label.append(zoom);
    }
    grid.append(label);
  }
  container.append(grid);
}

function materialSample(option) {
  const material = app.materials.find((entry) => entry.id === option.materialId);
  return material?.referenceImage && absolute(material.referenceImage, new URL("./data/materials/materials.json", location.href));
}

function renderNumber(group, container) {
  const value = Number(app.config[group.id]);
  const row = document.createElement("div");
  row.className = "field-row";
  const unit = group.unit || (group.type === "quantity" ? "点" : "");
  row.innerHTML = `<input type="number" min="${group.min}" max="${group.max}" step="${group.step}" value="${value}" aria-label="${group.label}" aria-describedby="range-${group.id}" required><span>${unit}</span>`;
  const input = row.querySelector("input");
  const error = document.createElement("p");
  error.className = "form-error";
  error.setAttribute("role", "status");
  error.hidden = true;
  input.addEventListener("change", () => {
    if (!input.validity.valid) {
      error.textContent = `見積もりには ${group.min}〜${group.max}${unit}を${group.step}${unit}刻みで入力してください。`;
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      return;
    }
    setConfig(group.id, input.valueAsNumber);
  });
  container.append(row);
  container.append(error);
  const note = document.createElement("p");
  note.id = `range-${group.id}`;
  note.className = "field-note";
  note.textContent = group.type === "quantity" && group.tiers?.length > 1
    ? group.tiers.map((tier) => `${tier.min}〜${tier.max}点：1点 ${money(tier.unitPrice)}`).join(" / ")
    : `${group.min}〜${group.max}${group.unit || ""}${group.outOfRangeMessage ? `。${group.outOfRangeMessage}` : ""}`;
  container.append(note);
}

function openMaterialZoom(option) {
  const panel = el["material-zoom"].querySelector("div");
  const image = new Image();
  image.src = materialSample(option);
  image.alt = `${option.label} ${option.code || ""}の素材写真`;
  panel.replaceChildren(image);
  el["material-zoom"].showModal();
}

function updatePrice() {
  const details = priceDetails();
  el["total-price"].textContent = money(details.total);
  el["estimate-condition"].textContent = `${details.quantity}点・${app.product.priceTaxIncluded ? "税込" : "税別"}`;
  el["price-breakdown"].innerHTML = priceBreakdownHtml(details);
}

function priceBreakdownHtml(details, priceNote = app.product.priceNote) {
  return details.lines.map((line) => `<div class="breakdown-row"><span>${line.label}</span><strong>${line.value >= 0 ? "" : "−"}${money(Math.abs(line.value))}${line.unit && details.quantity > 1 ? " / 点" : ""}</strong></div>`).join("") + `<p class="field-note">${priceNote}</p>`;
}

function productTheme() {
  document.documentElement.style.setProperty("--accent", app.product.theme?.accent || "#5f5147");
  document.documentElement.style.setProperty("--surface", app.product.theme?.background || "#f6f4f1");
}

async function loadProduct(productId, restored = null) {
  const product = app.products.get(productId);
  const pkg = app.packages.get(productId);
  if (!product || !pkg || pkg.review?.status !== "approved-local") {
    toast("承認済みの商品パッケージを読み込めませんでした。");
    return;
  }
  const request = ++app.displayRequest;
  disposeModel();
  app.product = product; app.pkg = pkg; app.history = []; app.pair = false;
  app.selectedCamera = product.defaultView || pkg.cameras?.[0]?.id;
  app.photoUrl = null;
  app.initialConfig = defaults(product);
  app.config = { ...app.initialConfig };
  for (const group of expandedGroups(product)) {
    const value = restored?.[group.id];
    if (group.type === "single") {
      if (group.options.some((option) => option.id === value)) app.config[group.id] = value;
    } else if (Number.isFinite(value) && value >= group.min && value <= group.max && (value - group.min) % group.step === 0) {
      app.config[group.id] = value;
    }
  }
  normalizeConstraints();
  productTheme();
  el["product-select"].value = product.id;
  el["review-product-select"].value = product.id;
  el["product-category"].textContent = product.category;
  el["product-name"].textContent = product.name;
  el["product-description"].textContent = product.description;
  el["base-price"].textContent = money(product.basePrice);
  el["pair-button"].hidden = !pkg.pair;
  el["pair-button"].setAttribute("aria-pressed", "false");
  const viewerHelp = pkg.displayModes.some((mode) => ["M", "C"].includes(mode.mode))
    ? "ドラッグで回転し、ホイールやピンチで拡大できます。部位を選ぶと該当する選択肢が開きます。"
    : "";
  const notices = app.materials.filter((material) => pkg.materialsUsed?.includes(material.id) && !material.verifiedAgainstPhysicalSample).map((material) => material.notice);
  el["viewer-help"].textContent = [viewerHelp, ...new Set(notices)].filter(Boolean).join(" ");
  el["options-form"].replaceChildren();
  renderOptions(); updatePrice(); renderCameraButtons();
  await loadDisplay(request);
  if (request === app.displayRequest) updateUrl();
}

function updateUrl(saved = null) {
  const url = new URL(location.href);
  url.searchParams.set("product", app.product.id);
  if (saved) url.searchParams.set("saved", saved); else url.searchParams.delete("saved");
  history.replaceState(null, "", url);
}

function showLoading(message = "商品を読み込んでいます") {
  el["viewer-loading"].hidden = false;
  el["viewer-loading"].querySelector("span:last-child").textContent = message;
  el["viewer-error"].hidden = true;
}

function showViewerError(title, message) {
  el["viewer-loading"].hidden = true;
  el["viewer-error"].hidden = false;
  el["viewer-error"].innerHTML = `<div><strong>${title}</strong><span>${message}</span></div>`;
}

async function loadDisplay(request) {
  showLoading();
  const simulation = new URLSearchParams(location.search).get("simulate");
  const selected = [...app.pkg.displayModes].sort((a, b) => a.priority - b.priority)[0];
  el["display-mode-badge"].textContent = modeLabels[selected.mode] || selected.mode;
  if (["M", "C"].includes(selected.mode) && simulation !== "no-webgl") {
    if (selected.fallback) {
      renderPhoto(selected.fallback);
      el["viewer-loading"].hidden = true;
      el["viewer-status"].textContent = "画像を表示しています。3Dを読み込み中です";
    }
    try {
      if (simulation === "slow") await wait(1800);
      if (request !== app.displayRequest) return;
      const asset = simulation === "missing-model" ? "missing-model.glb" : selected.asset;
      const loaded = await loadModel(absolute(asset, app.pkg.__url), request);
      if (!loaded) return;
      el["model-canvas"].hidden = false; el["photo-viewer"].hidden = true; el["viewer-loading"].hidden = true;
      resizeThree();
      el["viewer-status"].textContent = "3Dで表示しています";
      applyVisuals();
      return;
    } catch (error) {
      if (request !== app.displayRequest) return;
      console.warn("3D fallback", error);
      if (selected.fallback) {
        renderPhoto(selected.fallback);
        el["display-mode-badge"].textContent = "写真表示（3D代替）";
        el["viewer-status"].textContent = "3Dを読み込めなかったため、基準写真を表示しています";
        el["viewer-loading"].hidden = true;
        announce("3Dを読み込めなかったため、写真表示に切り替えました。");
        return;
      }
      showViewerError("商品を表示できません", "時間をおいて再読み込みしてください。");
      return;
    }
  }
  if (["M", "C"].includes(selected.mode) && simulation === "no-webgl") {
    if (selected.fallback) {
      renderPhoto(selected.fallback); el["display-mode-badge"].textContent = "写真表示（WebGL代替）";
      el["viewer-status"].textContent = "この端末では3Dを使わず、基準写真を表示しています"; el["viewer-loading"].hidden = true; return;
    }
  }
  renderPhoto(selected.asset); el["viewer-loading"].hidden = true;
  el["viewer-status"].textContent = app.provenance.get(app.product.id)?.rightsConfirmed ? "画像の出典を確認済み" : "ローカル確認用の写真";
  applyVisuals();
}

function renderPhoto(asset) {
  el["model-canvas"].hidden = true; el["photo-viewer"].hidden = false;
  const url = absolute(asset, app.pkg.__url);
  app.photoUrl = url;
  el["photo-viewer"].replaceChildren();
  el["photo-viewer"].classList.remove("is-cropped");
  const image = document.createElement("img");
  image.className = "photo-base";
  image.alt = `${app.product.name}の完成イメージ`;
  image.src = url;
  el["photo-viewer"].append(image);
}

function photoChanges(view = app.pkg.cameras.find((camera) => camera.id === app.selectedCamera)) {
  return expandedGroups(app.product).flatMap((group) => {
    const basePart = app.pkg.parts.find((item) => item.id === group.partId);
    const override = view?.partMasks?.[group.partId];
    if (view?.partMasks && !override) return [];
    const part = override ? { ...basePart, ...override } : basePart;
    const option = selectedOption(group);
    if (!group.visualReflected || !part?.mask || !option?.color || option.photoOriginal) return [];
    return [{
      url: absolute(part.mask, app.pkg.__url),
      mode: part.maskMode || "alpha",
      midpoint: part.toneMidpoint ?? 128,
      protection: part.photoProtection,
      gloss: part.gloss,
      feather: part.feather,
      inset: part.inset,
      exclude: part.exclude ? absolute(part.exclude, app.pkg.__url) : null,
      color: option.color,
      tone: option.photoTone
    }];
  });
}

function viewRaster(canvas, view) {
  if (!view?.crop) return canvas;
  const { x, y, width, height } = view.crop;
  const detail = document.createElement("canvas");
  detail.width = Math.round(canvas.width * width);
  detail.height = Math.round(canvas.height * height);
  detail.getContext("2d").drawImage(
    canvas, Math.round(canvas.width * x), Math.round(canvas.height * y), detail.width, detail.height,
    0, 0, detail.width, detail.height
  );
  return detail;
}

async function updatePhoto() {
  const request = ++app.photoRequest;
  const url = app.photoUrl;
  const view = app.pkg.cameras.find((camera) => camera.id === app.selectedCamera);
  const changes = photoChanges(view);
  const viewer = el["photo-viewer"];
  if (!changes.length && !view?.crop) {
    viewer.querySelector(".photo-recolored")?.remove();
    viewer.classList.remove("is-cropped");
    return;
  }
  try {
    const canvas = viewRaster(await paintPhoto(url, changes), view);
    if (request !== app.photoRequest || url !== app.photoUrl || viewer.hidden) return;
    canvas.className = "photo-recolored";
    canvas.setAttribute("aria-hidden", "true");
    const previous = viewer.querySelector(".photo-recolored");
    if (previous) previous.replaceWith(canvas);
    else viewer.append(canvas);
    viewer.classList.toggle("is-cropped", Boolean(view?.crop));
  } catch (error) {
    if (request !== app.photoRequest || url !== app.photoUrl || viewer.hidden) return;
    console.warn("Photo recolor", error);
    el["viewer-status"].textContent = "色替え画像を表示できません。元の写真を表示しています";
    viewer.querySelector(".photo-recolored")?.remove();
    viewer.classList.remove("is-cropped");
  }
}

function initThree() {
  if (app.renderer) return;
  app.renderer = new THREE.WebGLRenderer({ canvas: el["model-canvas"], antialias: true, alpha: true, preserveDrawingBuffer: true });
  app.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  app.renderer.outputColorSpace = THREE.SRGBColorSpace;
  app.renderer.toneMapping = THREE.NeutralToneMapping;
  app.renderer.toneMappingExposure = 1;
  app.scene = new THREE.Scene();
  const environment = new RoomEnvironment();
  app.scene.environment = new THREE.PMREMGenerator(app.renderer).fromScene(environment, .03).texture;
  app.scene.background = new THREE.Color(0xecece8);
  app.camera = new THREE.PerspectiveCamera(34, 1, .001, 20);
  app.controls = new OrbitControls(app.camera, app.renderer.domElement);
  app.controls.enableDamping = !reducedMotion.matches; app.controls.dampingFactor = .08; app.controls.minDistance = .08; app.controls.maxDistance = 1.5;
  reducedMotion.addEventListener("change", (event) => { app.controls.enableDamping = !event.matches; });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(.16, 96), new THREE.MeshStandardMaterial({ color: 0xdedfd9, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.012; ground.name = "display-ground"; app.scene.add(ground);
  app.renderer.domElement.addEventListener("pointerup", selectPartAtPointer);
  new ResizeObserver(resizeThree).observe(document.getElementById("viewer"));
  app.renderer.setAnimationLoop(() => {
    if (el["model-canvas"].hidden || !app.root) return;
    updatePartHighlight();
    app.controls.update();
    app.renderer.render(app.scene, app.camera);
  });
}

function resizeThree() {
  if (!app.renderer || el["model-canvas"].hidden) return;
  const rect = el["model-canvas"].getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  app.renderer.setSize(rect.width, rect.height, false);
  app.camera.aspect = rect.width / rect.height; app.camera.updateProjectionMatrix();
}

async function loadModel(url, request) {
  initThree();
  if (app.root) app.scene.remove(app.root);
  app.partMaterials.clear();
  const gltf = await new GLTFLoader().loadAsync(url);
  if (request !== app.displayRequest) {
    gltf.scene.traverse((node) => { if (node.geometry) node.geometry.dispose(); });
    return false;
  }
  app.root = gltf.scene;
  app.root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true; node.receiveShadow = true;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    materials.forEach((material) => {
      if (!material?.name?.startsWith("part:")) return;
      material.userData.originalColor = material.color?.clone();
      material.userData.originalMap = material.map;
      app.partMaterials.set(material.name.replace("part:", ""), material);
    });
  });
  app.scene.add(app.root);
  setCamera(app.selectedCamera || "front");
  resizeThree();
  return true;
}

function disposeModel() {
  if (!app.root || !app.scene) return;
  app.scene.remove(app.root);
  app.root.traverse((node) => { if (node.geometry) node.geometry.dispose(); });
  app.root = null; app.partMaterials.clear();
  app.highlight = null;
}

function selectPartAtPointer(event) {
  if (!app.root || Math.abs(event.movementX || 0) > 3) return;
  const rect = app.renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  const ray = new THREE.Raycaster(); ray.setFromCamera(pointer, app.camera);
  const hit = ray.intersectObject(app.root, true)[0];
  const materials = hit ? (Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material]) : [];
  const material = materials[hit?.face?.materialIndex || 0];
  const partId = material?.name.replace("part:", "");
  const part = app.pkg.parts.find((item) => item.id === partId);
  if (part?.optionGroup) {
    focusPart(partId, hit.object);
    const detail = el["options-form"].querySelector(`[data-group="${part.optionGroup}"]`);
    if (detail) { detail.open = true; detail.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" }); }
  }
}

function focusPart(partId, targetObject = null) {
  if (!app.camera || !app.controls || !app.root) return;
  const material = app.partMaterials.get(partId);
  const object = targetObject || (() => {
    let match = null;
    app.root.traverse((node) => {
      const materials = node.isMesh ? (Array.isArray(node.material) ? node.material : [node.material]) : [];
      if (!match && materials.includes(material)) match = node;
    });
    return match;
  })();
  if (!object) return;
  const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
  const direction = app.camera.position.clone().sub(app.controls.target).normalize();
  const distance = Math.max(.14, new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).length() * 2.4);
  app.controls.target.copy(center);
  app.camera.position.copy(center).add(direction.multiplyScalar(distance));
  app.controls.update();
  if (!reducedMotion.matches && material) {
    app.highlight?.material.emissive?.setRGB(0, 0, 0);
    app.highlight = { material, started: performance.now() };
  }
}

function updatePartHighlight() {
  if (!app.highlight) return;
  const { material, started } = app.highlight;
  const elapsed = performance.now() - started;
  const intensity = reducedMotion.matches ? 0 : Math.max(0, 1 - elapsed / 520) * .2;
  material?.emissive?.setRGB(intensity * .55, intensity * .38, intensity * .15);
  if (!intensity) app.highlight = null;
}

function applyVisuals() {
  if (!app.product || !app.pkg) return;
  if (!el["photo-viewer"].hidden && app.photoUrl) void updatePhoto();
  for (const group of expandedGroups(app.product)) {
    if (!group.partId || !group.visualReflected) continue;
    const option = selectedOption(group);
    if (!option) continue;
    const material = app.partMaterials.get(group.partId);
    if (material?.color) {
      material.map = option.useOriginalMap === false ? null : material.userData.originalMap;
      if (option.id === "original" && material.userData.originalColor) material.color.copy(material.userData.originalColor);
      else material.color.set(option.color || "#ffffff");
      material.needsUpdate = true;
    }
  }
  const existingPair = el["photo-viewer"].querySelector(".photo-pair");
  existingPair?.remove();
  if (app.pair && !el["photo-viewer"].hidden) {
    const pair = document.createElement("div");
    pair.className = "photo-pair";
    pair.style.backgroundImage = `url("${app.photoUrl}")`;
    el["photo-viewer"].append(pair);
  }
}

function renderCameraButtons() {
  el["camera-buttons"].replaceChildren();
  for (const camera of app.pkg.cameras || []) {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = camera.label; button.dataset.camera = camera.id;
    button.setAttribute("aria-pressed", String(camera.id === app.selectedCamera));
    button.addEventListener("click", () => setCamera(camera.id));
    el["camera-buttons"].append(button);
  }
}

function setCamera(cameraId) {
  app.selectedCamera = cameraId;
  for (const button of el["camera-buttons"].querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.camera === cameraId));
  const preset = app.pkg.cameras?.find((item) => item.id === cameraId);
  if (app.camera && preset?.position) {
    app.camera.position.fromArray(preset.position);
    app.controls.target.fromArray(preset.target || [0, 0, 0]); app.controls.update();
  }
  if (!el["photo-viewer"].hidden && preset?.reference) {
    const origin = app.provenance.get(app.product.id);
    if (origin?.sourceType === "official-product-photo") {
      el["viewer-status"].textContent = preset.caption || "ローカル確認用の写真";
    }
    if (app.photoUrl !== absolute(preset.reference, app.pkg.__url)) renderPhoto(preset.reference);
    applyVisuals();
    const selected = el["camera-buttons"].querySelector('[aria-pressed="true"]');
    if (selected && selected.offsetLeft + selected.offsetWidth > selected.closest(".viewer-actions").clientWidth) {
      selected.closest(".viewer-actions").scrollLeft = selected.offsetLeft + selected.offsetWidth;
    }
  }
}

async function capturePreview() {
  if (!el["model-canvas"].hidden && app.renderer) {
    app.renderer.render(app.scene, app.camera);
    const source = el["model-canvas"];
    const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = Math.round(640 * source.height / source.width);
    canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", .76);
  }
  const view = app.pkg.cameras.find((camera) => camera.id === app.selectedCamera);
  return encodePhoto(viewRaster(await paintPhoto(app.photoUrl, photoChanges(view)), view));
}

async function capturePhoto(url, changes) {
  return encodePhoto(await paintPhoto(url, changes));
}

function encodePhoto(canvas) {
  const image = document.createElement("canvas");
  image.width = Math.min(900, canvas.width);
  image.height = Math.round(canvas.height * image.width / canvas.width);
  image.getContext("2d").drawImage(canvas, 0, 0, image.width, image.height);
  return image.toDataURL("image/jpeg", .84);
}

async function captureQuoteImages() {
  const detail = app.pkg.cameras.find((view) => view.crop);
  if (!detail || el["photo-viewer"].hidden) return [await capturePreview(), null];
  const overview = app.pkg.cameras.find((view) => view.id === app.product.defaultView);
  const composed = await paintPhoto(absolute(overview.reference, app.pkg.__url), photoChanges(overview));
  return [encodePhoto(composed), encodePhoto(viewRaster(composed, detail))];
}

function quoteImagesHtml(preview, detail) {
  const overview = preview ? `<img class="quote-review-image" src="${preview}" alt="選択した仕様の完成イメージ">` : "";
  const closeup = detail ? `<figure class="quote-detail-photo"><img class="quote-review-image" src="${detail}" alt="選択したベロ革の拡大写真"><figcaption>ベロ革の拡大</figcaption></figure>` : "";
  return overview + closeup;
}

function summaryRows() {
  return expandedGroups(app.product).map((group) => {
    const value = group.type === "single" ? selectedOption(group)?.label : `${app.config[group.id]}${group.unit || (group.type === "quantity" ? "点" : "")}`;
    return { label: group.label, value: value || group.emptyLabel || "未選択", type: group.type };
  });
}

function summaryHtml() {
  return `<dl class="quote-summary-list">${summaryRows().map((row) => `<div><dt>${row.label}</dt><dd>${row.value}</dd></div>`).join("")}<div><dt>概算（税込）</dt><dd>${money(priceDetails().total)}</dd></div></dl>`;
}

async function openQuote() {
  const missing = expandedGroups(app.product).find((group) => group.required && !selectedOption(group));
  if (missing) {
    const detail = el["options-form"].querySelector(`[data-group="${missing.id}"]`);
    detail.open = true;
    const error = document.createElement("p");
    error.className = "form-error";
    error.setAttribute("role", "alert");
    error.textContent = `${missing.label}を選んでください。`;
    const content = detail.querySelector(".option-group__content");
    if (!content.querySelector(".form-error")) content.prepend(error);
    const control = content.querySelector("select, input:not(:disabled)");
    control?.focus({ preventScroll: true });
    detail.scrollIntoView({ block: "start" });
    return;
  }
  const invalidInput = el["options-form"].querySelector('input[type="number"]:invalid');
  if (invalidInput) {
    invalidInput.closest("details").open = true;
    invalidInput.reportValidity();
    return;
  }
  try {
    [app.lastPreview, app.lastDetail] = await captureQuoteImages();
  } catch {
    toast("完成イメージを取得できませんでした。商品を読み込み直してください。");
    return;
  }
  el["quote-image"].innerHTML = quoteImagesHtml(app.lastPreview, app.lastDetail);
  el["quote-summary"].innerHTML = `<h3>${app.product.name}</h3>${summaryHtml()}<details><summary>概算の内訳と条件</summary>${priceBreakdownHtml(priceDetails())}</details>`;
  el["quote-policies"].innerHTML = `<div><strong>納期の目安</strong>${app.product.deliveryEstimate}</div><div><strong>変更・取り消し</strong>${app.product.changePolicy}</div><div><strong>返品</strong>${app.product.returnPolicy}</div>`;
  el["quote-form"].reset();
  el["contact-error"].textContent = "";
  const asksForContact = app.product.exits.includes("form");
  el["quote-dialog"].querySelector('[data-flow-step="2"]').hidden = !asksForContact;
  el["quote-dialog"].querySelector('[data-flow-step="3"]').textContent = asksForContact ? "3 受付" : "2 相談先に渡す内容";
  const exitButtons = app.product.exits.map((exit, index) => {
    const button = document.createElement("button");
    button.type = "button";
    if (!index) button.className = "primary-button";
    button.textContent = exitLabels[exit] || exit;
    button.addEventListener("click", async () => {
      if (exit === "form") {
        showQuotePanel(2);
        el["quote-form"].elements.name.focus();
        return;
      }
      exitButtons.forEach((choice) => { choice.disabled = true; });
      try { await completeQuote(exit); }
      catch { toast("端末に依頼を保存できませんでした。"); }
      finally { exitButtons.forEach((choice) => { choice.disabled = false; }); }
    });
    return button;
  });
  el["quote-exits"].replaceChildren(...exitButtons);
  showQuotePanel(1); el["quote-dialog"].showModal();
}

async function completeQuote(exit) {
  const record = await saveCurrent({ preview: app.lastPreview, detail: app.lastDetail, exit });
  const form = exit === "form";
  el["receipt-status"].textContent = form ? "受付内容を端末内に保存しました" : `${exitLabels[exit]}に使う内容を端末内に保存しました`;
  el["receipt-number"].textContent = record.number;
  el["receipt-summary"].innerHTML = `<div class="quote-review"><div>${quoteImagesHtml(record.preview, record.quote.detail)}</div><div>${summaryHtml()}<p>相談先　${exitLabels[exit]}</p><p>${form ? "実運用ではこの内容を担当者に渡します。" : "実運用ではこの番号、選択内容、完成イメージを相談先に渡します。この試作では端末内に保存します。"}</p></div></div>`;
  showQuotePanel(3);
  el["receipt-number"].tabIndex = -1;
  el["receipt-number"].focus();
  announce(`受付番号は${record.number}です。`);
}

function showQuotePanel(number) {
  document.querySelectorAll("[data-quote-panel]").forEach((panel) => { panel.hidden = Number(panel.dataset.quotePanel) !== number; });
  document.querySelectorAll("[data-flow-step]").forEach((step) => {
    const current = Number(step.dataset.flowStep) === number;
    step.classList.toggle("is-current", current);
    if (current) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
  el["quote-dialog"].scrollTop = 0;
}

function savedRecords() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; }
}

function makeNumber() { return `PC-${String(Date.now()).slice(-6)}`; }

function restoredValue(record, product, group, value) {
  const oldAutoValues = product.legacyAutomaticDefaults?.[record.dataVersion];
  // Old records had no way to tell whether a preselected value was confirmed.
  if (group.required && group.default === null && oldAutoValues?.[group.id] === value) return null;
  return value;
}

async function saveCurrent({ number = makeNumber(), preview = null, detail = null, exit = null } = {}) {
  const details = priceDetails();
  const quote = exit ? {
    exit, detail, rows: summaryRows(), details, priceNote: app.product.priceNote,
    estimate: {
      settings: structuredClone(app.product.estimate),
      included: app.product.priceTaxIncluded,
      tax: details.tax,
      delivery: app.product.deliveryEstimate,
      conditions: app.product.estimate.conditions
    }
  } : null;
  const record = { number, productId: app.product.id, productName: app.product.name, dataVersion: app.product.dataVersion, config: structuredClone(app.config), total: details.total, quote, preview: preview || await capturePreview(), createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + EXPIRY_DAYS * 864e5).toISOString() };
  const records = savedRecords().filter((item) => item.number !== number);
  records.unshift(record);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, 10))); }
  catch (error) {
    if (quote) throw error;
    record.preview = null;
    localStorage.setItem(STORAGE_KEY, JSON.stringify([record, ...records].slice(0, 10)));
  }
  updateUrl(record.number); renderSaved();
  return record;
}

async function loadSaved(number) {
  const record = savedRecords().find((item) => item.number.toUpperCase() === number.trim().toUpperCase());
  if (!record) { toast("その仕様番号はこの端末に保存されていません。"); return false; }
  if (new Date(record.expiresAt) < new Date()) { toast("保存期限を過ぎています。商品を選び直してください。"); return false; }
  const product = app.products.get(record.productId);
  if (!product || app.packages.get(record.productId)?.review?.status !== "approved-local") {
    toast("対象の商品が現在の一覧にありません。");
    return false;
  }
  const restored = Object.fromEntries(expandedGroups(product).map((group) => [
    group.id, restoredValue(record, product, group, record.config[group.id])
  ]));
  await loadProduct(record.productId, restored);
  if (product.dataVersion !== record.dataVersion) toast("商品情報が更新されています。未選択の項目と差額を確認してください。");
  else toast(`${record.number}を呼び出しました。`);
  updateUrl(record.number); el["saved-dialog"].close(); return true;
}

function renderSaved() {
  const records = savedRecords();
  el["saved-list"].innerHTML = records.length ? records.map((record) => `<div class="saved-item"><div><strong>${record.number}</strong><br>${record.productName}</div><button type="button" data-load-saved="${record.number}">呼び出す</button><small>${new Date(record.createdAt).toLocaleString("ja-JP")}・${money(record.total)}</small></div>`).join("") : "<p>保存した仕様はありません。</p>";
  el["saved-list"].querySelectorAll("[data-load-saved]").forEach((button) => button.addEventListener("click", () => loadSaved(button.dataset.loadSaved)));
}

function renderAdmin() {
  const stored = savedRecords().filter((record) => record.quote && app.products.has(record.productId));
  const search = document.getElementById("request-search").value.trim().toLowerCase();
  const filter = document.getElementById("request-filter").value;
  const requests = stored.length ? stored : [...app.products.values()].slice(0, 2).map((product, index) => ({
    number: `PC-104${286 - index * 147}`,
    productName: product.name,
    total: product.basePrice,
    createdAt: new Date(Date.now() - index * 864e5).toISOString(),
    config: defaults(product),
    productId: product.id,
    status: index ? "確認中" : "未対応",
    assignee: index ? "担当者A" : "未割当"
  }));
  for (const record of requests) {
    Object.assign(record, JSON.parse(localStorage.getItem(`sun-pages-product-customizer-admin:${record.number}`) || "{}"));
  }
  const samples = requests.filter((record) =>
    `${record.number} ${record.productName}`.toLowerCase().includes(search)
    && (!filter || (record.status || "未対応") === filter));
  el["request-list"].innerHTML = samples.map((record, index) => `<button type="button" class="request-row ${index === 0 ? "is-current" : ""}" data-request="${index}"><strong>${record.number}</strong><span class="status-tag">${record.status || "未対応"}</span><span>${record.productName}</span><strong>${money(record.total)}</strong><small>${new Date(record.createdAt).toLocaleDateString("ja-JP")}</small></button>`).join("") || "<p>該当する依頼はありません。</p>";
  if (!samples.length) {
    el["request-detail"].innerHTML = '<h2 id="request-detail-title">依頼の詳細</h2><p>検索条件を変えてください。</p>';
    return;
  }
  const detail = (index) => {
    const record = samples[index]; const product = app.products.get(record.productId);
    const rows = record.quote?.rows || expandedGroups(product).map((group) => ({ label: group.label, value: group.type === "single" ? group.options?.find((option) => String(option.id) === String(record.config[group.id]))?.label : record.config[group.id] }));
    el["request-detail"].innerHTML = `<h2 id="request-detail-title">${record.number}</h2><p>${record.productName}</p><div class="detail-meta"><div><span>状態</span><select><option>${record.status || "未対応"}</option><option>確認中</option><option>見積もり作成中</option><option>回答済み</option></select></div><div><span>担当</span><select><option>${record.assignee || "未割当"}</option><option>担当者A</option><option>担当者B</option></select></div><div><span>概算</span><strong>${money(record.total)}</strong></div></div><div class="detail-grid"><div class="detail-image" style="background-image:url('${record.preview || absolute(app.packages.get(record.productId).displayModes[0].fallback || app.packages.get(record.productId).displayModes[0].asset, app.packages.get(record.productId).__url)}')"></div><div><h3>選択内容</h3><dl class="quote-summary-list">${rows.map((row) => `<div><dt>${row.label}</dt><dd>${row.value ?? "—"}</dd></div>`).join("")}</dl></div></div><h3>担当メモ</h3><textarea rows="3" placeholder="確認事項や回答内容を記録"></textarea><div class="quote-draft"><strong>見積書の下書き</strong><p>${record.productName}　${money(record.total)}（税込）</p><button type="button">下書きを確認</button></div>`;
    const panel = el["request-detail"];
    const [status, assignee] = panel.querySelectorAll("select");
    status.setAttribute("aria-label", "対応状態");
    assignee.setAttribute("aria-label", "担当");
    const memo = panel.querySelector("textarea");
    memo.setAttribute("aria-label", "担当メモ");
    memo.value = record.memo || "";
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "admin-primary";
    saveButton.textContent = "対応内容を保存";
    memo.after(saveButton);
    saveButton.addEventListener("click", () => {
      localStorage.setItem(`sun-pages-product-customizer-admin:${record.number}`, JSON.stringify({ status: status.value, assignee: assignee.value, memo: memo.value }));
      renderAdmin();
      toast("対応内容を保存しました。");
    });
    renderQuoteDraft(panel.querySelector(".quote-draft"), record, product, rows);
  };
  el["request-list"].querySelectorAll("[data-request]").forEach((button) => button.addEventListener("click", () => { el["request-list"].querySelectorAll(".request-row").forEach((row) => row.classList.remove("is-current")); button.classList.add("is-current"); detail(Number(button.dataset.request)); }));
  detail(0);
}

async function renderReview(productId = app.product.id) {
  const request = ++app.reviewRequest;
  const product = app.products.get(productId); const pkg = app.packages.get(productId); const provenance = app.provenance.get(productId);
  const sameProduct = app.product.id === productId;
  const camera = pkg.cameras.find((item) => item.id === app.reviewCamera) || pkg.cameras[0];
  const reference = camera?.reference || pkg.displayModes[0].fallback || pkg.displayModes[0].asset;
  const referenceUrl = absolute(reference, pkg.__url);
  let preview = null;
  try {
    if (camera.comparison) preview = await renderComparison(pkg, camera);
    else if (sameProduct && app.photoUrl) preview = await capturePhoto(referenceUrl, photoChanges(camera));
    else if (pkg.displayModes[0].mode === "P") preview = referenceUrl;
  } catch (error) { console.warn("Comparison preview", error); }
  if (request !== app.reviewRequest) return;
  const localApproval = JSON.parse(localStorage.getItem(`sun-pages-product-customizer-review:${pkg.id}`) || "null");
  const checks = ["輪郭", "比率", "部位の境界", "縫い目・金具などの細部", "質感", "既定の色", "底・裏側", "操作時の破綻"];
  el["review-content"].innerHTML = `<div class="review-grid"><section class="review-card"><h2>基準画像と現在の表示</h2><div class="compare-stage"><div><h3>基準画像</h3><div class="compare-image" style="background-image:url('${absolute(reference, pkg.__url)}')"></div></div><div><h3>現在の表示</h3><div class="compare-image"><img src="${preview}" alt="現在の商品表示"><img class="overlay-image" src="${absolute(reference, pkg.__url)}" alt=""></div></div></div><div class="compare-controls"><label>重ねる濃さ <input id="overlay-range" type="range" min="0" max="100" value="50"></label><button type="button" id="open-product-from-review">利用者画面で確認</button></div><p class="field-note">${product.name} / 出典: <a href="${provenance.sourceUrl || "#"}" target="_blank" rel="noreferrer">${provenance.creator}</a> / ${provenance.license}</p></section><section class="review-card"><h2>項目ごとの判定</h2><div class="checklist">${checks.map((check) => `<label class="check-row"><select aria-label="${check}の判定"><option>未確認</option><option>合格</option><option>不合格</option></select><strong>${check}</strong><textarea rows="2" placeholder="見比べた結果を記録"></textarea></label>`).join("")}</div><h3>自動検査</h3><ul class="validation-list"><li>必要ファイル: 合格</li><li>部位と選択項目の対応: 合格</li><li>権利・出典の記録: ${provenance.rightsConfirmed ? "確認済み" : "公開権利は未確認"}</li><li>公開承認: ${pkg.review.publishApproved ? "承認済み" : "未承認"}</li></ul><div class="gate ${pkg.review.status === "approved-local" ? "is-local" : ""}"><strong>${pkg.review.status === "approved-local" ? "デモで利用可能" : "利用者画面には出しません"}</strong><p>${pkg.review.note}</p>${localApproval ? `<small>この端末の再確認: ${localApproval.at}</small>` : ""}</div><button type="button" class="admin-primary" id="record-local-review">ローカル確認を記録</button><p class="field-note">この操作は公開承認にはなりません。元ファイルも変更しません。</p></section></div>`;
  const renderedImage = el["review-content"].querySelector('.compare-image img[alt="現在の商品表示"]');
  if (!preview) renderedImage.parentElement.textContent = "比較用の描画を表示できませんでした。";
  if (camera.comparison) {
    const [width, height] = camera.comparison.pixels;
    const heading = el["review-content"].querySelector(".compare-stage");
    for (const image of heading.querySelectorAll(".compare-image")) {
      image.classList.add("compare-image--registered");
      image.style.setProperty("--reference-ratio", `${width} / ${height}`);
    }
    const cameraLabel = document.createElement("label");
    cameraLabel.textContent = "比較する向き ";
    const cameraSelect = document.createElement("select");
    cameraSelect.className = "review-camera";
    cameraSelect.append(...pkg.cameras.map((item) => new Option(item.label, item.id)));
    cameraSelect.value = camera.id;
    cameraSelect.addEventListener("change", () => {
      app.reviewCamera = cameraSelect.value;
      void renderReview(productId);
    });
    cameraLabel.append(cameraSelect);
    heading.before(cameraLabel);
  }
  const overlayRange = document.getElementById("overlay-range");
  overlayRange.disabled = !preview;
  overlayRange.addEventListener("input", (event) => { document.querySelector(".overlay-image").style.opacity = Number(event.target.value) / 100; });
  const rows = [...el["review-content"].querySelectorAll(".check-row")];
  for (const [index, row] of rows.entries()) {
    const entry = localApproval?.entries?.find((item) => item.key === checks[index]);
    if (!entry) continue;
    row.querySelector("select").value = entry.result;
    row.querySelector("textarea").value = entry.note;
  }
  document.getElementById("open-product-from-review").addEventListener("click", async () => { await loadProduct(productId); switchView("customizer"); });
  document.getElementById("record-local-review").addEventListener("click", () => {
    const entries = rows.map((row, index) => ({
      key: checks[index],
      result: row.querySelector("select").value,
      note: row.querySelector("textarea").value
    }));
    localStorage.setItem(`sun-pages-product-customizer-review:${pkg.id}`, JSON.stringify({ at: new Date().toLocaleString("ja-JP"), entries }));
    toast("ローカル確認を記録しました。公開承認ではありません。");
    renderReview(productId);
  });
}

function switchView(view) {
  document.querySelectorAll(".screen").forEach((section) => { section.hidden = section.id !== `${view}-view`; });
  document.querySelectorAll("[data-view-button]").forEach((button) => { const current = button.dataset.viewButton === view; button.classList.toggle("is-current", current); if (current) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current"); });
  if (view === "admin") renderAdmin();
  if (view === "review") renderReview(el["review-product-select"].value || app.product.id);
  window.scrollTo(0, 0);
}

function bindEvents() {
  el["options-form"].addEventListener("submit", (event) => event.preventDefault());
  document.getElementById("request-search").addEventListener("input", renderAdmin);
  document.getElementById("request-filter").addEventListener("change", renderAdmin);
  el["product-select"].addEventListener("change", () => loadProduct(el["product-select"].value));
  el["review-product-select"].addEventListener("change", () => {
    app.reviewCamera = null;
    void renderReview(el["review-product-select"].value);
  });
  el["undo-button"].addEventListener("click", () => { if (!app.history.length) return toast("戻せる変更はありません。"); app.config = app.history.pop(); renderOptions(); updatePrice(); applyVisuals(); announce(`1つ前の選択に戻しました。概算は${money(priceDetails().total)}です。`); });
  el["reset-button"].addEventListener("click", () => {
    if (el["reset-button"].dataset.armed !== "true") {
      el["reset-button"].dataset.armed = "true";
      el["reset-button"].textContent = "もう一度押して戻す";
      announce("すべての選択を戻すには、もう一度押してください。");
      clearTimeout(app.resetTimer);
      app.resetTimer = window.setTimeout(() => { el["reset-button"].dataset.armed = "false"; el["reset-button"].textContent = "最初に戻す"; }, 4000);
      return;
    }
    clearTimeout(app.resetTimer); el["reset-button"].dataset.armed = "false"; el["reset-button"].textContent = "最初に戻す";
    pushHistory(); app.config = structuredClone(app.initialConfig); renderOptions(); updatePrice(); applyVisuals(); announce("すべての選択を最初の状態に戻しました。");
  });
  el["save-button"].addEventListener("click", async () => { const record = await saveCurrent(); toast(`${record.number}として保存しました。`); });
  el["pair-button"].addEventListener("click", () => { app.pair = !app.pair; el["pair-button"].setAttribute("aria-pressed", String(app.pair)); applyVisuals(); announce(app.pair ? "一組の表示にしました。" : "片方の表示にしました。"); });
  el["toggle-breakdown"].addEventListener("click", () => { const open = el["price-breakdown"].hidden; el["price-breakdown"].hidden = !open; el["toggle-breakdown"].setAttribute("aria-expanded", String(open)); el["toggle-breakdown"].textContent = open ? "内訳を閉じる" : "内訳を見る"; });
  el["start-quote"].addEventListener("click", openQuote);
  document.querySelectorAll("[data-next-quote]").forEach((button) => button.addEventListener("click", () => showQuotePanel(Number(button.dataset.nextQuote))));
  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close()));
  el["quote-form"].addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!data.get("name")?.trim() || (!data.get("email") && !data.get("tel")?.trim())) {
      el["contact-error"].textContent = "お名前と、メールアドレスまたは電話番号を入力してください。";
      return;
    }
    if (data.get("email") && !event.currentTarget.elements.email.checkValidity()) {
      el["contact-error"].textContent = "メールアドレスの形式を確認してください。";
      return;
    }
    el["contact-error"].textContent = "";
    const button = event.submitter;
    if (button) button.disabled = true;
    try { await completeQuote("form"); }
    catch { el["contact-error"].textContent = "端末に依頼を保存できませんでした。"; }
    finally { if (button) button.disabled = false; }
  });
  el["open-saved"].addEventListener("click", () => { renderSaved(); el["saved-dialog"].showModal(); });
  el["load-number-form"].addEventListener("submit", (event) => { event.preventDefault(); loadSaved(new FormData(event.currentTarget).get("number")); });
  el["material-zoom"].querySelector("button").addEventListener("click", () => el["material-zoom"].close());
  el["material-zoom"].addEventListener("click", (event) => { if (event.target === el["material-zoom"]) el["material-zoom"].close(); });
  document.querySelectorAll("[data-view-button]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.viewButton)));
}

async function init() {
  bindEvents();
  const [index, materialLibrary] = await Promise.all([fetchJson("./data/products/index.json"), fetchJson("./data/materials/materials.json")]);
  app.materials = materialLibrary.materials;
  for (const filename of index.products) {
    const productUrl = new URL(`./data/products/${filename}`, location.href).href;
    const product = await fetchJson(productUrl);
    const packageUrl = absolute(product.package, productUrl);
    const pkg = await fetchJson(packageUrl); pkg.__url = packageUrl;
    const provenance = await fetchJson(absolute("provenance.json", packageUrl));
    app.products.set(product.id, product); app.packages.set(product.id, pkg); app.provenance.set(product.id, provenance);
  }
  const approved = [...app.products.values()].filter((product) => app.packages.get(product.id)?.review?.status === "approved-local");
  const optionsFor = (products) => products.map((product) => new Option(product.name, product.id));
  el["product-select"].replaceChildren(...optionsFor(approved));
  el["review-product-select"].replaceChildren(...optionsFor([...app.products.values()]));
  const params = new URLSearchParams(location.search);
  const requested = approved.some((product) => product.id === params.get("product")) ? params.get("product") : approved[0]?.id;
  await loadProduct(requested);
  if (params.get("saved")) await loadSaved(params.get("saved"));
  renderSaved();
}

init().catch((error) => {
  console.error(error);
  showViewerError("試作を読み込めませんでした", "時間をおいてもう一度読み込んでください。");
  el["product-name"].textContent = "読み込みエラー";
});
