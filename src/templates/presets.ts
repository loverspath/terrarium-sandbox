import { World } from '../core/world';
import { Mat } from '../materials/registry';
import { spawnAgent, type Species } from '../agents/fauna';



interface HeightMap {
  sx: number;
  sz: number;
  data: Int16Array;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clampByte(v: number): number {
  return clamp(Math.round(v), 0, 255);
}

function hash2D(x: number, z: number, seed: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);

  const a = hash2D(xi, zi, seed);
  const b = hash2D(xi + 1, zi, seed);
  const c = hash2D(xi, zi + 1, seed);
  const d = hash2D(xi + 1, zi + 1, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(u: number, v: number, seed: number): number {
  return (
    valueNoise2D(u * 3.1, v * 3.1, seed) * 0.58 +
    valueNoise2D(u * 6.7 + 11.3, v * 6.7 + 4.9, seed + 17) * 0.28 +
    valueNoise2D(u * 13.4 + 23.1, v * 13.4 + 19.7, seed + 53) * 0.14
  );
}

function createHeightMap(sx: number, sz: number): HeightMap {
  return { sx, sz, data: new Int16Array(sx * sz) };
}

function getHeight(hm: HeightMap, x: number, z: number): number {
  const cx = clamp(Math.round(x), 0, hm.sx - 1);
  const cz = clamp(Math.round(z), 0, hm.sz - 1);
  return hm.data[cx + hm.sx * cz];
}

function setHeight(hm: HeightMap, x: number, z: number, h: number): void {
  if (x >= 0 && x < hm.sx && z >= 0 && z < hm.sz) {
    hm.data[x + hm.sx * z] = h;
  }
}

function put(
  world: World,
  x: number,
  y: number,
  z: number,
  mat: Mat,
  moisture = 0,
  nutrients = 0,
  meta = 0
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iz = Math.round(z);
  if (!world.inside(ix, iy, iz)) return;
  world.set(ix, iy, iz, mat, clampByte(moisture), clampByte(nutrients), clampByte(meta));
}

function putIfAir(
  world: World,
  x: number,
  y: number,
  z: number,
  mat: Mat,
  moisture = 0,
  nutrients = 0,
  meta = 0
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iz = Math.round(z);
  if (!world.inside(ix, iy, iz)) return;
  if (world.get(ix, iy, iz) === Mat.Air) {
    world.set(ix, iy, iz, mat, clampByte(moisture), clampByte(nutrients), clampByte(meta));
  }
}

function findSurfaceY(world: World, x: number, z: number): number {
  const ix = clamp(Math.round(x), 0, world.sx - 1);
  const iz = clamp(Math.round(z), 0, world.sz - 1);
  for (let y = world.sy - 1; y >= 0; y--) {
    const m = world.get(ix, y, iz);
    if (m !== Mat.Air) return y;
  }
  return 0;
}

function findGroundY(world: World, x: number, z: number): number {
  const ix = clamp(Math.round(x), 0, world.sx - 1);
  const iz = clamp(Math.round(z), 0, world.sz - 1);
  for (let y = world.sy - 1; y >= 0; y--) {
    const m = world.get(ix, y, iz);
    if (
      m === Mat.Soil ||
      m === Mat.Moss ||
      m === Mat.Gravel ||
      m === Mat.Stone ||
      m === Mat.Mycelium ||
      m === Mat.OrganicMatter
    ) {
      return y;
    }
  }
  return 0;
}

function findFloorY(world: World, x: number, z: number): number {
  const ix = clamp(Math.round(x), 0, world.sx - 1);
  const iz = clamp(Math.round(z), 0, world.sz - 1);
  for (let y = 1; y < world.sy; y++) {
    if (world.get(ix, y, iz) === Mat.Air) {
      return y - 1;
    }
  }
  return Math.max(0, world.sy - 2);
}

function placeFacetedBoulder(
  world: World,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  tiltX: number,
  tiltZ: number,
  mossyTop: boolean,
  seed: number
): void {
  const minX = Math.max(0, Math.floor(cx - rx - 1));
  const maxX = Math.min(world.sx - 1, Math.ceil(cx + rx + 1));
  const minY = Math.max(1, Math.floor(cy - ry));
  const maxY = Math.min(world.sy - 2, Math.ceil(cy + ry + 1));
  const minZ = Math.max(0, Math.floor(cz - rz - 1));
  const maxZ = Math.min(world.sz - 1, Math.ceil(cz + rz + 1));

  for (let y = minY; y <= maxY; y++) {
    const dy = (y - cy) / Math.max(0.75, ry);
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = (x - cx + (y - cy) * tiltX) / Math.max(0.75, rx);
        const dz = (z - cz + (y - cy) * tiltZ) / Math.max(0.75, rz);

        // Blend Euclidean and octahedral metrics for crisp angular stone facets
        const euclid = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const facet = Math.abs(dx) + Math.abs(dy) * 0.92 + Math.abs(dz);
        const shape = euclid * 0.56 + facet * 0.36;
        const chisel = (hash2D(x * 3 + y, z * 3 - y, seed) - 0.5) * 0.14;

        if (shape + chisel <= 1.0) {
          const meta = Math.floor(hash2D(x + y, z - y, seed + 9) * 3);
          put(world, x, y, z, Mat.Stone, 45, 10, meta);
        }
      }
    }
  }

  if (mossyTop) {
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) {
        for (let y = maxY; y >= minY; y--) {
          if (world.get(x, y, z) === Mat.Stone) {
            const above = world.get(x, y + 1, z);
            if (above === Mat.Air && hash2D(x, z, seed + 31) > 0.36) {
              put(world, x, y + 1, z, Mat.Moss, 200, 125, 1);
            }
            break;
          }
        }
      }
    }
  }
}

function plantRootSystem(
  world: World,
  cx: number,
  groundY: number,
  cz: number,
  depth: number,
  spread: number,
  surfaceFlare: boolean,
  seed: number
): void {
  // Taproot straight down into moist soil
  for (let d = 0; d <= depth; d++) {
    const y = groundY - d;
    if (y >= 1 && world.inside(cx, y, cz)) {
      put(world, cx, y, cz, Mat.Root, 205, 175, d === 0 ? 1 : 0);
    }
  }

  // Radiating lateral roots and visible surface buttress roots
  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];

  for (let i = 0; i < dirs.length; i++) {
    const [dx, dz] = dirs[i];
    const rChance = hash2D(cx + dx * 5, cz + dz * 5, seed + i * 13);
    if (i >= 4 && rChance < 0.35) continue;

    const len = Math.max(1, Math.round(spread * (0.65 + rChance * 0.45)));
    for (let step = 1; step <= len; step++) {
      const rx = Math.round(cx + dx * step);
      const rz = Math.round(cz + dz * step);
      if (!world.inside(rx, 1, rz)) continue;

      const localGround = findGroundY(world, rx, rz);
      const targetMat = world.get(rx, localGround, rz);
      if (targetMat === Mat.Water || targetMat === Mat.Stone) continue;

      if (surfaceFlare && step === 1) {
        // Visible buttress root hugging the trunk base
        putIfAir(world, rx, localGround + 1, rz, Mat.Root, 190, 165, 1);
        put(world, rx, localGround, rz, Mat.Root, 205, 175, 1);
      } else {
        const yOff = step >= len ? -1 : 0;
        const ry = clamp(localGround + yOff, 1, world.sy - 2);
        put(world, rx, ry, rz, Mat.Root, 205, 175, 0);
      }

      // Ensure rich hydrated soil directly underneath each root voxel
      if (localGround - 1 >= 1) {
        const below = world.get(rx, localGround - 1, rz);
        if (below === Mat.Air || below === Mat.Gravel) {
          put(world, rx, localGround - 1, rz, Mat.Soil, 195, 195, 0);
        }
      }
    }
  }
}

function buildBrackenFern(
  world: World,
  cx: number,
  cz: number,
  frondLen: number,
  frondCount: number,
  archHeight: number,
  angleOffset: number,
  seed: number
): void {
  const ix = clamp(Math.round(cx), 1, world.sx - 2);
  const iz = clamp(Math.round(cz), 1, world.sz - 2);
  const baseY = findGroundY(world, ix, iz);
  const baseMat = world.get(ix, baseY, iz);
  if (baseMat === Mat.Water || baseMat === Mat.Stone || baseY >= world.sy - 4) return;

  // Ensure moist fertile soil pocket & anchor roots
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const sx = ix + dx;
      const sz = iz + dz;
      if (!world.inside(sx, baseY, sz)) continue;
      if (world.get(sx, baseY, sz) === Mat.Soil) {
        put(world, sx, baseY, sz, Mat.Soil, 205, 205, 0);
      }
    }
  }
  plantRootSystem(world, ix, baseY, iz, 2, Math.max(1, Math.round(frondLen * 0.45)), false, seed);

  // Central rosette crown
  put(world, ix, baseY + 1, iz, Mat.Stem, 190, 160, 1);
  if (archHeight >= 2.2) {
    putIfAir(world, ix, baseY + 2, iz, Mat.Stem, 185, 155, 1);
  }

  for (let f = 0; f < frondCount; f++) {
    const jitter = (hash2D(ix + f * 7, iz - f * 5, seed) - 0.5) * 0.28;
    const angle = angleOffset + (f / frondCount) * Math.PI * 2 + jitter;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const perpX = -dirZ;
    const perpZ = dirX;

    const len = Math.max(2, Math.round(frondLen * (0.85 + hash2D(f, ix, seed + 7) * 0.3)));
    const peak = archHeight * (0.85 + hash2D(iz, f, seed + 19) * 0.3);

    const steps = len * 2;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps; // 0 -> 1 along frond
      const r = t * len;
      // Graceful parabolic arch: rises briskly, flattens, then gently droops at tip
      const h = Math.sin(t * Math.PI * 0.88) * peak + (1 - t) * 0.7 - t * t * 0.45;

      const fx = Math.round(ix + dirX * r);
      const fz = Math.round(iz + dirZ * r);
      const fy = Math.round(baseY + 1 + h);

      if (!world.inside(fx, fy, fz)) continue;

      const isRachisBase = t < 0.28 && len >= 4;
      const mat = isRachisBase ? Mat.Stem : Mat.Leaf;
      putIfAir(world, fx, fy, fz, mat, 185, 155, t > 0.7 ? 2 : 1);

      // Paired lateral pinnae (leaflets) along the middle of the frond for bracken silhouette
      if (t >= 0.3 && t <= 0.78 && s % 2 === 0) {
        const wingWidth = t < 0.58 && len >= 4 ? 1.15 : 0.85;
        const lx1 = Math.round(fx + perpX * wingWidth);
        const lz1 = Math.round(fz + perpZ * wingWidth);
        const lx2 = Math.round(fx - perpX * wingWidth);
        const lz2 = Math.round(fz - perpZ * wingWidth);
        putIfAir(world, lx1, fy, lz1, Mat.Leaf, 180, 150, 2);
        putIfAir(world, lx2, fy, lz2, Mat.Leaf, 180, 150, 2);
      }
    }
  }
}

function buildMiniatureTree(
  world: World,
  cx: number,
  cz: number,
  trunkHeight: number,
  canopyScale: number,
  seed: number
): void {
  const ix = clamp(Math.round(cx), 2, world.sx - 3);
  const iz = clamp(Math.round(cz), 2, world.sz - 3);
  const baseY = findGroundY(world, ix, iz);
  if (baseY >= world.sy - 5) return;

  // Deep hydrated soil mound beneath tree
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dz * dz > 5) continue;
      const sx = ix + dx;
      const sz = iz + dz;
      if (!world.inside(sx, baseY, sz)) continue;
      if (world.get(sx, baseY, sz) === Mat.Soil) {
        put(world, sx, baseY, sz, Mat.Soil, 200, 210, 0);
      }
    }
  }

  // Prominent buttress roots visible on the surface and plunging deep into soil
  plantRootSystem(
    world,
    ix,
    baseY,
    iz,
    Math.min(4, Math.max(2, baseY - 1)),
    Math.max(2, Math.round(canopyScale * 1.1)),
    true,
    seed
  );

  // Gently curving gnarled trunk leaning slightly toward front-right light
  let tx = ix;
  let tz = iz;
  const topY = Math.min(world.sy - 3, baseY + trunkHeight);

  for (let y = baseY + 1; y <= topY; y++) {
    const t = (y - baseY) / Math.max(1, trunkHeight);
    tx = Math.round(ix + Math.sin(t * Math.PI * 0.7) * (canopyScale * 0.45));
    tz = Math.round(iz + t * (canopyScale * 0.35));
    put(world, tx, y, tz, Mat.Stem, 185, 160, 0);
    // Thicker base for strong silhouette
    if (y <= baseY + 2) {
      put(world, tx - 1, y, tz, Mat.Stem, 185, 160, 0);
      if (y === baseY + 1) {
        put(world, tx, y, tz + 1, Mat.Stem, 185, 160, 0);
      }
    }
  }

  // Sculpted asymmetric bonsai-style branches + tiered foliage pads
  interface BranchSpec {
    startFrac: number;
    dx: number;
    dy: number;
    dz: number;
    padRx: number;
    padRy: number;
    padRz: number;
  }

  const branches: BranchSpec[] = [
    {
      startFrac: 0.58,
      dx: -1.1 * canopyScale,
      dy: 0.45 * canopyScale,
      dz: 0.75 * canopyScale,
      padRx: 1.45 * canopyScale,
      padRy: 0.72 * canopyScale,
      padRz: 1.25 * canopyScale,
    },
    {
      startFrac: 0.74,
      dx: 1.15 * canopyScale,
      dy: 0.55 * canopyScale,
      dz: -0.65 * canopyScale,
      padRx: 1.4 * canopyScale,
      padRy: 0.7 * canopyScale,
      padRz: 1.2 * canopyScale,
    },
    {
      startFrac: 0.82,
      dx: 0.8 * canopyScale,
      dy: 0.65 * canopyScale,
      dz: 0.95 * canopyScale,
      padRx: 1.3 * canopyScale,
      padRy: 0.65 * canopyScale,
      padRz: 1.25 * canopyScale,
    },
    {
      startFrac: 1.0,
      dx: 0.1 * canopyScale,
      dy: 0.55 * canopyScale,
      dz: -0.1 * canopyScale,
      padRx: 1.6 * canopyScale,
      padRy: 0.85 * canopyScale,
      padRz: 1.5 * canopyScale,
    },
  ];

  for (let b = 0; b < branches.length; b++) {
    const br = branches[b];
    const sy0 = Math.round(baseY + Math.max(2, trunkHeight * br.startFrac));
    const t0 = (sy0 - baseY) / Math.max(1, trunkHeight);
    const bx0 = Math.round(ix + Math.sin(t0 * Math.PI * 0.7) * (canopyScale * 0.45));
    const bz0 = Math.round(iz + t0 * (canopyScale * 0.35));

    const steps = Math.max(2, Math.ceil(Math.hypot(br.dx, br.dy, br.dz) * 1.5));
    let ex = bx0;
    let ey = sy0;
    let ez = bz0;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      ex = Math.round(bx0 + br.dx * f);
      ey = Math.round(sy0 + br.dy * f);
      ez = Math.round(bz0 + br.dz * f);
      if (world.inside(ex, ey, ez)) {
        put(world, ex, ey, ez, Mat.Stem, 180, 155, 1);
      }
    }

    // Tiered flattened foliage pad with natural feathered edges
    const rx = Math.max(1.2, br.padRx);
    const ry = Math.max(0.9, br.padRy);
    const rz = Math.max(1.2, br.padRz);
    for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
      for (let dz = -Math.ceil(rz); dz <= Math.ceil(rz); dz++) {
        for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx++) {
          const nx = dx / rx;
          const ny = (dy - 0.15) / ry;
          const nz = dz / rz;
          const dist = nx * nx + ny * ny * 1.25 + nz * nz;
          const n = hash2D(ex + dx * 3, ez + dz * 3 + dy * 7, seed + b * 29);
          // Flat underside, domed feathery top
          if (dy < 0 && dist > 0.65) continue;
          if (dist + (n - 0.5) * 0.28 <= 1.0) {
            const px = ex + dx;
            const py = ey + dy;
            const pz = ez + dz;
            if (world.inside(px, py, pz) && world.get(px, py, pz) === Mat.Air) {
              put(world, px, py, pz, Mat.Leaf, 175, 150, dy >= 0 ? 1 : 0);
            }
          }
        }
      }
    }
  }
}

function buildMushroom(
  world: World,
  cx: number,
  cz: number,
  stemHeight: number,
  capRadius: number,
  leanX: number,
  leanZ: number,
  seed: number,
  startYOverride?: number
): void {
  const ix = clamp(Math.round(cx), 1, world.sx - 2);
  const iz = clamp(Math.round(cz), 1, world.sz - 2);
  const baseY = startYOverride !== undefined ? startYOverride : findGroundY(world, ix, iz);
  if (baseY <= 0 || baseY >= world.sy - 2) return;

  // Establish mycelium bed beneath the stalk
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dz) > 1) continue;
      const mx = ix + dx;
      const mz = iz + dz;
      if (!world.inside(mx, baseY, mz)) continue;
      const m = world.get(mx, baseY, mz);
      if (m === Mat.Soil || m === Mat.Moss || m === Mat.OrganicMatter) {
        put(world, mx, baseY, mz, Mat.Mycelium, 225, 215, 1);
      }
    }
  }

  const h = Math.max(1, Math.min(stemHeight, world.sy - baseY - 2));
  let topX = ix;
  let topY = baseY + h;
  let topZ = iz;

  for (let step = 1; step <= h; step++) {
    const t = step / Math.max(1, h);
    topX = Math.round(ix + leanX * t * t);
    topZ = Math.round(iz + leanZ * t * t);
    topY = baseY + step;
    if (world.inside(topX, topY, topZ)) {
      put(world, topX, topY, topZ, Mat.Mycelium, 210, 170, 2);
    }
  }

  // Distinct mushroom cap using Mat.Mushroom
  if (capRadius <= 0.7) {
    put(world, topX, Math.min(world.sy - 1, topY + 1), topZ, Mat.Mushroom, 215, 175, 1);
    return;
  }

  const r = capRadius;
  const capHeight = Math.max(1, Math.round(r * 0.65));
  const rCeil = Math.ceil(r);

  for (let dy = 0; dy <= capHeight; dy++) {
    // Taper radius as we rise to form a classic umbrella/bell dome
    const layerFrac = dy / Math.max(1, capHeight);
    const layerR = r * Math.cos(layerFrac * Math.PI * 0.44);
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const dist = Math.hypot(dx, dz);
        const edgeJitter = (hash2D(topX + dx * 5, topZ + dz * 5, seed + dy * 17) - 0.5) * 0.22;
        if (dist <= layerR + 0.25 + edgeJitter) {
          // Hollow out inner underside slightly on wide caps so stem silhouette shows
          if (dy === 0 && r >= 2.1 && dist < r * 0.45 && (dx !== 0 || dz !== 0)) {
            continue;
          }
          const px = topX + dx;
          const py = topY + dy;
          const pz = topZ + dz;
          if (world.inside(px, py, pz)) {
            put(world, px, py, pz, Mat.Mushroom, 220, 180, dy === capHeight ? 2 : 1);
          }
        }
      }
    }
  }

  // Slight drooping rim on broad caps for extra silhouette character
  if (r >= 2.0 && topY - 1 > baseY) {
    for (let dz = -rCeil; dz <= rCeil; dz++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        const dist = Math.hypot(dx, dz);
        if (dist >= r - 0.55 && dist <= r + 0.25) {
          const px = topX + dx;
          const py = topY - 1;
          const pz = topZ + dz;
          if (
            world.inside(px, py, pz) &&
            world.get(px, py, pz) === Mat.Air &&
            hash2D(px, pz, seed + 41) > 0.3
          ) {
            put(world, px, py, pz, Mat.Mushroom, 215, 175, 1);
          }
        }
      }
    }
  }
}

function spawnOnSurface(
  world: World,
  kind: Species,
  u: number,
  v: number,
  useFloor = false,
  preferred?: ReadonlyArray<Mat>
): boolean {
  const baseX = clamp(Math.round(world.sx * u), 1, Math.max(1, world.sx - 2));
  const baseZ = clamp(Math.round(world.sz * v), 1, Math.max(1, world.sz - 2));

  const tryPlace = (onlyPreferred: boolean, maxR: number): boolean => {
    for (let r = 0; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const ix = clamp(baseX + dx, 1, Math.max(1, world.sx - 2));
          const iz = clamp(baseZ + dz, 1, Math.max(1, world.sz - 2));
          const gy = useFloor ? findFloorY(world, ix, iz) : findGroundY(world, ix, iz);
          const gm = world.get(ix, gy, iz);
          if (gm === Mat.Water || gm === Mat.Air) continue;
          if (onlyPreferred && preferred && !preferred.includes(gm)) continue;
          if (gy + 1 < world.sy && world.get(ix, gy + 1, iz) === Mat.Air) {
            return spawnAgent(world, kind, ix, gy + 1, iz);
          }
        }
      }
    }
    return false;
  };

  if (preferred && preferred.length > 0 && tryPlace(true, 3)) {
    return true;
  }
  return tryPlace(false, 4);
}

function spawnOnFoliage(world: World, kind: Species, u: number, v: number): boolean {
  const baseX = clamp(Math.round(world.sx * u), 1, Math.max(1, world.sx - 2));
  const baseZ = clamp(Math.round(world.sz * v), 1, Math.max(1, world.sz - 2));

  for (let r = 0; r <= 4; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const ix = clamp(baseX + dx, 1, Math.max(1, world.sx - 2));
        const iz = clamp(baseZ + dz, 1, Math.max(1, world.sz - 2));
        for (let y = world.sy - 2; y >= 1; y--) {
          const m = world.get(ix, y, iz);
          if ((m === Mat.Leaf || m === Mat.Stem) && world.get(ix, y + 1, iz) === Mat.Air) {
            return spawnAgent(world, kind, ix, y + 1, iz);
          }
        }
      }
    }
  }
  return spawnOnSurface(world, kind, u, v, false, [Mat.Moss, Mat.Soil, Mat.OrganicMatter]);
}

function spawnInSoil(world: World, u: number, v: number, useFloor = false): boolean {
  const baseX = clamp(Math.round((world.sx - 1) * u), 0, world.sx - 1);
  const baseZ = clamp(Math.round(world.sz * v), 1, Math.max(1, world.sz - 2));

  for (let r = 0; r <= 2; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const wx = clamp(baseX + dx, 0, world.sx - 1);
        const wz = clamp(baseZ + dz, 1, Math.max(1, world.sz - 2));
        const gy = useFloor ? findFloorY(world, wx, wz) : findGroundY(world, wx, wz);
        for (let d = 1; d >= 0; d--) {
          const wy = clamp(gy - d, 1, Math.max(1, world.sy - 2));
          if (world.get(wx, wy, wz) === Mat.Soil) {
            return spawnAgent(world, 'earthworm', wx, wy, wz);
          }
        }
      }
    }
  }
  const gy = useFloor ? findFloorY(world, baseX, baseZ) : findGroundY(world, baseX, baseZ);
  const wy = clamp(gy - 1, 1, Math.max(1, world.sy - 2));
  return spawnAgent(world, 'earthworm', baseX, wy, baseZ);
}

function buildForest(sx: number, sy: number, sz: number): World {
  const seed = 104729;
  const world = new World(sx, sy, sz, seed);
  const scaleXZ = Math.min(sx, sz) / 32;
  const scaleY = sy / 24;

  // Bright, humid woodland microclimate
  world.atmosphere.humidity = 0.74;
  world.atmosphere.co2 = 0.0005;
  world.atmosphere.o2 = 0.21;
  world.atmosphere.lightCycle = 0.35;
  world.atmosphere.light = 0.85;

  const hm = createHeightMap(sx, sz);
  const waterY = clamp(Math.round(sy * 0.22), 2, Math.max(2, sy - 6));
  const pondDepth = Math.max(1, Math.min(waterY - 1, Math.round(2.4 * scaleY)));

  // 1. Sculpt sloped terrain + irregular turquoise pond basin at front/right
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;

      // Amphitheater slope: highest in back/left (low u, low-to-mid v), sloping down toward front/right
      const backLeftSlope = (1 - u) * 0.62 + (1 - v) * 0.38;
      const noise = fbm2D(u, v, seed);
      const terrace = Math.sin(u * Math.PI * 1.4 + v * 1.2) * 0.04;

      let hFloat =
        sy * (0.21 + backLeftSlope * 0.23 + (noise - 0.5) * 0.09 + terrace);

      // Irregular multi-lobe kidney pond at front/right (high u, mid-to-high v)
      const p1x = (u - 0.74) / 0.22;
      const p1z = (v - 0.62) / 0.24;
      const ang1 = Math.atan2(p1z, p1x);
      const wobble1 = 0.14 * Math.sin(ang1 * 3 + 0.6) + 0.08 * Math.cos(ang1 * 2 - 0.4);
      const d1 = Math.hypot(p1x, p1z) - wobble1;

      const p2x = (u - 0.61) / 0.16;
      const p2z = (v - 0.74) / 0.15;
      const d2 = Math.hypot(p2x, p2z);

      const pondDist = Math.min(d1, d2);
      if (pondDist < 1.0) {
        const carve = Math.pow(1 - pondDist, 0.72);
        const basinFloor = waterY - pondDepth;
        const target = waterY - carve * (pondDepth + 0.55);
        hFloat = Math.min(hFloat, Math.max(basinFloor, target));
      } else if (pondDist < 1.32) {
        // Gentle sloped bank around the pond
        const bankT = (pondDist - 1.0) / 0.32;
        const bankMax = waterY + 0.5 + bankT * (sy * 0.12);
        hFloat = Math.min(hFloat, bankMax);
      }

      const h = clamp(Math.round(hFloat), 1, Math.max(2, sy - 6));
      setHeight(hm, x, z, h);

      // Drainage gravel thickness at bottom
      const gravelTop = Math.max(0, Math.min(h - 1, Math.round(1.1 * scaleY + (noise > 0.62 ? 1 : 0))));

      for (let y = 0; y <= h; y++) {
        if (y <= gravelTop) {
          const pebble = y === 0 && hash2D(x, z, seed + 3) > 0.84;
          put(
            world,
            x,
            y,
            z,
            pebble ? Mat.Stone : Mat.Gravel,
            150 + (y === 0 ? 25 : 0),
            30,
            0
          );
        } else {
          // Moist, fertile soil; extra hydrated near the pond
          const nearWater = pondDist < 1.45 ? 38 : 0;
          const depthBonus = (h - y) * 6;
          const moisture = clampByte(130 + nearWater + depthBonus + 62 * fbm2D(u, v, seed + 18));
          const nutrients = clampByte(178 + (y === h ? 24 : 0));
          put(world, x, y, z, Mat.Soil, moisture, nutrients, 0);
        }
      }

      // Line pond bed with gravel and fill basin with turquoise Water
      if (h < waterY) {
        put(world, x, h, z, Mat.Gravel, 240, 45, 1);
        for (let y = h + 1; y <= waterY; y++) {
          put(world, x, y, z, Mat.Water, 255, 55, 0);
        }
      } else if (pondDist < 1.12 && h === waterY && hash2D(x, z, seed + 11) > 0.45) {
        // Pebbly gravel shore accents
        put(world, x, h, z, Mat.Gravel, 215, 45, 0);
      }
    }
  }

  // 2. Grouped faceted boulders (back-right rocky shoulder + mid-left mossy anchor + pond accent)
  const b1x = Math.round(sx * 0.52);
  const b1z = Math.round(sz * 0.22);
  const b1y = getHeight(hm, b1x, b1z);
  placeFacetedBoulder(
    world,
    b1x,
    b1y + Math.round(1.2 * scaleY),
    b1z,
    Math.max(1.8, 3.1 * scaleXZ),
    Math.max(1.6, 2.7 * scaleY),
    Math.max(1.8, 2.6 * scaleXZ),
    0.18,
    -0.12,
    true,
    seed + 101
  );
  placeFacetedBoulder(
    world,
    b1x + Math.round(2.6 * scaleXZ),
    getHeight(hm, b1x + Math.round(2.6 * scaleXZ), b1z + Math.round(1.2 * scaleXZ)) + Math.round(0.6 * scaleY),
    b1z + Math.round(1.2 * scaleXZ),
    Math.max(1.4, 2.1 * scaleXZ),
    Math.max(1.2, 1.8 * scaleY),
    Math.max(1.4, 2.0 * scaleXZ),
    -0.15,
    0.1,
    true,
    seed + 102
  );
  placeFacetedBoulder(
    world,
    b1x - Math.round(2.3 * scaleXZ),
    getHeight(hm, b1x - Math.round(2.3 * scaleXZ), b1z + Math.round(1.6 * scaleXZ)) + Math.round(0.4 * scaleY),
    b1z + Math.round(1.6 * scaleXZ),
    Math.max(1.2, 1.8 * scaleXZ),
    Math.max(1.0, 1.5 * scaleY),
    Math.max(1.2, 1.7 * scaleXZ),
    0.1,
    0.14,
    true,
    seed + 103
  );

  // Secondary mossy stone pair near pond left bank
  const b2x = Math.round(sx * 0.42);
  const b2z = Math.round(sz * 0.62);
  placeFacetedBoulder(
    world,
    b2x,
    getHeight(hm, b2x, b2z) + Math.round(0.4 * scaleY),
    b2z,
    Math.max(1.2, 1.9 * scaleXZ),
    Math.max(1.0, 1.4 * scaleY),
    Math.max(1.2, 1.7 * scaleXZ),
    -0.12,
    0.16,
    true,
    seed + 104
  );
  // Partially submerged pond stone for visual depth
  const b3x = Math.round(sx * 0.62);
  const b3z = Math.round(sz * 0.50);
  placeFacetedBoulder(
    world,
    b3x,
    waterY,
    b3z,
    Math.max(1.0, 1.4 * scaleXZ),
    Math.max(0.9, 1.1 * scaleY),
    Math.max(1.0, 1.3 * scaleXZ),
    0.1,
    -0.1,
    false,
    seed + 105
  );

  // 3. Emerald moss cushions across damp pond banks & terraced slopes
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;
      const syTop = findSurfaceY(world, x, z);
      const topMat = world.get(x, syTop, z);
      if (topMat !== Mat.Soil) continue;

      const patch = fbm2D(u * 1.9 + 3.1, v * 1.9 + 7.4, seed + 211);
      const nearPond =
        Math.hypot((u - 0.72) / 0.34, (v - 0.64) / 0.36) < 1.15;
      const threshold = nearPond ? 0.42 : 0.56;

      if (patch > threshold && syTop + 1 < world.sy) {
        put(world, x, syTop + 1, z, Mat.Moss, 210, 130, patch > 0.72 ? 2 : 1);
      }
    }
  }

  // 4. Hero miniature tree on back/left with visible buttress roots & tiered canopy
  buildMiniatureTree(
    world,
    Math.round(sx * 0.21),
    Math.round(sz * 0.23),
    clamp(Math.round(sy * 0.36), 4, Math.max(4, sy - 10)),
    Math.max(1.15, 2.15 * scaleXZ),
    seed + 301
  );

  // 5. Recognizably elegant leafy/bracken ferns of varied scales on back/left & mid-left
  buildBrackenFern(
    world,
    Math.round(sx * 0.17),
    Math.round(sz * 0.55),
    Math.max(3, Math.round(5.4 * scaleXZ)),
    6,
    Math.max(1.8, 2.9 * scaleY),
    0.25,
    seed + 401
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.34),
    Math.round(sz * 0.40),
    Math.max(2.5, Math.round(4.6 * scaleXZ)),
    5,
    Math.max(1.6, 2.5 * scaleY),
    0.9,
    seed + 402
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.28),
    Math.round(sz * 0.78),
    Math.max(2, Math.round(3.8 * scaleXZ)),
    5,
    Math.max(1.4, 2.0 * scaleY),
    1.45,
    seed + 403
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.74),
    Math.round(sz * 0.20),
    Math.max(2, Math.round(3.6 * scaleXZ)),
    4,
    Math.max(1.3, 1.9 * scaleY),
    2.1,
    seed + 404
  );

  // 6. OrganicMatter leaf litter nestled beneath tree, ferns, and boulders
  const litterSpots: Array<[number, number, number]> = [
    [0.24, 0.34, 2.2],
    [0.14, 0.42, 1.8],
    [0.37, 0.26, 1.9],
    [0.34, 0.53, 1.6],
    [0.48, 0.36, 1.5],
  ];
  for (let i = 0; i < litterSpots.length; i++) {
    const [lu, lv, lRad] = litterSpots[i];
    const lx = Math.round(sx * lu);
    const lz = Math.round(sz * lv);
    const r = Math.max(1, Math.round(lRad * scaleXZ));
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + 1) continue;
        const px = lx + dx;
        const pz = lz + dz;
        if (!world.inside(px, 1, pz)) continue;
        if (hash2D(px, pz, seed + 500 + i) < 0.42) continue;
        const gy = findGroundY(world, px, pz);
        const gm = world.get(px, gy, pz);
        if ((gm === Mat.Soil || gm === Mat.Moss) && world.get(px, gy + 1, pz) === Mat.Air) {
          put(world, px, gy + 1, pz, Mat.OrganicMatter, 185, 235, 1);
        }
      }
    }
  }

  // 7. Spawn balanced woodland fauna (decomposers, herbivores, and predators)
  const isopodCandidates: Array<[number, number]> = [
    [0.30, 0.48],
    [0.44, 0.46],
    [0.26, 0.68],
    [0.52, 0.40],
  ];
  const isopodCount = Math.max(2, Math.min(isopodCandidates.length, Math.round(3.5 * scaleXZ)));
  for (let i = 0; i < isopodCount; i++) {
    const [iu, iv] = isopodCandidates[i];
    spawnOnSurface(world, 'isopod', iu, iv, false, [Mat.OrganicMatter, Mat.Moss, Mat.Soil]);
  }

  // Earthworms aerating moist loam beneath ferns and pond bank
  const forestWormCandidates: Array<[number, number]> = [
    [0.32, 0.56],
    [0.50, 0.62],
  ];
  const forestWormCount = Math.max(1, Math.min(forestWormCandidates.length, Math.round(2.0 * scaleXZ)));
  for (let i = 0; i < forestWormCount; i++) {
    const [wu, wv] = forestWormCandidates[i];
    spawnInSoil(world, wu, wv, false);
  }

  // Aphids feeding on the miniature tree canopy and bracken fern fronds
  const forestAphidCandidates: Array<[number, number]> = [
    [0.21, 0.25],
    [0.18, 0.54],
    [0.35, 0.41],
    [0.29, 0.76],
  ];
  const forestAphidCount = Math.max(2, Math.min(forestAphidCandidates.length, Math.round(3.2 * scaleXZ)));
  for (let i = 0; i < forestAphidCount; i++) {
    const [au, av] = forestAphidCandidates[i];
    spawnOnFoliage(world, 'aphid', au, av);
    spawnOnSurface(world, 'aphid', au + 0.06, av + 0.04, false, [Mat.Moss]);
  }

  // Snails grazing damp moss along the pond bank and mossy boulders
  const forestSnailCandidates: Array<[number, number]> = [
    [0.46, 0.64],
    [0.58, 0.34],
  ];
  const forestSnailCount = Math.max(1, Math.min(forestSnailCandidates.length, Math.round(2.0 * scaleXZ)));
  for (let i = 0; i < forestSnailCount; i++) {
    const [su, sv] = forestSnailCandidates[i];
    spawnOnSurface(world, 'aphid', su - 0.05, sv, false, [Mat.Moss]);
    spawnOnSurface(world, 'snail', su, sv, false, [Mat.Moss, Mat.Stone, Mat.Soil]);
  }

  // Spiders ambushing near the rocky shoulder and fern-tree junction
  const forestSpiderCandidates: Array<[number, number]> = [
    [0.48, 0.28],
    [0.28, 0.42],
  ];
  const forestSpiderCount = Math.max(1, Math.min(forestSpiderCandidates.length, Math.round(1.6 * scaleXZ)));
  for (let i = 0; i < forestSpiderCount; i++) {
    const [pu, pv] = forestSpiderCandidates[i];
    spawnOnSurface(world, 'spider', pu, pv, false, [Mat.Stone, Mat.Moss, Mat.Soil]);
  }

  // Woodland frog perched along the damp mossy pond margin
  spawnOnSurface(world, 'frog', 0.52, 0.66, false, [Mat.Moss, Mat.Soil, Mat.Stone, Mat.Gravel]);

  // A bank-side fern exposes fine root branches on the front soil section.
  const bankX = Math.floor(sx * 0.29), bankZ = sz - 1;
  const bankY = getHeight(hm, bankX, bankZ);
  if (world.get(bankX, bankY, bankZ) === Mat.Soil && bankY + 1 < sy) {
    put(world, bankX, bankY + 1, bankZ, Mat.Stem, 72, 45);
    putIfAir(world, bankX, bankY + 2, bankZ, Mat.Leaf, 60, 32);
    for (let d = 0; d < Math.min(5, bankY - 1); d++) {
      const rx = bankX + Math.floor(d / 2), ry = bankY - d;
      if (world.get(rx, ry, bankZ) === Mat.Soil) {
        const ri = world.index(rx, ry, bankZ);
        put(world, rx, ry, bankZ, Mat.Root, world.moisture[ri], world.nutrients[ri]);
        if (d === 1) put(world, rx - 1, ry - 1, bankZ, Mat.Root, 110, 65);
      }
    }
  }
  return world;
}

function buildNook(sx: number, sy: number, sz: number): World {
  const seed = 224737;
  const world = new World(sx, sy, sz, seed);
  const scaleXZ = Math.min(sx, sz) / 32;
  const scaleY = sy / 24;

  // Humid, shaded, fungal grotto microclimate
  world.atmosphere.humidity = 0.88;
  world.atmosphere.co2 = 0.0008;
  world.atmosphere.o2 = 0.205;
  world.atmosphere.lightCycle = 0.18;
  world.atmosphere.transmission = 0.46;
  world.atmosphere.light = 0.42;

  const seepY = clamp(Math.round(sy * 0.17), 2, Math.max(2, sy - 7));

  // 1. Damp, softly bowled grotto floor with rich soil & drainage gravel
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;

      const noise = fbm2D(u, v, seed);
      // Higher rocky rim at back/left, gentle sheltered hollow in center/front-right
      const rim = Math.max(0, 1 - Math.hypot((u - 0.56) * 1.25, (v - 0.56) * 1.25));
      const backLift = (1 - u) * 0.12 + (1 - v) * 0.12;
      let hFloat = sy * (0.21 + backLift - rim * 0.07 + (noise - 0.5) * 0.07);

      // Small shallow damp seep in front-right hollow to sustain high humidity
      const seepDist = Math.hypot((u - 0.78) / 0.13, (v - 0.56) / 0.15);
      if (seepDist < 1.0) {
        hFloat = Math.min(hFloat, seepY - 1);
      }

      const h = clamp(Math.round(hFloat), 1, Math.max(2, sy - 7));

      const gravelTop = Math.max(0, Math.min(h - 1, Math.round(1.0 * scaleY)));

      for (let y = 0; y <= h; y++) {
        if (y <= gravelTop) {
          put(world, x, y, z, Mat.Gravel, 180, 35, 0);
        } else {
          const moisture = clampByte(205 + (h - y) * 6);
          const nutrients = clampByte(200 + (y === h ? 22 : 0));
          put(world, x, y, z, Mat.Soil, moisture, nutrients, 0);
        }
      }

      if (h < seepY) {
        put(world, x, h, z, Mat.Gravel, 245, 50, 0);
        for (let y = h + 1; y <= seepY; y++) {
          put(world, x, y, z, Mat.Water, 255, 65, 0);
        }
      }
    }
  }

  // 2. Distinctive Rock Grotto & Vaulted Stone Arch
  // Arch spans diagonally from left pillar (0.20, 0.56) to right pillar (0.58, 0.18),
  // facing the (+X, +Y, +Z) camera with a dramatic recessed grotto alcove behind it.
  const pLeftX = sx * 0.20;
  const pLeftZ = sz * 0.56;
  const pRightX = sx * 0.58;
  const pRightZ = sz * 0.18;

  const archPeakY = clamp(Math.round(sy * 0.74), 7, sy - 3);
  const archBaseY = clamp(Math.round(sy * 0.22), 2, archPeakY - 4);
  const archThickness = Math.max(1.7, 2.8 * scaleXZ);

  // Build vaulted arch sweep along t in [0, 1]
  const archSteps = Math.max(24, Math.round(36 * scaleXZ));
  for (let s = 0; s <= archSteps; s++) {
    const t = s / archSteps;
    const ax = pLeftX + (pRightX - pLeftX) * t;
    const az = pLeftZ + (pRightZ - pLeftZ) * t;
    const ay = archBaseY + Math.sin(t * Math.PI) * (archPeakY - archBaseY);

    // Thicker pillars at the bases, graceful sculpted keystone at crown
    const pillarFactor = 1.25 - 0.32 * Math.sin(t * Math.PI);
    const radXZ = archThickness * pillarFactor;
    const radY = Math.max(1.5, 2.2 * scaleY * (1.08 - 0.15 * Math.sin(t * Math.PI)));

    const minX = Math.max(0, Math.floor(ax - radXZ - 1));
    const maxX = Math.min(sx - 1, Math.ceil(ax + radXZ + 1));
    const minY = Math.max(1, Math.floor(ay - radY));
    const maxY = Math.min(sy - 2, Math.ceil(ay + radY));
    const minZ = Math.max(0, Math.floor(az - radXZ - 1));
    const maxZ = Math.min(sz - 1, Math.ceil(az + radXZ + 1));

    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = (x - ax) / radXZ;
          const dy = (y - ay) / radY;
          const dz = (z - az) / radXZ;
          const euclid = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const facet = (Math.abs(dx) + Math.abs(dy) + Math.abs(dz)) * 0.56;
          const n = (hash2D(x * 3 + y, z * 3 - y, seed + 77) - 0.5) * 0.16;
          if (euclid * 0.62 + facet * 0.42 + n <= 1.0) {
            const meta = Math.floor(hash2D(x + y, z, seed + 88) * 3);
            put(world, x, y, z, Mat.Stone, 95, 15, meta);
          }
        }
      }
    }
  }

  // Anchor both arch pillars firmly down into the ground
  const anchorPillar = (px: number, pz: number, seedOff: number): void => {
    const r = Math.max(1.8, 3.0 * scaleXZ);
    const topY = archBaseY + Math.round(2.5 * scaleY);
    for (let y = 1; y <= topY; y++) {
      const flare = 1 + (1 - y / Math.max(1, topY)) * 0.35;
      for (let z = Math.max(0, Math.floor(pz - r * flare)); z <= Math.min(sz - 1, Math.ceil(pz + r * flare)); z++) {
        for (let x = Math.max(0, Math.floor(px - r * flare)); x <= Math.min(sx - 1, Math.ceil(px + r * flare)); x++) {
          const d = Math.hypot((x - px) / (r * flare), (z - pz) / (r * flare));
          const n = (hash2D(x + y, z - y, seed + seedOff) - 0.5) * 0.18;
          if (d + n <= 1.0) {
            put(world, x, y, z, Mat.Stone, 105, 15, 1);
          }
        }
      }
    }
  };
  anchorPillar(pLeftX, pLeftZ, 111);
  anchorPillar(pRightX, pRightZ, 122);

  // Curved back grotto wall behind the arch (creates a true sheltered cavern nook)
  for (let z = 0; z < Math.round(sz * 0.52); z++) {
    const v = sz > 1 ? z / (sz - 1) : 0;
    for (let x = 0; x < Math.round(sx * 0.52); x++) {
      const u = sx > 1 ? x / (sx - 1) : 0;
      const cornerDist = Math.hypot(u / 0.44, v / 0.44);
      if (cornerDist > 0.72) continue;

      const wallH = clamp(
        Math.round(sy * (0.64 - cornerDist * 0.34 + (fbm2D(u * 2, v * 2, seed + 140) - 0.5) * 0.12)),
        archBaseY,
        archPeakY - 1
      );
      for (let y = 1; y <= wallH; y++) {
        // Carve recessed inner grotto hollow at lower heights
        if (cornerDist > 0.36 && y < archPeakY - Math.round(3.2 * scaleY)) continue;
        put(world, x, y, z, Mat.Stone, 115, 20, (x + y + z) % 3);
      }
    }
  }

  // Drape lush damp Moss over the arch crest, grotto ledges, and damp grotto floor
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;
      const topY = findSurfaceY(world, x, z);
      const topMat = world.get(x, topY, z);
      const n = fbm2D(u * 2.2 + 5.1, v * 2.2 + 2.7, seed + 201);

      if (topMat === Mat.Stone && topY + 1 < sy && n > 0.48) {
        put(world, x, topY + 1, z, Mat.Moss, 215, 130, 1);
      } else if (topMat === Mat.Soil && topY + 1 < sy && n > 0.44) {
        put(world, x, topY + 1, z, Mat.Moss, 225, 140, 2);
      }

      // Also drape moss on the sheltered grotto floor underneath the arch
      const floorY = findFloorY(world, x, z);
      if (floorY < topY - 1 && world.get(x, floorY, z) === Mat.Soil && n > 0.42) {
        putIfAir(world, x, floorY + 1, z, Mat.Moss, 230, 145, 2);
      }
    }
  }

  // 3. Fallen decaying log + log litter lying diagonally across mid-foreground
  const logStartX = sx * 0.35;
  const logStartZ = sz * 0.76;
  const logEndX = sx * 0.75;
  const logEndZ = sz * 0.64;
  const logRadius = Math.max(0.95, 1.45 * scaleXZ);
  const logSteps = Math.max(10, Math.round(18 * scaleXZ));

  for (let s = 0; s <= logSteps; s++) {
    const t = s / logSteps;
    const lx = logStartX + (logEndX - logStartX) * t;
    const lz = logStartZ + (logEndZ - logStartZ) * t;
    const groundY = findFloorY(world, lx, lz);
    const ly = groundY + Math.max(1, Math.round(logRadius * 0.65));

    for (let dy = -Math.ceil(logRadius); dy <= Math.ceil(logRadius); dy++) {
      for (let dz = -Math.ceil(logRadius); dz <= Math.ceil(logRadius); dz++) {
        for (let dx = -Math.ceil(logRadius); dx <= Math.ceil(logRadius); dx++) {
          const dist = Math.hypot(dx, dy * 1.15, dz);
          if (dist > logRadius) continue;
          const px = Math.round(lx + dx);
          const py = Math.round(ly + dy);
          const pz = Math.round(lz + dz);
          if (!world.inside(px, py, pz)) continue;

          // Hollow broken ends & rotting underside become OrganicMatter
          const isDecay =
            dy < 0 ||
            ((t < 0.14 || t > 0.86) && hash2D(px, pz + py, seed + 303) > 0.45);
          if (isDecay) {
            put(world, px, py, pz, Mat.OrganicMatter, 215, 240, 1);
          } else {
            put(world, px, py, pz, Mat.OrganicMatter, 195, 170, 2);
          }
        }
      }
    }

    // Mycelium bed under log + moss cap on top of log
    const mx = Math.round(lx);
    const mz = Math.round(lz);
    if (world.inside(mx, groundY, mz) && world.get(mx, groundY, mz) === Mat.Soil) {
      put(world, mx, groundY, mz, Mat.Mycelium, 230, 225, 1);
    }
    const topLogY = Math.round(ly + logRadius);
    if (hash2D(mx, mz, seed + 317) > 0.42) {
      putIfAir(world, mx, topLogY + 1, mz, Mat.Moss, 220, 140, 1);
    }
  }

  // Scattered log litter / humus patches on the damp grotto floor
  const litterPatches: Array<[number, number, number]> = [
    [0.44, 0.48, 2.2],
    [0.54, 0.74, 2.0],
    [0.32, 0.66, 1.8],
    [0.64, 0.44, 1.8],
  ];
  for (let i = 0; i < litterPatches.length; i++) {
    const [lu, lv, lRad] = litterPatches[i];
    const cx = Math.round(sx * lu);
    const cz = Math.round(sz * lv);
    const r = Math.max(1, Math.round(lRad * scaleXZ));
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + 1) continue;
        const px = cx + dx;
        const pz = cz + dz;
        if (!world.inside(px, 1, pz)) continue;
        const hVal = hash2D(px, pz, seed + 350 + i);
        if (hVal < 0.35) continue;
        const gy = findFloorY(world, px, pz);
        const gm = world.get(px, gy, pz);
        if (gm === Mat.Soil || gm === Mat.Moss) {
          if (hVal > 0.72) {
            put(world, px, gy, pz, Mat.Mycelium, 230, 220, 1);
          } else if (world.get(px, gy + 1, pz) === Mat.Air) {
            put(world, px, gy + 1, pz, Mat.OrganicMatter, 210, 245, 1);
          }
        }
      }
    }
  }

  // 4. Luminous Mushroom Colonies (visible caps & varied heights)
  // Colony A: Hero cluster framed right inside/under the stone grotto arch
  const floorAt = (u: number, v: number): number =>
    findFloorY(world, Math.round(sx * u), Math.round(sz * v));

  buildMushroom(
    world,
    sx * 0.40,
    sz * 0.38,
    Math.max(3, Math.round(5.6 * scaleY)),
    Math.max(1.5, 2.6 * scaleXZ),
    0.7 * scaleXZ,
    0.5 * scaleXZ,
    seed + 401,
    floorAt(0.40, 0.38)
  );
  buildMushroom(
    world,
    sx * 0.48,
    sz * 0.44,
    Math.max(2, Math.round(3.8 * scaleY)),
    Math.max(1.1, 1.8 * scaleXZ),
    0.8 * scaleXZ,
    0.4 * scaleXZ,
    seed + 402,
    floorAt(0.48, 0.44)
  );
  buildMushroom(
    world,
    sx * 0.34,
    sz * 0.44,
    Math.max(2, Math.round(3.2 * scaleY)),
    Math.max(1.0, 1.5 * scaleXZ),
    -0.5 * scaleXZ,
    0.6 * scaleXZ,
    seed + 403,
    floorAt(0.34, 0.44)
  );
  buildMushroom(
    world,
    sx * 0.44,
    sz * 0.33,
    Math.max(1, Math.round(2.0 * scaleY)),
    Math.max(0.7, 1.1 * scaleXZ),
    0.3,
    -0.2,
    seed + 404,
    floorAt(0.44, 0.33)
  );

  // Colony B: Sprouting from & beside the fallen decaying log
  const logMidX = Math.round(sx * 0.56);
  const logMidZ = Math.round(sz * 0.69);
  const logMidTop = findSurfaceY(world, logMidX, logMidZ);
  buildMushroom(
    world,
    logMidX,
    logMidZ,
    Math.max(2, Math.round(3.4 * scaleY)),
    Math.max(1.1, 1.8 * scaleXZ),
    0.4 * scaleXZ,
    0.5 * scaleXZ,
    seed + 411,
    logMidTop
  );
  buildMushroom(
    world,
    sx * 0.64,
    sz * 0.67,
    Math.max(2, Math.round(2.5 * scaleY)),
    Math.max(0.9, 1.3 * scaleXZ),
    0.5 * scaleXZ,
    -0.3 * scaleXZ,
    seed + 412,
    findSurfaceY(world, Math.round(sx * 0.64), Math.round(sz * 0.67))
  );
  buildMushroom(
    world,
    sx * 0.48,
    sz * 0.76,
    Math.max(1, Math.round(2.2 * scaleY)),
    Math.max(0.8, 1.2 * scaleXZ),
    -0.3,
    0.4,
    seed + 413,
    floorAt(0.48, 0.76)
  );

  // Colony C: Front-right damp nook beside the seep & right arch shoulder
  buildMushroom(
    world,
    sx * 0.68,
    sz * 0.36,
    Math.max(2, Math.round(4.4 * scaleY)),
    Math.max(1.2, 2.0 * scaleXZ),
    0.6 * scaleXZ,
    0.4 * scaleXZ,
    seed + 421,
    floorAt(0.68, 0.36)
  );
  buildMushroom(
    world,
    sx * 0.74,
    sz * 0.40,
    Math.max(1, Math.round(2.3 * scaleY)),
    Math.max(0.8, 1.2 * scaleXZ),
    0.4,
    0.3,
    seed + 422,
    floorAt(0.74, 0.40)
  );
  buildMushroom(
    world,
    sx * 0.64,
    sz * 0.43,
    Math.max(1, Math.round(1.6 * scaleY)),
    0.65,
    0,
    0,
    seed + 423,
    floorAt(0.64, 0.43)
  );

  // Subtle shade-fern accent near left mossy flank for botanical contrast
  buildBrackenFern(
    world,
    Math.round(sx * 0.24),
    Math.round(sz * 0.78),
    Math.max(2, Math.round(3.6 * scaleXZ)),
    4,
    Math.max(1.3, 1.9 * scaleY),
    0.4,
    seed + 450
  );

  // 5. Spawn balanced fungal-grotto fauna (decomposers, humid grazers, and cavern predators)
  const wormCandidates: Array<[number, number]> = [
    [1.0, 0.54],
    [0.58, 0.70],
    [0.38, 0.52],
  ];
  const wormCount = Math.max(1, Math.min(wormCandidates.length, Math.round(2.5 * scaleXZ)));
  for (let i = 0; i < wormCount; i++) {
    const [wu, wv] = wormCandidates[i];
    spawnInSoil(world, wu, wv, true);
  }

  // Isopods scavenging the decaying log and damp fungal humus
  const nookIsopodCandidates: Array<[number, number]> = [
    [0.44, 0.66],
    [0.56, 0.54],
    [0.34, 0.58],
  ];
  const nookIsopodCount = Math.max(2, Math.min(nookIsopodCandidates.length, Math.round(2.8 * scaleXZ)));
  for (let i = 0; i < nookIsopodCount; i++) {
    const [iu, iv] = nookIsopodCandidates[i];
    spawnOnSurface(world, 'isopod', iu, iv, true, [Mat.OrganicMatter, Mat.Mycelium, Mat.Moss, Mat.Soil]);
  }

  // Snails thriving in the high-humidity grotto around moss, log, and seep
  const nookSnailCandidates: Array<[number, number]> = [
    [0.50, 0.46],
    [0.64, 0.60],
    [0.36, 0.72],
  ];
  const nookSnailCount = Math.max(2, Math.min(nookSnailCandidates.length, Math.round(2.8 * scaleXZ)));
  for (let i = 0; i < nookSnailCount; i++) {
    const [su, sv] = nookSnailCandidates[i];
    spawnOnSurface(world, 'aphid', su - 0.05, sv, false, [Mat.Moss]);
    spawnOnSurface(world, 'snail', su, sv, true, [Mat.Moss, Mat.OrganicMatter, Mat.Mycelium, Mat.Soil]);
  }

  // Shade-adapted aphids on the grotto fern and mossy crest
  const nookAphidCandidates: Array<[number, number]> = [
    [0.24, 0.78],
    [0.32, 0.68],
  ];
  const nookAphidCount = Math.max(1, Math.min(nookAphidCandidates.length, Math.round(1.6 * scaleXZ)));
  for (let i = 0; i < nookAphidCount; i++) {
    const [au, av] = nookAphidCandidates[i];
    spawnOnFoliage(world, 'aphid', au, av);
    spawnOnSurface(world, 'aphid', au + 0.06, av + 0.04, false, [Mat.Moss]);
  }

  // Grotto spiders ambushing along the stone arch flanks and decaying log
  const nookSpiderCandidates: Array<[number, number]> = [
    [0.28, 0.54],
    [0.62, 0.44],
  ];
  const nookSpiderCount = Math.max(1, Math.min(nookSpiderCandidates.length, Math.round(1.8 * scaleXZ)));
  for (let i = 0; i < nookSpiderCount; i++) {
    const [pu, pv] = nookSpiderCandidates[i];
    spawnOnSurface(world, 'spider', pu, pv, true, [Mat.Stone, Mat.OrganicMatter, Mat.Moss, Mat.Soil]);
  }

  // Damp-seep frog patrolling the front-right water hollow
  spawnOnSurface(world, 'frog', 0.70, 0.58, true, [Mat.Moss, Mat.Soil, Mat.Gravel, Mat.Stone]);

  return world;
}

function buildJungle(sx: number, sy: number, sz: number): World {
  const seed = 337541;
  const world = new World(sx, sy, sz, seed);
  const scaleXZ = Math.min(sx, sz) / 32;
  const scaleY = sy / 24;

  // Lush, warm, humid trophic jungle vivarium microclimate
  world.atmosphere.humidity = 0.86;
  world.atmosphere.co2 = 0.00065;
  world.atmosphere.o2 = 0.212;
  world.atmosphere.lightCycle = 0.30;
  world.atmosphere.light = 0.82;

  const hm = createHeightMap(sx, sz);
  const waterY = clamp(Math.round(sy * 0.21), 2, Math.max(2, sy - 6));
  const poolDepth = Math.max(1, Math.min(waterY - 1, Math.round(2.1 * scaleY)));

  // 1. Sculpt bounded terraced jungle basin with meandering central-front stream & wetland pool
  // Keeps wet soil, water banks, elevated mossy ledges, and shaded refuges within close reach.
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;

      const noise = fbm2D(u, v, seed);
      // Elevated back rim (both back-left and back-right) cradling a lush terraced clearing
      const backRidge = (1 - v) * 0.20 + Math.abs(u - 0.52) * 0.08;
      const bowl = Math.max(0, 1 - Math.hypot((u - 0.54) * 1.45, (v - 0.58) * 1.45)) * 0.06;
      const microTerrace = Math.sin(u * Math.PI * 1.8 - v * 1.4) * 0.03;

      let hFloat = sy * (0.23 + backRidge - bowl + (noise - 0.5) * 0.08 + microTerrace);

      // Meandering jungle stream curving from back-center into a broad front-right wetland pool
      const streamCenterU = 0.56 + Math.sin(v * Math.PI * 1.5 - 0.35) * 0.11;
      const streamDist = Math.abs(u - streamCenterU) / 0.105;
      const poolDist = Math.hypot((u - 0.66) / 0.19, (v - 0.66) / 0.18);
      const channelMask = v > 0.26 ? Math.min(streamDist, poolDist) : poolDist;

      if (channelMask < 1.0) {
        const carve = Math.pow(1 - channelMask, 0.78);
        const basinFloor = waterY - poolDepth;
        const target = waterY - carve * (poolDepth + 0.45);
        hFloat = Math.min(hFloat, Math.max(basinFloor, target));
      } else if (channelMask < 1.42) {
        // Gently sloped wet marsh banks ideal for frogs, snails, and moss carpets
        const bankT = (channelMask - 1.0) / 0.42;
        const bankMax = waterY + 0.6 + bankT * (sy * 0.11);
        hFloat = Math.min(hFloat, bankMax);
      }

      const h = clamp(Math.round(hFloat), 1, Math.max(2, sy - 6));
      setHeight(hm, x, z, h);

      const gravelTop = Math.max(0, Math.min(h - 1, Math.round(1.0 * scaleY + (noise > 0.64 ? 1 : 0))));

      for (let y = 0; y <= h; y++) {
        if (y <= gravelTop) {
          const pebble = y === 0 && hash2D(x, z, seed + 5) > 0.82;
          put(
            world,
            x,
            y,
            z,
            pebble ? Mat.Stone : Mat.Gravel,
            175 + (y === 0 ? 25 : 0),
            38,
            0
          );
        } else {
          // Deeply hydrated, nutrient-dense jungle loam to sustain roots, worms, and moss long-run
          const nearWater = channelMask < 1.65 ? 42 : 0;
          const depthBonus = (h - y) * 7;
          const moisture = clampByte(168 + nearWater + depthBonus + 48 * fbm2D(u, v, seed + 23));
          const nutrients = clampByte(202 + (y === h ? 28 : 10));
          put(world, x, y, z, Mat.Soil, moisture, nutrients, 0);
        }
      }

      if (h < waterY) {
        put(world, x, h, z, Mat.Gravel, 245, 55, 1);
        for (let y = h + 1; y <= waterY; y++) {
          put(world, x, y, z, Mat.Water, 255, 65, 0);
        }
      } else if (channelMask < 1.15 && h === waterY && hash2D(x, z, seed + 17) > 0.55) {
        put(world, x, h, z, Mat.Gravel, 230, 55, 0);
      }
    }
  }

  // 2. Terraced rocky outcrop refuge (back-center-right) & mossy stream stepping stones
  const r1x = Math.round(sx * 0.65);
  const r1z = Math.round(sz * 0.22);
  placeFacetedBoulder(
    world,
    r1x,
    getHeight(hm, r1x, r1z) + Math.round(1.1 * scaleY),
    r1z,
    Math.max(1.7, 2.8 * scaleXZ),
    Math.max(1.5, 2.4 * scaleY),
    Math.max(1.6, 2.4 * scaleXZ),
    0.14,
    -0.12,
    true,
    seed + 101
  );
  placeFacetedBoulder(
    world,
    r1x - Math.round(2.3 * scaleXZ),
    getHeight(hm, r1x - Math.round(2.3 * scaleXZ), r1z + Math.round(1.1 * scaleXZ)) + Math.round(0.45 * scaleY),
    r1z + Math.round(1.1 * scaleXZ),
    Math.max(1.2, 1.8 * scaleXZ),
    Math.max(1.0, 1.5 * scaleY),
    Math.max(1.2, 1.7 * scaleXZ),
    -0.12,
    0.15,
    true,
    seed + 102
  );
  // Mossy mid-clearing refuge stone between ferns and stream bank
  const r2x = Math.round(sx * 0.44);
  const r2z = Math.round(sz * 0.54);
  placeFacetedBoulder(
    world,
    r2x,
    getHeight(hm, r2x, r2z) + Math.round(0.4 * scaleY),
    r2z,
    Math.max(1.1, 1.7 * scaleXZ),
    Math.max(0.9, 1.3 * scaleY),
    Math.max(1.1, 1.6 * scaleXZ),
    0.12,
    0.12,
    true,
    seed + 103
  );
  // Partially submerged basking stone in the wetland pool for frogs & snails
  const r3x = Math.round(sx * 0.64);
  const r3z = Math.round(sz * 0.60);
  placeFacetedBoulder(
    world,
    r3x,
    waterY,
    r3z,
    Math.max(1.0, 1.45 * scaleXZ),
    Math.max(0.9, 1.15 * scaleY),
    Math.max(1.0, 1.35 * scaleXZ),
    -0.08,
    0.1,
    true,
    seed + 104
  );

  // 3. Fallen mossy nurse log across mid-left floor (refuge + long-run organic matter reserve)
  const logStartX = sx * 0.22;
  const logStartZ = sz * 0.64;
  const logEndX = sx * 0.48;
  const logEndZ = sz * 0.76;
  const logRadius = Math.max(0.9, 1.35 * scaleXZ);
  const logSteps = Math.max(8, Math.round(16 * scaleXZ));

  for (let s = 0; s <= logSteps; s++) {
    const t = s / logSteps;
    const lx = logStartX + (logEndX - logStartX) * t;
    const lz = logStartZ + (logEndZ - logStartZ) * t;
    const gy = findGroundY(world, lx, lz);
    const ly = gy + Math.max(1, Math.round(logRadius * 0.55));

    for (let dy = -Math.ceil(logRadius); dy <= Math.ceil(logRadius); dy++) {
      for (let dz = -Math.ceil(logRadius); dz <= Math.ceil(logRadius); dz++) {
        for (let dx = -Math.ceil(logRadius); dx <= Math.ceil(logRadius); dx++) {
          const dist = Math.hypot(dx, dy * 1.15, dz);
          if (dist > logRadius) continue;
          const px = Math.round(lx + dx);
          const py = Math.round(ly + dy);
          const pz = Math.round(lz + dz);
          if (!world.inside(px, py, pz)) continue;
          const isDecay = dy < 0 || ((t < 0.15 || t > 0.85) && hash2D(px, pz + py, seed + 160) > 0.42);
          put(world, px, py, pz, Mat.OrganicMatter, isDecay ? 225 : 205, isDecay ? 248 : 210, isDecay ? 1 : 2);
        }
      }
    }

    const mx = Math.round(lx);
    const mz = Math.round(lz);
    if (world.inside(mx, gy, mz) && world.get(mx, gy, mz) === Mat.Soil) {
      put(world, mx, gy, mz, Mat.Mycelium, 232, 228, 1);
    }
    const topLogY = Math.round(ly + logRadius);
    if (hash2D(mx, mz, seed + 173) > 0.35) {
      putIfAir(world, mx, topLogY + 1, mz, Mat.Moss, 228, 155, 2);
    }
  }

  // 4. Rich emerald moss carpet across wet banks, clearings, and terraces (sustains snails & moisture)
  for (let z = 0; z < sz; z++) {
    const v = sz > 1 ? z / (sz - 1) : 0.5;
    for (let x = 0; x < sx; x++) {
      const u = sx > 1 ? x / (sx - 1) : 0.5;
      const syTop = findSurfaceY(world, x, z);
      const topMat = world.get(x, syTop, z);
      if (topMat !== Mat.Soil) continue;

      const patch = fbm2D(u * 2.1 + 4.3, v * 2.1 + 1.9, seed + 211);
      const streamCenterU = 0.56 + Math.sin(v * Math.PI * 1.5 - 0.35) * 0.11;
      const nearWater =
        Math.abs(u - streamCenterU) < 0.24 ||
        Math.hypot((u - 0.66) / 0.32, (v - 0.66) / 0.30) < 1.15;
      const threshold = nearWater ? 0.34 : 0.46;

      if (patch > threshold && syTop + 1 < world.sy) {
        put(world, x, syTop + 1, z, Mat.Moss, 224, 155, patch > 0.66 ? 2 : 1);
      }
    }
  }

  // 5. Layered jungle canopy trees (hero back-left + understory back-right sapling)
  buildMiniatureTree(
    world,
    Math.round(sx * 0.20),
    Math.round(sz * 0.22),
    clamp(Math.round(sy * 0.38), 4, Math.max(4, sy - 9)),
    Math.max(1.2, 2.25 * scaleXZ),
    seed + 301
  );
  buildMiniatureTree(
    world,
    Math.round(sx * 0.81),
    Math.round(sz * 0.28),
    clamp(Math.round(sy * 0.27), 3, Math.max(3, sy - 11)),
    Math.max(1.0, 1.55 * scaleXZ),
    seed + 302
  );

  // 6. Dense varied bracken ferns surrounding the clearing & stream banks (abundant aphid forage)
  buildBrackenFern(
    world,
    Math.round(sx * 0.16),
    Math.round(sz * 0.46),
    Math.max(3, Math.round(5.0 * scaleXZ)),
    6,
    Math.max(1.8, 2.8 * scaleY),
    0.2,
    seed + 401
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.36),
    Math.round(sz * 0.34),
    Math.max(2.5, Math.round(4.4 * scaleXZ)),
    5,
    Math.max(1.6, 2.4 * scaleY),
    0.85,
    seed + 402
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.26),
    Math.round(sz * 0.80),
    Math.max(2, Math.round(3.9 * scaleXZ)),
    5,
    Math.max(1.4, 2.1 * scaleY),
    1.5,
    seed + 403
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.50),
    Math.round(sz * 0.38),
    Math.max(2, Math.round(3.6 * scaleXZ)),
    4,
    Math.max(1.3, 1.9 * scaleY),
    2.2,
    seed + 404
  );
  buildBrackenFern(
    world,
    Math.round(sx * 0.84),
    Math.round(sz * 0.54),
    Math.max(2, Math.round(3.8 * scaleXZ)),
    5,
    Math.max(1.4, 2.0 * scaleY),
    2.75,
    seed + 405
  );

  // Compact fungal clusters along the nurse log and shaded back-left root hollow
  const logMidX = Math.round(sx * 0.36);
  const logMidZ = Math.round(sz * 0.70);
  buildMushroom(
    world,
    logMidX,
    logMidZ,
    Math.max(2, Math.round(2.8 * scaleY)),
    Math.max(1.0, 1.45 * scaleXZ),
    0.35 * scaleXZ,
    0.3 * scaleXZ,
    seed + 431,
    findSurfaceY(world, logMidX, logMidZ)
  );
  buildMushroom(
    world,
    sx * 0.30,
    sz * 0.67,
    Math.max(1, Math.round(1.9 * scaleY)),
    Math.max(0.75, 1.0 * scaleXZ),
    -0.25,
    0.25,
    seed + 432
  );
  buildMushroom(
    world,
    sx * 0.45,
    sz * 0.22,
    Math.max(2, Math.round(2.6 * scaleY)),
    Math.max(0.9, 1.3 * scaleXZ),
    0.3,
    0.4,
    seed + 433
  );

  // 7. Rich OrganicMatter humus & leaf litter reserves across the vivarium for long-run sustainability
  const jungleLitterSpots: Array<[number, number, number]> = [
    [0.24, 0.34, 2.3],
    [0.16, 0.58, 2.0],
    [0.36, 0.50, 2.1],
    [0.44, 0.66, 2.0],
    [0.54, 0.28, 1.9],
    [0.76, 0.38, 2.0],
    [0.80, 0.72, 1.8],
  ];
  for (let i = 0; i < jungleLitterSpots.length; i++) {
    const [lu, lv, lRad] = jungleLitterSpots[i];
    const lx = Math.round(sx * lu);
    const lz = Math.round(sz * lv);
    const r = Math.max(1, Math.round(lRad * scaleXZ));
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r * r + 1) continue;
        const px = lx + dx;
        const pz = lz + dz;
        if (!world.inside(px, 1, pz)) continue;
        if (hash2D(px, pz, seed + 520 + i) < 0.32) continue;
        const gy = findGroundY(world, px, pz);
        const gm = world.get(px, gy, pz);
        if ((gm === Mat.Soil || gm === Mat.Moss) && world.get(px, gy + 1, pz) === Mat.Air) {
          put(world, px, gy + 1, pz, Mat.OrganicMatter, 205, 245, 1);
        }
      }
    }
  }

  // Front cutaway root cross-section for visual continuity with woodland vivariums
  const bankX = Math.floor(sx * 0.30);
  const bankZ = sz - 1;
  const bankY = getHeight(hm, bankX, bankZ);
  if (world.get(bankX, bankY, bankZ) === Mat.Soil && bankY + 1 < sy) {
    put(world, bankX, bankY + 1, bankZ, Mat.Stem, 110, 80);
    putIfAir(world, bankX, bankY + 2, bankZ, Mat.Leaf, 95, 65);
    for (let d = 0; d < Math.min(5, bankY - 1); d++) {
      const rx = bankX + Math.floor(d / 2);
      const ry = bankY - d;
      if (world.inside(rx, ry, bankZ) && world.get(rx, ry, bankZ) === Mat.Soil) {
        const ri = world.index(rx, ry, bankZ);
        put(world, rx, ry, bankZ, Mat.Root, world.moisture[ri], world.nutrients[ri]);
      }
    }
  }

  // 8. Spawn full trophic food web: decomposers -> herbivores -> ambush & amphibious predators
  // Decomposers: isopods on nurse log, leaf litter, and damp clearings
  const jungleIsopods: Array<[number, number]> = [
    [0.32, 0.56],
    [0.40, 0.72],
    [0.24, 0.38],
    [0.52, 0.36],
    [0.76, 0.44],
  ];
  const jungleIsopodCount = Math.max(2, Math.min(jungleIsopods.length, Math.round(4.8 * scaleXZ)));
  for (let i = 0; i < jungleIsopodCount; i++) {
    const [iu, iv] = jungleIsopods[i];
    spawnOnSurface(world, 'isopod', iu, iv, false, [Mat.OrganicMatter, Mat.Moss, Mat.Soil]);
  }

  // Decomposers: earthworms aerating wet soil along stream banks, nurse log, and tree roots
  const jungleWorms: Array<[number, number]> = [
    [0.34, 0.64],
    [0.48, 0.56],
    [0.76, 0.68],
    [0.26, 0.34],
  ];
  const jungleWormCount = Math.max(2, Math.min(jungleWorms.length, Math.round(3.8 * scaleXZ)));
  for (let i = 0; i < jungleWormCount; i++) {
    const [wu, wv] = jungleWorms[i];
    spawnInSoil(world, wu, wv, false);
  }

  // Herbivores (prey): aphids distributed across both canopies and layered bracken ferns
  const jungleAphids: Array<[number, number]> = [
    [0.21, 0.24],
    [0.18, 0.47],
    [0.36, 0.35],
    [0.50, 0.39],
    [0.80, 0.30],
    [0.83, 0.54],
  ];
  const jungleAphidCount = Math.max(3, Math.min(jungleAphids.length, Math.round(5.8 * scaleXZ)));
  for (let i = 0; i < jungleAphidCount; i++) {
    const [au, av] = jungleAphids[i];
    spawnOnFoliage(world, 'aphid', au, av);
    spawnOnSurface(world, 'aphid', au + 0.06, av + 0.04, false, [Mat.Moss]);
  }

  // Herbivores (prey): snails grazing lush moss along stream margins, nurse log, and boulders
  const jungleSnails: Array<[number, number]> = [
    [0.46, 0.58],
    [0.54, 0.74],
    [0.74, 0.54],
    [0.30, 0.62],
  ];
  const jungleSnailCount = Math.max(2, Math.min(jungleSnails.length, Math.round(3.8 * scaleXZ)));
  for (let i = 0; i < jungleSnailCount; i++) {
    const [su, sv] = jungleSnails[i];
    spawnOnSurface(world, 'aphid', su - 0.05, sv, false, [Mat.Moss]);
    spawnOnSurface(world, 'snail', su, sv, false, [Mat.Moss, Mat.OrganicMatter, Mat.Stone, Mat.Soil]);
  }

  // Predators: spiders stationed near rock refuges, fern edges, and the nurse log
  const jungleSpiders: Array<[number, number]> = [
    [0.60, 0.28],
    [0.38, 0.44],
    [0.42, 0.68],
  ];
  const jungleSpiderCount = Math.max(1, Math.min(jungleSpiders.length, Math.round(2.8 * scaleXZ)));
  for (let i = 0; i < jungleSpiderCount; i++) {
    const [pu, pv] = jungleSpiders[i];
    spawnOnSurface(world, 'spider', pu, pv, false, [Mat.Stone, Mat.OrganicMatter, Mat.Moss, Mat.Soil]);
  }

  // Apex amphibious predators: frogs on opposing damp banks of the central stream & pool
  const jungleFrogs: Array<[number, number]> = [
    [0.50, 0.64],
    [0.76, 0.64],
  ];
  const jungleFrogCount = Math.max(1, Math.min(jungleFrogs.length, Math.round(2.0 * scaleXZ)));
  for (let i = 0; i < jungleFrogCount; i++) {
    const [fu, fv] = jungleFrogs[i];
    spawnOnSurface(world, 'frog', fu, fv, false, [Mat.Moss, Mat.Soil, Mat.Stone, Mat.Gravel]);
  }

  return world;
}

export const presets = {
  forest: { name: 'Mossy Forest Jar', label: 'Mossy Forest Jar', build: buildForest },
  nook: { name: 'Bioluminescent Mushroom Nook', label: 'Mushroom Nook', build: buildNook },
  jungle: { name: 'Trophic Jungle Vivarium', label: '생태 먹이사슬 정글', build: buildJungle },
};
export type PresetKey = keyof typeof presets;

export function buildPreset(key: PresetKey, sx = 32, sy = 24, sz = 32): World {
  return presets[key].build(Math.max(8, Math.round(sx)), Math.max(8, Math.round(sy)), Math.max(8, Math.round(sz)));
}
