import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Crisp 16x16 pixel-art craft grain with subtle inner edge bevels.
 * Multiplied by per-instance material colors and per-face vertex shading.
 */
export function createVoxelTexture(): THREE.CanvasTexture {
  const size = 16;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Base neutral bright tone with subtle organic pixel speckle
      const n = hash2(x + 11, y + 29);
      let v = 238 + Math.round((n - 0.5) * 20);

      // Subtle tactile pixel-art border framing
      const onTop = y === 0;
      const onLeft = x === 0;
      const onBottom = y === size - 1;
      const onRight = x === size - 1;

      if (onTop || onLeft) {
        v += 9;
      }
      if (onBottom || onRight) {
        v -= 13;
      }
      if ((onTop || onBottom) && (onLeft || onRight)) {
        v -= 6;
      }

      // A few tiny micro-details inside the tile
      const detail = hash2(x * 3 + 7, y * 5 + 3);
      if (detail > 0.9) {
        v -= 10;
      } else if (detail < 0.08) {
        v += 7;
      }

      v = Math.max(195, Math.min(255, v));
      const i = (y * size + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Warm layered walnut wood grain for the diorama plinth.
 */
export function createWalnutTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const data = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      // Layered horizontal grain waves with subtle cathedral figure
      const warp =
        Math.sin(u * Math.PI * 2 + Math.sin(v * Math.PI * 3) * 0.7) * 0.12 +
        Math.sin(u * Math.PI * 6 + v * 4.0) * 0.03;
      const ring = Math.sin((v * 26 + warp * 14) * Math.PI);
      const grain = 0.5 + 0.5 * ring;
      const pore = hash2(x, Math.floor(y * 0.5)) * 0.14;
      const streak = Math.sin(v * 95 + u * 5) * 0.05;

      const t = Math.max(0, Math.min(1, grain * 0.65 + 0.25 + streak - pore));

      // Warm walnut palette: deep espresso heartwood (#3a2214) to satin honey-walnut (#6f472b)
      const r = Math.round(58 + t * 56);
      const g = Math.round(35 + t * 37);
      const b = Math.round(21 + t * 23);

      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Fine brushed satin brass texture for trim rails, corner clasps, and nameplate.
 */
export function createBrassTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const rowShift = (hash2(13, y) - 0.5) * 14;
    for (let x = 0; x < size; x++) {
      const fine = (hash2(x, y) - 0.5) * 7;
      const sheen = Math.sin((x / size) * Math.PI * 2) * 5;
      const d = rowShift + fine + sheen;

      const r = Math.max(0, Math.min(255, Math.round(196 + d)));
      const g = Math.max(0, Math.min(255, Math.round(166 + d * 0.85)));
      const b = Math.max(0, Math.min(255, Math.round(108 + d * 0.65)));

      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft grounded contact shadow placed underneath the walnut plinth.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Normalized [-1, 1]
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;

      // Signed distance to a rounded square matching the plinth footprint
      const half = 0.64;
      const radius = 0.08;
      const dx = Math.max(Math.abs(nx) - (half - radius), 0);
      const dy = Math.max(Math.abs(ny) - (half - radius), 0);
      const dist = Math.hypot(dx, dy) - radius;

      // Soft ambient occlusion falloff
      let alpha = 0;
      if (dist <= 0) {
        alpha = 0.42;
      } else {
        const t = Math.max(0, 1 - dist / 0.34);
        alpha = 0.42 * t * t * (3 - 2 * t);
      }

      const i = (y * size + x) * 4;
      // Warm-charcoal sage-harmonized shadow tint
      data[i] = 44;
      data[i + 1] = 48;
      data[i + 2] = 40;
      data[i + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Delicate inner glass mist / condensation texture modulated by humidity.
 */
export function createCondensationTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    // v = 0 at top, 1 at bottom
    const v = y / (size - 1);
    const band = Math.pow(Math.max(0, v - 0.18) / 0.82, 1.45);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const edge = Math.pow(Math.abs(u - 0.5) * 2, 2.2) * 0.45 + 0.55;
      const droplet = hash2(x, y) > 0.72 ? 1.0 : 0.35;
      const alpha = Math.min(1, band * edge * droplet * 0.55);

      const i = (y * size + x) * 4;
      data[i] = 228;
      data[i + 1] = 242;
      data[i + 2] = 235;
      data[i + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
