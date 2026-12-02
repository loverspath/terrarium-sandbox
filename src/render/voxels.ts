import * as THREE from 'three';
import type { World } from '../core/world';
import { Mat, materials } from '../materials/registry';
import { createVoxelTexture } from './textures';

export interface VoxelPickResult {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

/** Fast deterministic integer hash in [0, 1] with zero allocations. */
function hashCell(x: number, y: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Fast approximate sRGB [0..1] -> Linear [0..1] conversion. */
function srgbToLinear(c: number): number {
  const clamped = c < 0 ? 0 : c > 1 ? 1 : c;
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

/**
 * BoxGeometry(1, 1, 1) with baked directional per-face vertex shading
 * so adjacent faces read clearly with warm/cool tonal separation.
 */
function createShadedBoxGeometry(): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const normalAttr = geo.attributes.normal;
  const count = normalAttr.count;
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const nx = normalAttr.getX(i);
    const ny = normalAttr.getY(i);
    const nz = normalAttr.getZ(i);

    let r = 1.0;
    let g = 1.0;
    let b = 1.0;

    if (ny > 0.5) {
      // Top face: brightest, warm highlight
      r = 1.06;
      g = 1.06;
      b = 1.03;
    } else if (ny < -0.5) {
      // Bottom face
      r = 0.62;
      g = 0.63;
      b = 0.65;
    } else if (nx > 0.5) {
      // +X face (sun-facing side)
      r = 0.95;
      g = 0.94;
      b = 0.91;
    } else if (nz > 0.5) {
      // +Z face (front-facing side)
      r = 0.89;
      g = 0.89;
      b = 0.88;
    } else if (nx < -0.5) {
      // -X face (cool shadow side)
      r = 0.78;
      g = 0.79;
      b = 0.82;
    } else if (nz < -0.5) {
      // -Z face (cool back side)
      r = 0.74;
      g = 0.76;
      b = 0.79;
    }

    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export class VoxelRenderer {
  public readonly group = new THREE.Group();
  public opaqueMesh: THREE.InstancedMesh;
  public translucentMesh: THREE.InstancedMesh;

  private readonly opaqueGeo: THREE.BoxGeometry;
  private readonly waterGeo: THREE.BoxGeometry;
  private readonly voxelTex: THREE.CanvasTexture;
  private readonly opaqueMat: THREE.MeshStandardMaterial;
  private readonly waterMat: THREE.MeshPhysicalMaterial;

  private capacity = 0;
  private opaqueCoords = new Uint32Array(0);
  private waterCoords = new Uint32Array(0);
  private readonly isOpaqueMat = new Uint8Array(256);

  private lastWorld: World | null = null;
  private lastRevision = -1;
  private moldBloom = false;
  private waterPhase = 0;

  // Reusable scratch buffer for RGB output (zero allocation in loop)
  private readonly rgbScratch = new Float32Array(3);

  constructor(initialVolume: number) {
    this.group.name = 'VoxelGrid';

    this.voxelTex = createVoxelTexture();
    this.opaqueGeo = createShadedBoxGeometry();
    this.waterGeo = createShadedBoxGeometry();

    this.opaqueMat = new THREE.MeshStandardMaterial({
      map: this.voxelTex,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.02,
    });

    this.opaqueMat.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float capGlow; varying float vCapGlow;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCapGlow = capGlow;');
      shader.fragmentShader = 'varying float vCapGlow;\n' + shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.05, 0.48, 0.34) * vCapGlow;'
      );
    };
    this.waterMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      roughness: 0.14,
      metalness: 0.04,
      reflectivity: 0.7,
      clearcoat: 0.65,
      clearcoatRoughness: 0.12,
      depthWrite: false,
    });

    this.initMaterialOpacityTable();

    this.opaqueMesh = this.createInstancedMesh(this.opaqueGeo, this.opaqueMat, Math.max(1, initialVolume), true, true);
    this.translucentMesh = this.createInstancedMesh(
      this.waterGeo,
      this.waterMat,
      Math.max(1, initialVolume),
      false,
      true,
    );
    this.translucentMesh.renderOrder = 4;

    this.capacity = Math.max(1, initialVolume);
    this.opaqueCoords = new Uint32Array(this.capacity * 3);
    this.waterCoords = new Uint32Array(this.capacity * 3);

    this.group.add(this.opaqueMesh);
    this.group.add(this.translucentMesh);
  }

  private initMaterialOpacityTable(): void {
    this.isOpaqueMat.fill(0);
    for (let id = 1; id < 256; id++) {
      const def = materials[id];
      if (!def) continue;
      if (id !== Mat.Air && id !== Mat.Water && def.opacity >= 0.99) {
        this.isOpaqueMat[id] = 1;
      }
    }
    // Ensure contract opaque materials are marked even if registry loads defaults
    this.isOpaqueMat[Mat.Stone] = 1;
    this.isOpaqueMat[Mat.Gravel] = 1;
    this.isOpaqueMat[Mat.Soil] = 1;
    this.isOpaqueMat[Mat.Stem] = 1;
    this.isOpaqueMat[Mat.Leaf] = 1;
    this.isOpaqueMat[Mat.Moss] = 1;
    this.isOpaqueMat[Mat.Mycelium] = 1;
    this.isOpaqueMat[Mat.Mushroom] = 1;
    this.isOpaqueMat[Mat.OrganicMatter] = 1;
    this.isOpaqueMat[Mat.Root] = 1;
    this.isOpaqueMat[Mat.Air] = 0;
    this.isOpaqueMat[Mat.Water] = 0;
  }

  private createInstancedMesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.InstancedMesh {
    if (geo === this.opaqueGeo) {
      geo.setAttribute('capGlow', new THREE.InstancedBufferAttribute(new Uint8Array(count), 1, true).setUsage(THREE.DynamicDrawUsage));
    }
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Allocate instanceColor buffer upfront so we can write directly into its Float32Array
    const colorArr = new Float32Array(count * 3);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colorArr, 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    return mesh;
  }

  private ensureCapacity(world: World): void {
    // Center integer cells (x, y, z) inside dioramaRoot:
    // Cell (0,0,0) has center at (-(sx-1)/2, 0.5, -(sz-1)/2) and spans [0..1] in Y above tabletop y=0
    this.group.position.set(-(world.sx - 1) * 0.5, 0.5, -(world.sz - 1) * 0.5);

    if (world.volume > this.capacity) {
      this.group.remove(this.opaqueMesh);
      this.group.remove(this.translucentMesh);
      this.opaqueMesh.dispose();
      this.translucentMesh.dispose();

      this.capacity = world.volume;
      this.opaqueMesh = this.createInstancedMesh(this.opaqueGeo, this.opaqueMat, this.capacity, true, true);
      this.translucentMesh = this.createInstancedMesh(this.waterGeo, this.waterMat, this.capacity, false, true);
      this.translucentMesh.renderOrder = 4;

      this.opaqueCoords = new Uint32Array(this.capacity * 3);
      this.waterCoords = new Uint32Array(this.capacity * 3);

      this.group.add(this.opaqueMesh);
      this.group.add(this.translucentMesh);
    }

    // Set a tight static bounding sphere for fast raycast culling
    const cx = (world.sx - 1) * 0.5;
    const cy = (world.sy - 1) * 0.5;
    const cz = (world.sz - 1) * 0.5;
    const radius = Math.hypot(world.sx, world.sy, world.sz) * 0.5 + 1.0;
    if (!this.opaqueMesh.boundingSphere) {
      this.opaqueMesh.boundingSphere = new THREE.Sphere();
    }
    this.opaqueMesh.boundingSphere.center.set(cx, cy, cz);
    this.opaqueMesh.boundingSphere.radius = radius;

    if (!this.translucentMesh.boundingSphere) {
      this.translucentMesh.boundingSphere = new THREE.Sphere();
    }
    this.translucentMesh.boundingSphere.center.set(cx, cy, cz);
    this.translucentMesh.boundingSphere.radius = radius;
  }

  public sync(world: World, force = false): boolean {
    if (!force && this.lastWorld === world && this.lastRevision === world.revision) {
      return false;
    }

    this.ensureCapacity(world);
    this.lastWorld = world;
    this.lastRevision = world.revision;
    this.moldBloom = world.atmosphere.humidity > 0.85;

    const sx = world.sx;
    const sy = world.sy;
    const sz = world.sz;
    const sliceStride = sx * sz;
    const matIds = world.materialId;
    const moistArr = world.moisture;
    const nutrArr = world.nutrients;
    const metaArr = world.meta;
    const isOpaque = this.isOpaqueMat;

    const glow = this.opaqueGeo.getAttribute('capGlow') as THREE.InstancedBufferAttribute;
    const opaqueMatArr = this.opaqueMesh.instanceMatrix.array as Float32Array;
    const opaqueColArr = this.opaqueMesh.instanceColor!.array as Float32Array;
    const waterMatArr = this.translucentMesh.instanceMatrix.array as Float32Array;
    const waterColArr = this.translucentMesh.instanceColor!.array as Float32Array;
    const oCoords = this.opaqueCoords;
    const wCoords = this.waterCoords;
    const rgb = this.rgbScratch;

    let opaqueCount = 0;
    let waterCount = 0;

    // Iterate in memory order: idx = x + sx * (z + sz * y)
    let idx = 0;
    for (let y = 0; y < sy; y++) {
      const yInterior = y > 0 && y < sy - 1;
      for (let z = 0; z < sz; z++) {
        const zInterior = z > 0 && z < sz - 1;
        for (let x = 0; x < sx; x++, idx++) {
          const id = matIds[idx];
          if (id === Mat.Air) continue;

          if (isOpaque[id] === 1) {
            // Hidden opaque neighbor culling:
            // Exterior boundary voxels are always kept so glass cross-sections show full strata.
            if (yInterior && zInterior && x > 0 && x < sx - 1) {
              if (
                isOpaque[matIds[idx - 1]] === 1 &&
                isOpaque[matIds[idx + 1]] === 1 &&
                isOpaque[matIds[idx - sx]] === 1 &&
                isOpaque[matIds[idx + sx]] === 1 &&
                isOpaque[matIds[idx - sliceStride]] === 1 &&
                isOpaque[matIds[idx + sliceStride]] === 1
              ) {
                continue;
              }
            }

            this.computeVoxelColor(id, x, y, z, sy, moistArr[idx], nutrArr[idx], metaArr[idx], rgb);

            // Slight organic size variation for mushrooms/moss/leaves keeps silhouette crisp and tactile
            const scaleY = id === Mat.Mushroom ? 0.86 : 1.0;
            const scaleXZ = id === Mat.Mushroom ? 0.82 : 1.0;
            const yOff = id === Mat.Mushroom ? -0.07 : 0.0;

            const m = opaqueCount * 16;
            opaqueMatArr[m] = scaleXZ;
            opaqueMatArr[m + 1] = 0;
            opaqueMatArr[m + 2] = 0;
            opaqueMatArr[m + 3] = 0;
            opaqueMatArr[m + 4] = 0;
            opaqueMatArr[m + 5] = scaleY;
            opaqueMatArr[m + 6] = 0;
            opaqueMatArr[m + 7] = 0;
            opaqueMatArr[m + 8] = 0;
            opaqueMatArr[m + 9] = 0;
            opaqueMatArr[m + 10] = scaleXZ;
            opaqueMatArr[m + 11] = 0;
            opaqueMatArr[m + 12] = x;
            opaqueMatArr[m + 13] = y + yOff;
            opaqueMatArr[m + 14] = z;
            opaqueMatArr[m + 15] = 1;

            const c = opaqueCount * 3;
            opaqueColArr[c] = rgb[0];
            opaqueColArr[c + 1] = rgb[1];
            opaqueColArr[c + 2] = rgb[2];

            oCoords[c] = x;
            oCoords[c + 1] = y;
            oCoords[c + 2] = z;
            glow.array[opaqueCount] = id === Mat.Mushroom ? 230 : 0;
            opaqueCount++;
          } else {
            // Translucent voxel (Water): cull if surrounded on all 6 sides by opaque or identical fluid
            if (yInterior && zInterior && x > 0 && x < sx - 1) {
              const n1 = matIds[idx - 1];
              const n2 = matIds[idx + 1];
              const n3 = matIds[idx - sx];
              const n4 = matIds[idx + sx];
              const n5 = matIds[idx - sliceStride];
              const n6 = matIds[idx + sliceStride];
              if (
                (n1 === id || isOpaque[n1] === 1) &&
                (n2 === id || isOpaque[n2] === 1) &&
                (n3 === id || isOpaque[n3] === 1) &&
                (n4 === id || isOpaque[n4] === 1) &&
                (n5 === id || isOpaque[n5] === 1) &&
                (n6 === id || isOpaque[n6] === 1)
              ) {
                continue;
              }
            }

            this.computeVoxelColor(id, x, y, z, sy, moistArr[idx], nutrArr[idx], metaArr[idx], rgb);

            // Slightly recessed water surface when open to Air above
            const aboveIsAir = y === sy - 1 || matIds[idx + sliceStride] === Mat.Air;
            const syWater = aboveIsAir ? 0.15 + 0.8 * moistArr[idx] / 255 : 0.996;
            const yWaterOff = (syWater - 1) * 0.5;

            const m = waterCount * 16;
            waterMatArr[m] = 0.996;
            waterMatArr[m + 1] = 0;
            waterMatArr[m + 2] = 0;
            waterMatArr[m + 3] = 0;
            waterMatArr[m + 4] = 0;
            waterMatArr[m + 5] = syWater;
            waterMatArr[m + 6] = 0;
            waterMatArr[m + 7] = 0;
            waterMatArr[m + 8] = 0;
            waterMatArr[m + 9] = 0;
            waterMatArr[m + 10] = 0.996;
            waterMatArr[m + 11] = 0;
            waterMatArr[m + 12] = x;
            waterMatArr[m + 13] = y + yWaterOff;
            waterMatArr[m + 14] = z;
            waterMatArr[m + 15] = 1;

            const c = waterCount * 3;
            waterColArr[c] = rgb[0];
            waterColArr[c + 1] = rgb[1];
            waterColArr[c + 2] = rgb[2];

            wCoords[c] = x;
            wCoords[c + 1] = y;
            wCoords[c + 2] = z;
            waterCount++;
          }
        }
      }
    }

    glow.addUpdateRange(0, opaqueCount);
    glow.needsUpdate = true;
    this.opaqueMesh.instanceMatrix.addUpdateRange(0, opaqueCount * 16);
    this.opaqueMesh.instanceColor!.addUpdateRange(0, opaqueCount * 3);
    this.translucentMesh.instanceMatrix.addUpdateRange(0, waterCount * 16);
    this.translucentMesh.instanceColor!.addUpdateRange(0, waterCount * 3);
    this.opaqueMesh.count = opaqueCount;
    this.opaqueMesh.instanceMatrix.needsUpdate = true;
    this.opaqueMesh.instanceColor!.needsUpdate = true;

    this.translucentMesh.count = waterCount;
    this.translucentMesh.instanceMatrix.needsUpdate = true;
    this.translucentMesh.instanceColor!.needsUpdate = true;

    return true;
  }

  /**
   * Computes harmonized botanical linear RGB color into `out[0..2]` with zero allocations.
   */
  private computeVoxelColor(
    id: number,
    x: number,
    y: number,
    z: number,
    sy: number,
    moisture: number,
    nutrients: number,
    meta: number,
    out: Float32Array,
  ): void {
    const h = hashCell(x, y, z);
    const jitter = (h - 0.5) * 0.065;
    const m = moisture / 255;
    const n = nutrients / 255;

    let r = 0.7;
    let g = 0.7;
    let b = 0.7;

    switch (id) {
      case Mat.Soil: {
        // Realistic loam lerp: dry warm terracotta-loam -> moist dark espresso humus
        const dryR = 0.58;
        const dryG = 0.45;
        const dryB = 0.34;
        const wetR = 0.34;
        const wetG = 0.225;
        const wetB = 0.16;
        const richFactor = 1.0 - n * 0.18;
        const strata = 0.96 + 0.04 * Math.sin(y * 0.85 + h * 1.4);
        r = (dryR + (wetR - dryR) * m) * richFactor * strata + jitter * 0.55;
        g = (dryG + (wetG - dryG) * m) * richFactor * strata + jitter * 0.45;
        b = (dryB + (wetB - dryB) * m) * richFactor * strata + jitter * 0.35;
        break;
      }
      case Mat.Moss: {
        // Harmonized velvety botanical moss green, yellowing toward dry ochre as stress (meta) rises
        const lush = 0.35 + 0.65 * m;
        const stress = Math.min(1, meta / 200);
        const br = 0.39 + 0.13 * lush + jitter * 1.4;
        const bg = 0.55 + 0.17 * lush + jitter * 1.35;
        const bb = 0.27 + 0.04 * lush + jitter * 0.45;
        r = br + (0.60 - br) * stress * 0.82;
        g = bg + (0.47 - bg) * stress * 0.82;
        b = bb + (0.21 - bb) * stress * 0.82;
        break;
      }
      case Mat.Leaf: {
        // Botanical forest foliage with canopy gradient + stress yellowing/browning
        const canopy = Math.min(1, y / Math.max(1, sy - 1));
        const stress = Math.min(1, meta / 200);
        const br = 0.27 + canopy * 0.08 + jitter * 0.7;
        const bg = 0.48 + canopy * 0.11 + jitter * 0.9;
        const bb = 0.24 + canopy * 0.04 + jitter * 0.45;
        r = br + (0.59 - br) * stress * 0.84;
        g = bg + (0.45 - bg) * stress * 0.84;
        b = bb + (0.20 - bb) * stress * 0.84;
        break;
      }
      case Mat.Stem: {
        // Warm woody olive-bark shifting brittle pale brown when stressed
        const stress = Math.min(1, meta / 200);
        const br = 0.40 + jitter * 0.5;
        const bg = 0.32 + jitter * 0.45;
        const bb = 0.23 + jitter * 0.35;
        r = br + (0.42 - br) * stress * 0.65;
        g = bg + (0.31 - bg) * stress * 0.65;
        b = bb + (0.21 - bb) * stress * 0.65;
        break;
      }
      case Mat.Stone: {
        // Cool-warm botanical slate stone, subtly darker when damp
        const wetDark = 1.0 - m * 0.16;
        const vein = h > 0.82 ? -0.05 : h < 0.16 ? 0.04 : 0;
        r = (0.46 + vein) * wetDark + jitter * 0.45;
        g = (0.49 + vein) * wetDark + jitter * 0.45;
        b = (0.50 + vein) * wetDark + jitter * 0.45;
        break;
      }
      case Mat.Gravel: {
        // River-pebble warm slate-taupe with crisp per-cell pebble variety
        const wetDark = 1.0 - m * 0.15;
        const pebble = (h - 0.5) * 0.14;
        r = (0.57 + pebble) * wetDark;
        g = (0.55 + pebble * 0.95) * wetDark;
        b = (0.51 + pebble * 0.85) * wetDark;
        break;
      }
      case Mat.Water: {
        // Clear mineral cerulean-slate blue
        const depthTint = 0.88 + 0.12 * Math.min(1, y / Math.max(1, sy * 0.5));
        r = 0.30 * depthTint + jitter * 0.25;
        g = 0.69 * depthTint + jitter * 0.3;
        b = 0.72 * depthTint + jitter * 0.3;
        break;
      }
      case Mat.Mycelium: {
        // Pale ivory hyphae; surges into bright cottony white-cream during mold bloom
        if (this.moldBloom) {
          r = 0.95 + jitter * 0.22;
          g = 0.96 + jitter * 0.22;
          b = 0.92 + jitter * 0.22;
        } else {
          r = 0.86 + jitter * 0.35;
          g = 0.82 + jitter * 0.35;
          b = 0.74 + jitter * 0.35;
        }
        break;
      }
      case Mat.Mushroom: {
        const rim = (meta & 1) * 0.1;
        r = 0.40 + rim + jitter;
        g = 0.83 + rim * 0.6 + jitter;
        b = 0.75 + rim + jitter;
        break;
      }
      case Mat.OrganicMatter: {
        // Rich decaying leaf-litter / peat
        const wetDark = 1.0 - m * 0.25;
        r = 0.34 * wetDark + jitter * 0.5;
        g = 0.24 * wetDark + jitter * 0.4;
        b = 0.16 * wetDark + jitter * 0.3;
        break;
      }
      case Mat.Root: {
        // Warm fibrous ochre-tan root
        r = 0.64 + jitter * 0.5;
        g = 0.49 + jitter * 0.45;
        b = 0.33 + jitter * 0.35;
        break;
      }
      default: {
        const def = materials[id];
        const hex = def ? def.color : 0x999999;
        r = ((hex >> 16) & 255) / 255 + jitter * 0.4;
        g = ((hex >> 8) & 255) / 255 + jitter * 0.4;
        b = (hex & 255) / 255 + jitter * 0.4;
        break;
      }
    }

    out[0] = srgbToLinear(r);
    out[1] = srgbToLinear(g);
    out[2] = srgbToLinear(b);
  }

  public update(deltaSeconds: number): void {
    this.waterPhase += deltaSeconds * 1.4;
    this.waterMat.opacity = 0.70 + Math.sin(this.waterPhase) * 0.025;
  }

  public resolveHit(hit: THREE.Intersection): VoxelPickResult | null {
    const id = hit.instanceId;
    if (id === undefined || id < 0) return null;

    let coords: Uint32Array;
    if (hit.object === this.opaqueMesh) {
      coords = this.opaqueCoords;
    } else if (hit.object === this.translucentMesh) {
      coords = this.waterCoords;
    } else {
      return null;
    }

    const base = id * 3;
    const x = coords[base];
    const y = coords[base + 1];
    const z = coords[base + 2];

    const normal = hit.face?.normal;
    const nx = normal ? Math.round(normal.x) : 0;
    const ny = normal ? Math.round(normal.y) : 1;
    const nz = normal ? Math.round(normal.z) : 0;

    return { x, y, z, nx, ny, nz };
  }

  public dispose(): void {
    this.opaqueMesh.dispose();
    this.translucentMesh.dispose();
    this.opaqueGeo.dispose();
    this.waterGeo.dispose();
    this.opaqueMat.dispose();
    this.waterMat.dispose();
    this.voxelTex.dispose();
  }
}
