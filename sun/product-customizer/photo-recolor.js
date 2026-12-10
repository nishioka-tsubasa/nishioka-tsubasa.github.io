const imageCache = new Map();
const rasterCache = new Map();

export function loadPhoto(url) {
  if (!imageCache.has(url)) {
    const image = new Image();
    image.src = url;
    imageCache.set(url, image.decode().then(() => image).catch((error) => {
      imageCache.delete(url);
      throw error;
    }));
  }
  return imageCache.get(url);
}

function raster(url, width, height, feather = 0) {
  const key = `${url}:${width}x${height}:${feather}`;
  if (!rasterCache.has(key)) {
    rasterCache.set(key, loadPhoto(url).then((image) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (feather) context.filter = `blur(${feather * width / image.naturalWidth}px)`;
      context.drawImage(image, 0, 0, width, height);
      return context.getImageData(0, 0, width, height).data;
    }).catch((error) => {
      rasterCache.delete(key);
      throw error;
    }));
  }
  return rasterCache.get(key);
}

function luminance(pixels, offset) {
  return .2126 * pixels[offset] + .7152 * pixels[offset + 1] + .0722 * pixels[offset + 2];
}

function coverageMask(pixels, width, height, mode, inset, feather) {
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    const offset = i * 4;
    alpha[i] = pixels[offset + 3] * (mode === "luminance" ? luminance(pixels, offset) / 255 : 1);
  }
  if (!inset) return alpha;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const image = context.createImageData(width, height);
  for (let i = 0; i < alpha.length; i++) {
    const x = i % width;
    const y = Math.floor(i / width);
    if (!alpha[i] || x < inset || x >= width - inset || y < inset || y >= height - inset) continue;
    image.data[i * 4 + 3] = Math.min(
      alpha[i], alpha[i - inset], alpha[i + inset], alpha[i - inset * width], alpha[i + inset * width]
    );
  }
  context.putImageData(image, 0, 0);
  context.filter = `blur(${feather}px)`;
  context.globalCompositeOperation = "copy";
  context.drawImage(canvas, 0, 0);
  const softened = context.getImageData(0, 0, width, height).data;
  for (let i = 0; i < alpha.length; i++) alpha[i] = softened[i * 4 + 3];
  return alpha;
}

function leatherCoverage(source, offset, lightness, protection, width, height) {
  if (!protection) return 1;
  const ramp = (value, low, high) => {
    const blend = Math.min(1, Math.max(0, (value - low) / (high - low)));
    return blend * blend * (3 - 2 * blend);
  };
  const chroma = source[offset] - source[offset + 2];
  const redness = (source[offset] - source[offset + 1]) / Math.max(1, source[offset]);
  const coverage = ramp(chroma, ...protection.chroma) * ramp(lightness, ...protection.lightness);
  if (!protection.seam) return coverage;
  const { bounds: [left, top, right, bottom], range, redLeather } = protection.seam;
  const x = (offset / 4 % width) / width;
  const y = Math.floor(offset / 4 / width) / height;
  const area = ramp(x, left, left + .012) * (1 - ramp(x, right - .012, right))
    * ramp(y, top, top + .012) * (1 - ramp(y, bottom - .012, bottom));
  const seam = ramp(redness, ...range);
  return coverage * (1 - area * (redLeather ? 1 - seam : seam));
}

function toneTable(color, tone = {}) {
  const value = Number.parseInt(color.slice(1), 16);
  const rgb = [value >> 16, (value >> 8) & 255, value & 255];
  const { midpoint = 128, shadow = .42, highlight = .34, knee = 42 } = tone;
  return Array.from({ length: 256 }, (_, lightness) => {
    const relief = lightness - midpoint;
    const curved = relief <= 0 ? relief * shadow : relief * highlight / (1 + relief / knee);
    return rgb.map((channel) => Math.max(0, Math.min(255, channel + curved)));
  });
}

// A single photo cannot yield a measured specular layer. Estimate the reflection
// from bright pixels whose channel balance shifts toward the light source.
function reflectedLight(source, offset, lightness, gloss) {
  if (!gloss) return 0;
  const red = source[offset], green = source[offset + 1], blue = source[offset + 2];
  const neutralShift = Math.max(0, blue - (green * .93 - 35));
  const warmPeak = Math.max(0, red - green) * .24;
  const bright = Math.max(0, lightness - gloss.start);
  return Math.min(bright, bright * .62 + Math.max(0, neutralShift - warmPeak) * .24);
}

export async function paintPhoto(url, changes, maximumWidth = Infinity) {
  const base = await loadPhoto(url);
  const width = Math.min(base.naturalWidth, maximumWidth);
  const height = Math.round(base.naturalHeight * width / base.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!changes.length) {
    context.drawImage(base, 0, 0, width, height);
    return canvas;
  }
  const [source, ...masks] = await Promise.all([
    raster(url, width, height),
    ...changes.map((change) => raster(change.url, width, height, change.inset ? 0 : change.feather))
  ]);
  const maskScale = width / base.naturalWidth;
  const exclusions = await Promise.all(changes.map((change) => {
    return change.exclude ? raster(change.exclude, width, height, .7) : null;
  }));
  const frame = new ImageData(new Uint8ClampedArray(source), width, height);
  for (const [index, change] of changes.entries()) {
    const mask = coverageMask(
      masks[index], width, height, change.mode, Math.round((change.inset || 0) * maskScale),
      (change.feather || 0) * maskScale
    );
    const exclude = exclusions[index];
    const table = toneTable(change.color, { midpoint: change.midpoint, ...change.tone });
    const gloss = change.gloss;
    for (let offset = 0; offset < source.length; offset += 4) {
      const maskAlpha = mask[offset / 4] / 255;
      if (!maskAlpha) continue;
      const lightness = luminance(source, offset);
      // Use the traced cord corridor only where the source is dark or nearly
      // neutral; nearby gold leather still gets color if the trace is wider.
      const chroma = source[offset] - source[offset + 2];
      const leather = Math.max(0, Math.min(1, (chroma - 18) / 42)) * Math.max(0, Math.min(1, (lightness - 55) / 55));
      const cord = exclude ? exclude[offset + 3] / 255 * (1 - leather) : 0;
      const alpha = maskAlpha * (1 - cord) * leatherCoverage(source, offset, lightness, change.protection, width, height);
      // Neutralize warm spill on the cord edge without changing its luminance.
      const fringe = maskAlpha * cord * .68
        * Math.max(0, Math.min(1, (chroma - 18) / 24))
        * Math.max(0, Math.min(1, (132 - lightness) / 52));
      if (!alpha && !fringe) continue;
      const reflection = reflectedLight(source, offset, lightness, gloss);
      const diffuse = table[Math.max(0, Math.round(lightness - reflection * .85))];
      const shine = reflection * (change.tone?.glossGain ?? gloss?.gain ?? 0);
      for (let channel = 0; channel < 3; channel++) {
        const pixel = offset + channel;
        const rgb = diffuse[channel] + shine * (1 - diffuse[channel] / 300);
        const current = frame.data[pixel];
        frame.data[pixel] = current + (rgb - current) * alpha + (lightness - current) * fringe;
      }
    }
  }
  context.putImageData(frame, 0, 0);
  return canvas;
}
