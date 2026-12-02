import * as THREE from 'three';
import { traits, type Agent } from '../agents/fauna';
import type { World } from '../core/world';
import { Mat } from '../materials/registry';

interface AgentVisual {
  vx: number;
  vy: number;
  vz: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  yaw: number;
  pitch: number;
  phase: number;
  hopProgress: number;
  /** Grid distance of the latest move; leaps, flights and dragline drops span several cells. */
  hopSpan: number;
  seenFrame: number;
}

interface FaunaLayer {
  readonly mesh: THREE.InstancedMesh;
  readonly agents: (Agent | null)[];
  readonly capacity: number;
  count: number;
}

interface VoxelPart {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
  rx?: number;
  ry?: number;
  rz?: number;
}

const WORM_SEGMENTS = 4;

/** Fast approximate sRGB [0..1] -> Linear [0..1] conversion. */
function srgbToLinear(c: number): number {
  const clamped = c < 0 ? 0 : c > 1 ? 1 : c;
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

/**
 * Builds a single merged indexed BufferGeometry from colored voxel boxes
 * with baked directional per-face shading (runs once at startup).
 */
function buildVoxelModel(parts: readonly VoxelPart[]): THREE.BufferGeometry {
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const srcPos = unitBox.attributes.position;
  const srcNorm = unitBox.attributes.normal;
  const srcIdx = unitBox.index!;
  const vertsPerBox = srcPos.count;
  const idxPerBox = srcIdx.count;

  const partCount = parts.length;
  const positions = new Float32Array(partCount * vertsPerBox * 3);
  const normals = new Float32Array(partCount * vertsPerBox * 3);
  const colors = new Float32Array(partCount * vertsPerBox * 3);
  const indices = new Uint16Array(partCount * idxPerBox);

  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let p = 0; p < partCount; p++) {
    const part = parts[p];
    pos.set(part.x, part.y, part.z);
    euler.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0);
    quat.setFromEuler(euler);
    scale.set(part.sx, part.sy, part.sz);
    mat.compose(pos, quat, scale);

    const baseR = srgbToLinear(((part.color >> 16) & 255) / 255);
    const baseG = srgbToLinear(((part.color >> 8) & 255) / 255);
    const baseB = srgbToLinear((part.color & 255) / 255);

    const vOffset = p * vertsPerBox;
    for (let i = 0; i < vertsPerBox; i++) {
      v.set(srcPos.getX(i), srcPos.getY(i), srcPos.getZ(i)).applyMatrix4(mat);
      n.set(srcNorm.getX(i), srcNorm.getY(i), srcNorm.getZ(i)).applyQuaternion(quat).normalize();

      let shadeR = 1.0;
      let shadeG = 1.0;
      let shadeB = 1.0;
      if (n.y > 0.5) {
        shadeR = 1.07;
        shadeG = 1.07;
        shadeB = 1.04;
      } else if (n.y < -0.5) {
        shadeR = 0.66;
        shadeG = 0.67;
        shadeB = 0.70;
      } else if (n.x > 0.5) {
        shadeR = 0.96;
        shadeG = 0.95;
        shadeB = 0.93;
      } else if (n.z > 0.5) {
        shadeR = 0.92;
        shadeG = 0.92;
        shadeB = 0.91;
      } else if (n.x < -0.5) {
        shadeR = 0.81;
        shadeG = 0.82;
        shadeB = 0.85;
      } else {
        shadeR = 0.77;
        shadeG = 0.79;
        shadeB = 0.82;
      }

      const out = (vOffset + i) * 3;
      positions[out] = v.x;
      positions[out + 1] = v.y;
      positions[out + 2] = v.z;

      normals[out] = n.x;
      normals[out + 1] = n.y;
      normals[out + 2] = n.z;

      colors[out] = baseR * shadeR;
      colors[out + 1] = baseG * shadeG;
      colors[out + 2] = baseB * shadeB;
    }

    const iOffset = p * idxPerBox;
    for (let i = 0; i < idxPerBox; i++) {
      indices[iOffset + i] = srcIdx.getX(i) + vOffset;
    }
  }

  unitBox.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/** Isopod: arched segmented pillbug facing +Z, feet resting at y = 0. */
function buildIsopodGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    // Segmented domed carapace plates
    { x: 0, y: 0.10, z: 0.12, sx: 0.27, sy: 0.11, sz: 0.10, color: 0x77838c },
    { x: 0, y: 0.115, z: 0.02, sx: 0.30, sy: 0.125, sz: 0.10, color: 0x647079 },
    { x: 0, y: 0.11, z: -0.08, sx: 0.29, sy: 0.12, sz: 0.10, color: 0x77838c },
    { x: 0, y: 0.09, z: -0.17, sx: 0.24, sy: 0.10, sz: 0.09, color: 0x606b74 },
    // Pale lateral carapace rim
    { x: 0, y: 0.055, z: -0.02, sx: 0.33, sy: 0.035, sz: 0.36, color: 0x919ba3 },
    // Head + tiny dark eyes
    { x: 0, y: 0.075, z: 0.20, sx: 0.20, sy: 0.08, sz: 0.08, color: 0x5c6770 },
    { x: -0.055, y: 0.09, z: 0.24, sx: 0.03, sy: 0.03, sz: 0.025, color: 0x1b1f22 },
    { x: 0.055, y: 0.09, z: 0.24, sx: 0.03, sy: 0.03, sz: 0.025, color: 0x1b1f22 },
    // V-angled antennae
    { x: -0.065, y: 0.075, z: 0.285, sx: 0.025, sy: 0.025, sz: 0.10, color: 0x4f5961, ry: -0.38 },
    { x: 0.065, y: 0.075, z: 0.285, sx: 0.025, sy: 0.025, sz: 0.10, color: 0x4f5961, ry: 0.38 },
    // 3 pairs of tiny legs touching y = 0
    { x: -0.16, y: 0.025, z: 0.10, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
    { x: 0.16, y: 0.025, z: 0.10, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
    { x: -0.165, y: 0.025, z: -0.01, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
    { x: 0.165, y: 0.025, z: -0.01, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
    { x: -0.155, y: 0.025, z: -0.12, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
    { x: 0.155, y: 0.025, z: -0.12, sx: 0.04, sy: 0.05, sz: 0.03, color: 0x8e969d },
  ]);
}

/** Curled isopod: compact armored roly-poly ball resting at y = 0. */
function buildIsopodCurledGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    { x: 0, y: 0.12, z: 0, sx: 0.25, sy: 0.17, sz: 0.24, color: 0x6c7881 },
    { x: 0, y: 0.21, z: 0, sx: 0.20, sy: 0.06, sz: 0.19, color: 0x7d8992 },
    { x: 0, y: 0.035, z: 0, sx: 0.19, sy: 0.07, sz: 0.18, color: 0x525c64 },
    // Armored plate bands
    { x: 0, y: 0.135, z: 0.06, sx: 0.265, sy: 0.14, sz: 0.035, color: 0x56616a },
    { x: 0, y: 0.14, z: -0.04, sx: 0.265, sy: 0.14, sz: 0.035, color: 0x56616a },
    { x: 0, y: 0.22, z: 0.01, sx: 0.21, sy: 0.03, sz: 0.04, color: 0x56616a },
  ]);
}

/** Earthworm segment: ringed capsule-like voxel centered at y = 0 (tinted per-instance). */
function buildWormSegmentGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    { x: 0, y: 0, z: 0, sx: 0.155, sy: 0.135, sz: 0.20, color: 0xffffff },
    { x: 0, y: 0, z: 0, sx: 0.125, sy: 0.11, sz: 0.24, color: 0xededed },
  ]);
}

/** Aphid: plump pear-shaped chartreuse sap-drinker with rear cornicles, feet at y = 0. */
function buildAphidGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    // Plump pear-shaped abdomen
    { x: 0, y: 0.115, z: -0.04, sx: 0.19, sy: 0.14, sz: 0.18, color: 0x95d44a },
    { x: 0, y: 0.19, z: -0.04, sx: 0.13, sy: 0.045, sz: 0.13, color: 0xb1e860 },
    { x: 0, y: 0.095, z: -0.145, sx: 0.11, sy: 0.085, sz: 0.06, color: 0x82c23c },
    // Signature rear cornicles ("tailpipes")
    { x: -0.055, y: 0.175, z: -0.12, sx: 0.024, sy: 0.075, sz: 0.024, color: 0x5c9626, rx: -0.55 },
    { x: 0.055, y: 0.175, z: -0.12, sx: 0.024, sy: 0.075, sz: 0.024, color: 0x5c9626, rx: -0.55 },
    // Head + ruby-dark eyes
    { x: 0, y: 0.10, z: 0.085, sx: 0.115, sy: 0.095, sz: 0.095, color: 0x83c43e },
    { x: -0.052, y: 0.115, z: 0.125, sx: 0.028, sy: 0.028, sz: 0.024, color: 0x331414 },
    { x: 0.052, y: 0.115, z: 0.125, sx: 0.028, sy: 0.028, sz: 0.024, color: 0x331414 },
    // Swept antennae
    { x: -0.048, y: 0.13, z: 0.165, sx: 0.02, sy: 0.02, sz: 0.09, color: 0x6aa630, rx: -0.25, ry: -0.35 },
    { x: 0.048, y: 0.13, z: 0.165, sx: 0.02, sy: 0.02, sz: 0.09, color: 0x6aa630, rx: -0.25, ry: 0.35 },
    // 3 pairs of delicate legs touching y = 0
    { x: -0.095, y: 0.03, z: 0.05, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: 0.22 },
    { x: 0.095, y: 0.03, z: 0.05, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: -0.22 },
    { x: -0.105, y: 0.03, z: -0.02, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: 0.25 },
    { x: 0.105, y: 0.03, z: -0.02, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: -0.25 },
    { x: -0.095, y: 0.03, z: -0.09, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: 0.22 },
    { x: 0.095, y: 0.03, z: -0.09, sx: 0.026, sy: 0.06, sz: 0.026, color: 0x6ea834, rz: -0.22 },
  ]);
}

/** Snail: soft cream body with tall eye-stalks and coiled chestnut-amber shell, foot at y = 0. */
function buildSnailGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    // Soft muscular foot & tapered tail
    { x: 0, y: 0.035, z: 0.02, sx: 0.17, sy: 0.07, sz: 0.48, color: 0xd9c7a3 },
    { x: 0, y: 0.025, z: -0.24, sx: 0.11, sy: 0.05, sz: 0.10, color: 0xcab690 },
    // Upturned head
    { x: 0, y: 0.085, z: 0.205, sx: 0.135, sy: 0.10, sz: 0.13, color: 0xdfcda9 },
    // Tall eye-stalks + dark eyes
    { x: -0.044, y: 0.18, z: 0.255, sx: 0.028, sy: 0.11, sz: 0.028, color: 0xd4c09b, rx: 0.30, rz: 0.12 },
    { x: 0.044, y: 0.18, z: 0.255, sx: 0.028, sy: 0.11, sz: 0.028, color: 0xd4c09b, rx: 0.30, rz: -0.12 },
    { x: -0.052, y: 0.23, z: 0.275, sx: 0.034, sy: 0.034, sz: 0.034, color: 0x1c1815 },
    { x: 0.052, y: 0.23, z: 0.275, sx: 0.034, sy: 0.034, sz: 0.034, color: 0x1c1815 },
    // Lower sensory feelers
    { x: -0.042, y: 0.065, z: 0.285, sx: 0.022, sy: 0.022, sz: 0.065, color: 0xc6b18b, ry: -0.25 },
    { x: 0.042, y: 0.065, z: 0.285, sx: 0.022, sy: 0.022, sz: 0.065, color: 0xc6b18b, ry: 0.25 },
    // Coiled spiral voxel shell
    { x: 0, y: 0.175, z: -0.05, sx: 0.27, sy: 0.22, sz: 0.27, color: 0xa86b3e },
    { x: 0, y: 0.195, z: -0.06, sx: 0.295, sy: 0.075, sz: 0.21, color: 0x7b4725 },
    { x: 0, y: 0.305, z: -0.06, sx: 0.21, sy: 0.09, sz: 0.21, color: 0xc48752 },
    // Asymmetric spiral whorl bosses on sides
    { x: 0.145, y: 0.20, z: -0.06, sx: 0.065, sy: 0.13, sz: 0.13, color: 0x6b3c1f },
    { x: 0.17, y: 0.20, z: -0.06, sx: 0.04, sy: 0.07, sz: 0.07, color: 0xd69b66 },
    { x: -0.14, y: 0.195, z: -0.06, sx: 0.045, sy: 0.11, sz: 0.11, color: 0x8e5630 },
  ]);
}

/** Jumping spider: fuzzy salticid with big glossy eyes & 8 splayed legs, feet at y = 0. */
function buildSpiderGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    // Blocky cephalothorax & fuzzy crown tuft
    { x: 0, y: 0.125, z: 0.075, sx: 0.21, sy: 0.135, sz: 0.17, color: 0x453831 },
    { x: 0, y: 0.20, z: 0.065, sx: 0.15, sy: 0.035, sz: 0.11, color: 0xa6896d },
    // Signature big glossy forward-facing eyes + cute white specular glints
    { x: -0.042, y: 0.135, z: 0.165, sx: 0.056, sy: 0.056, sz: 0.028, color: 0x111317 },
    { x: 0.042, y: 0.135, z: 0.165, sx: 0.056, sy: 0.056, sz: 0.028, color: 0x111317 },
    { x: -0.033, y: 0.148, z: 0.181, sx: 0.018, sy: 0.018, sz: 0.012, color: 0xf2f6fa },
    { x: 0.033, y: 0.148, z: 0.181, sx: 0.018, sy: 0.018, sz: 0.012, color: 0xf2f6fa },
    // Secondary flanking front eyes
    { x: -0.09, y: 0.14, z: 0.155, sx: 0.036, sy: 0.036, sz: 0.025, color: 0x15181d },
    { x: 0.09, y: 0.14, z: 0.155, sx: 0.036, sy: 0.036, sz: 0.025, color: 0x15181d },
    // Fuzzy front pedipalps
    { x: -0.052, y: 0.08, z: 0.175, sx: 0.038, sy: 0.048, sz: 0.055, color: 0x8f745c },
    { x: 0.052, y: 0.08, z: 0.175, sx: 0.038, sy: 0.048, sz: 0.055, color: 0x8f745c },
    // Rounded fuzzy abdomen + cream chevron spots
    { x: 0, y: 0.135, z: -0.105, sx: 0.195, sy: 0.135, sz: 0.19, color: 0x524239 },
    { x: -0.044, y: 0.205, z: -0.09, sx: 0.048, sy: 0.025, sz: 0.052, color: 0xc2a586 },
    { x: 0.044, y: 0.205, z: -0.09, sx: 0.048, sy: 0.025, sz: 0.052, color: 0xc2a586 },
    { x: 0, y: 0.205, z: -0.155, sx: 0.075, sy: 0.025, sz: 0.045, color: 0xc2a586 },
    // 4 pairs of bent splayed legs touching y = 0
    // Pair 1 (front, slightly thicker)
    { x: -0.145, y: 0.095, z: 0.12, sx: 0.11, sy: 0.035, sz: 0.038, color: 0x3b302a, ry: 0.45, rz: 0.35 },
    { x: -0.195, y: 0.045, z: 0.155, sx: 0.034, sy: 0.10, sz: 0.034, color: 0x7d6550, rz: 0.22 },
    { x: 0.145, y: 0.095, z: 0.12, sx: 0.11, sy: 0.035, sz: 0.038, color: 0x3b302a, ry: -0.45, rz: -0.35 },
    { x: 0.195, y: 0.045, z: 0.155, sx: 0.034, sy: 0.10, sz: 0.034, color: 0x7d6550, rz: -0.22 },
    // Pair 2 (mid-front)
    { x: -0.155, y: 0.09, z: 0.05, sx: 0.11, sy: 0.03, sz: 0.03, color: 0x3b302a, ry: 0.15, rz: 0.32 },
    { x: -0.21, y: 0.045, z: 0.06, sx: 0.03, sy: 0.095, sz: 0.03, color: 0x6b5644, rz: 0.24 },
    { x: 0.155, y: 0.09, z: 0.05, sx: 0.11, sy: 0.03, sz: 0.03, color: 0x3b302a, ry: -0.15, rz: -0.32 },
    { x: 0.21, y: 0.045, z: 0.06, sx: 0.03, sy: 0.095, sz: 0.03, color: 0x6b5644, rz: -0.24 },
    // Pair 3 (mid-back)
    { x: -0.155, y: 0.09, z: -0.02, sx: 0.11, sy: 0.03, sz: 0.03, color: 0x3b302a, ry: -0.18, rz: 0.32 },
    { x: -0.21, y: 0.045, z: -0.04, sx: 0.03, sy: 0.095, sz: 0.03, color: 0x6b5644, rz: 0.24 },
    { x: 0.155, y: 0.09, z: -0.02, sx: 0.11, sy: 0.03, sz: 0.03, color: 0x3b302a, ry: 0.18, rz: -0.32 },
    { x: 0.21, y: 0.045, z: -0.04, sx: 0.03, sy: 0.095, sz: 0.03, color: 0x6b5644, rz: -0.24 },
    // Pair 4 (rear)
    { x: -0.145, y: 0.09, z: -0.095, sx: 0.11, sy: 0.032, sz: 0.032, color: 0x3b302a, ry: -0.45, rz: 0.32 },
    { x: -0.195, y: 0.045, z: -0.14, sx: 0.032, sy: 0.095, sz: 0.032, color: 0x7d6550, rz: 0.22 },
    { x: 0.145, y: 0.09, z: -0.095, sx: 0.11, sy: 0.032, sz: 0.032, color: 0x3b302a, ry: 0.45, rz: -0.32 },
    { x: 0.195, y: 0.045, z: -0.14, sx: 0.032, sy: 0.095, sz: 0.032, color: 0x7d6550, rz: -0.22 },
  ]);
}

/** Dart frog: vibrant jewel-toned aposematic frog with dark spots & folded legs, feet at y = 0. */
function buildFrogGeo(): THREE.BufferGeometry {
  return buildVoxelModel([
    // Sloped upright torso & rump
    { x: 0, y: 0.17, z: 0.035, sx: 0.25, sy: 0.155, sz: 0.23, color: 0x2cd4c6, rx: -0.20 },
    { x: 0, y: 0.12, z: -0.115, sx: 0.23, sy: 0.125, sz: 0.17, color: 0x22b8ad, rx: 0.16 },
    // Soft pale throat / belly
    { x: 0, y: 0.095, z: 0.075, sx: 0.19, sy: 0.06, sz: 0.18, color: 0x9cf2e8 },
    // Broad snout & head
    { x: 0, y: 0.215, z: 0.165, sx: 0.235, sy: 0.115, sz: 0.155, color: 0x35e0d1 },
    { x: 0, y: 0.195, z: 0.235, sx: 0.17, sy: 0.075, sz: 0.06, color: 0x2dc9bc },
    // Prominent raised eye bumps + dark glossy pupils + golden glints
    { x: -0.085, y: 0.285, z: 0.165, sx: 0.075, sy: 0.065, sz: 0.075, color: 0x3be8d8 },
    { x: 0.085, y: 0.285, z: 0.165, sx: 0.075, sy: 0.065, sz: 0.075, color: 0x3be8d8 },
    { x: -0.095, y: 0.29, z: 0.198, sx: 0.048, sy: 0.048, sz: 0.03, color: 0x13171d },
    { x: 0.095, y: 0.29, z: 0.198, sx: 0.048, sy: 0.048, sz: 0.03, color: 0x13171d },
    { x: -0.086, y: 0.302, z: 0.212, sx: 0.018, sy: 0.018, sz: 0.012, color: 0xf5d66b },
    { x: 0.086, y: 0.302, z: 0.212, sx: 0.018, sy: 0.018, sz: 0.012, color: 0xf5d66b },
    // Signature dark obsidian dart-frog spots on back & flanks
    { x: -0.065, y: 0.25, z: 0.05, sx: 0.06, sy: 0.028, sz: 0.065, color: 0x1a1f26, rx: -0.20 },
    { x: 0.06, y: 0.24, z: -0.01, sx: 0.065, sy: 0.028, sz: 0.065, color: 0x1a1f26, rx: -0.15 },
    { x: -0.04, y: 0.195, z: -0.11, sx: 0.06, sy: 0.028, sz: 0.06, color: 0x1a1f26, rx: 0.16 },
    { x: 0.07, y: 0.18, z: -0.15, sx: 0.05, sy: 0.028, sz: 0.055, color: 0x1a1f26, rx: 0.16 },
    { x: 0, y: 0.272, z: 0.145, sx: 0.055, sy: 0.024, sz: 0.055, color: 0x1a1f26 },
    // Folded muscular hind legs + webbed feet at y = 0
    { x: -0.16, y: 0.11, z: -0.095, sx: 0.09, sy: 0.10, sz: 0.16, color: 0x1b9da3, rx: 0.32 },
    { x: 0.16, y: 0.11, z: -0.095, sx: 0.09, sy: 0.10, sz: 0.16, color: 0x1b9da3, rx: 0.32 },
    { x: -0.19, y: 0.055, z: -0.06, sx: 0.06, sy: 0.065, sz: 0.14, color: 0x17878f, rx: -0.25 },
    { x: 0.19, y: 0.055, z: -0.06, sx: 0.06, sy: 0.065, sz: 0.14, color: 0x17878f, rx: -0.25 },
    { x: -0.195, y: 0.015, z: -0.01, sx: 0.09, sy: 0.03, sz: 0.10, color: 0x1a1f26 },
    { x: 0.195, y: 0.015, z: -0.01, sx: 0.09, sy: 0.03, sz: 0.10, color: 0x1a1f26 },
    // Sturdy front legs propping chest up, feet at y = 0
    { x: -0.14, y: 0.095, z: 0.135, sx: 0.055, sy: 0.16, sz: 0.055, color: 0x1ea8ad, rz: 0.15 },
    { x: 0.14, y: 0.095, z: 0.135, sx: 0.055, sy: 0.16, sz: 0.055, color: 0x1ea8ad, rz: -0.15 },
    { x: -0.155, y: 0.015, z: 0.165, sx: 0.075, sy: 0.03, sz: 0.075, color: 0x1a1f26 },
    { x: 0.155, y: 0.015, z: 0.165, sx: 0.075, sy: 0.03, sz: 0.075, color: 0x1a1f26 },
  ]);
}

function shortestAngleDelta(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function computeAgeScale(age: number, maxAge: number): number {
  const maturity = Math.min(1, Math.max(0, age / maxAge) / 0.28);
  // Smooth ease-out from 0.56x juvenile to 1.0x adult
  return 0.56 + 0.44 * (maturity * (2 - maturity));
}

function updateMeshBuffers(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  if (count > 0) {
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, count * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }
}

export class FaunaRenderer {
  public readonly group = new THREE.Group();
  public readonly pickTargets: readonly THREE.InstancedMesh[];

  private readonly matteMat: THREE.MeshStandardMaterial;
  private readonly moistMat: THREE.MeshStandardMaterial;

  private readonly layers: FaunaLayer[] = [];
  private readonly isopod: FaunaLayer;
  private readonly isopodCurled: FaunaLayer;
  private readonly worm: FaunaLayer;
  private readonly aphid: FaunaLayer;
  private readonly snail: FaunaLayer;
  private readonly spider: FaunaLayer;
  private readonly frog: FaunaLayer;

  private readonly meshToAgents = new Map<THREE.Object3D, (Agent | null)[]>();
  private readonly visuals = new Map<Agent, AgentVisual>();
  private frameCounter = 0;
  private elapsed = 0;
  private lastSx = -1;
  private lastSy = -1;
  private lastSz = -1;

  // Reusable scratch objects (zero per-frame allocations)
  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();

  constructor() {
    this.group.name = 'Microfauna';

    this.matteMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      roughness: 0.66,
      metalness: 0.05,
    });

    this.moistMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.04,
    });

    this.isopod = this.createLayer(buildIsopodGeo(), this.matteMat, traits.isopod.cap);
    this.isopodCurled = this.createLayer(buildIsopodCurledGeo(), this.matteMat, traits.isopod.cap);
    this.worm = this.createLayer(
      buildWormSegmentGeo(),
      this.moistMat,
      traits.earthworm.cap * WORM_SEGMENTS,
      false,
    );
    this.aphid = this.createLayer(buildAphidGeo(), this.matteMat, traits.aphid.cap);
    this.snail = this.createLayer(buildSnailGeo(), this.moistMat, traits.snail.cap);
    this.spider = this.createLayer(buildSpiderGeo(), this.matteMat, traits.spider.cap);
    this.frog = this.createLayer(buildFrogGeo(), this.moistMat, traits.frog.cap);

    this.pickTargets = this.layers.map((layer) => layer.mesh);
  }

  private createLayer(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    capacity: number,
    castShadow = true,
  ): FaunaLayer {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    const agents = new Array<Agent | null>(capacity).fill(null);
    const layer: FaunaLayer = { mesh, agents, capacity, count: 0 };
    this.layers.push(layer);
    this.meshToAgents.set(mesh, agents);
    this.group.add(mesh);
    return layer;
  }

  private pushInstance(layer: FaunaLayer, agent: Agent): void {
    this.dummy.updateMatrix();
    const idx = layer.count++;
    layer.mesh.setMatrixAt(idx, this.dummy.matrix);
    layer.mesh.setColorAt(idx, this.colorScratch);
    layer.agents[idx] = agent;
  }

  private ensureBoundingSpheres(sx: number, sy: number, sz: number): void {
    if (sx === this.lastSx && sy === this.lastSy && sz === this.lastSz) return;
    this.lastSx = sx;
    this.lastSy = sy;
    this.lastSz = sz;

    const cx = (sx - 1) * 0.5;
    const cy = (sy - 1) * 0.5;
    const cz = (sz - 1) * 0.5;
    const radius = Math.hypot(sx, sy, sz) * 0.5 + 1.5;

    for (let i = 0; i < this.layers.length; i++) {
      const mesh = this.layers[i].mesh;
      if (!mesh.boundingSphere) {
        mesh.boundingSphere = new THREE.Sphere();
      }
      mesh.boundingSphere.center.set(cx, cy, cz);
      mesh.boundingSphere.radius = radius;
    }
  }

  public update(world: World, deltaSeconds: number): void {
    const dt = Math.min(0.1, Math.max(0.001, deltaSeconds));
    this.elapsed += dt;
    this.frameCounter++;

    const sx = world.sx;
    const sy = world.sy;
    const sz = world.sz;

    // Align with voxel grid center convention
    this.group.position.set(-(sx - 1) * 0.5, 0.5, -(sz - 1) * 0.5);
    this.ensureBoundingSpheres(sx, sy, sz);

    const agents = world.agents;
    const baseLerpRate = Math.min(1, dt * 7.5);

    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].count = 0;
    }

    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i];
      if (!agent.alive) continue;

      const kind = agent.kind;
      const state = agent.state;
      const isHunting = state === 'hunting';
      const isFleeing = state === 'fleeing';
      const isResting = state === 'resting';

      let vis = this.visuals.get(agent);
      if (!vis) {
        vis = {
          vx: agent.x,
          vy: agent.y,
          vz: agent.z,
          targetX: agent.x,
          targetY: agent.y,
          targetZ: agent.z,
          yaw: agent.facing,
          pitch: 0,
          phase: i * 1.73,
          hopProgress: 1,
          hopSpan: 0,
          seenFrame: this.frameCounter,
        };
        this.visuals.set(agent, vis);
      } else {
        vis.seenFrame = this.frameCounter;

        // Detect discrete grid step for hop arcs
        if (agent.x !== vis.targetX || agent.y !== vis.targetY || agent.z !== vis.targetZ) {
          vis.hopSpan = Math.hypot(agent.x - vis.vx, agent.y - vis.vy, agent.z - vis.vz);
          vis.targetX = agent.x;
          vis.targetY = agent.y;
          vis.targetZ = agent.z;
          vis.hopProgress = 0;
        }

        const dx = agent.x - vis.vx;
        const dy = agent.y - vis.vy;
        const dz = agent.z - vis.vz;
        const horizDist = Math.hypot(dx, dz);

        vis.yaw += shortestAngleDelta(agent.facing, vis.yaw) * Math.min(1, dt * 11);

        if (Math.abs(dy) > 0.02) {
          vis.pitch += (Math.atan2(dy, Math.max(0.25, horizDist)) - vis.pitch) * Math.min(1, dt * 8);
        } else {
          vis.pitch *= Math.max(0, 1 - dt * 4);
        }

        const speedMult = isHunting || isFleeing ? 1.45 : kind === 'snail' ? 0.55 : 1.0;
        const lerp = Math.min(1, baseLerpRate * speedMult);
        vis.vx += dx * lerp;
        vis.vy += dy * lerp;
        vis.vz += dz * lerp;

        if (vis.hopProgress < 1) {
          const hopRate = isHunting || isFleeing ? 4.8 : 3.2;
          // Long leaps take a little longer so the arc stays readable.
          vis.hopProgress = Math.min(1, vis.hopProgress + dt * hopRate / Math.max(1, vis.hopSpan * 0.5));
        }
      }

      const cx = Math.max(0, Math.min(sx - 1, Math.round(agent.x)));
      const cy = Math.max(0, Math.min(sy - 1, Math.round(agent.y)));
      const cz = Math.max(0, Math.min(sz - 1, Math.round(agent.z)));
      const cellMat = world.get(cx, cy, cz);
      const inSolid = cellMat !== Mat.Air && cellMat !== Mat.Water;

      const sizeScale = computeAgeScale(agent.age, agent.maxAge);
      const energyFrac = Math.max(0, Math.min(1, agent.energy / agent.maxEnergy));
      const vigor = 0.88 + energyFrac * 0.12;

      // Multi-cell moves (pounce, aphid flight, dragline drop) follow a visible arc
      // instead of gliding along the ground; single steps keep their own hop.
      const leapLift = kind !== 'earthworm' && vis.hopSpan > 1.5 && vis.hopProgress < 1
        ? Math.sin(vis.hopProgress * Math.PI) * Math.min(1.1, 0.2 * vis.hopSpan)
        : 0;
      let px = vis.vx;
      const py = (inSolid ? vis.vy : vis.vy - 0.5) + leapLift;
      let pz = vis.vz;
      if (inSolid) {
        if (cx === sx - 1) px = sx - 1 + 0.51;
        else if (cx === 0) px = -0.51;
        else if (cz === sz - 1) pz = sz - 1 + 0.51;
        else if (cz === 0) pz = -0.51;
      }

      switch (kind) {
        case 'isopod': {
          const tint = (0.93 + ((i * 37) % 10) * 0.016) * vigor;
          this.colorScratch.setRGB(tint, tint * 1.01, tint * 1.03);

          if (isResting) {
            if (this.isopodCurled.count >= this.isopodCurled.capacity) break;
            const rock = Math.sin(this.elapsed * 3.0 + vis.phase) * 0.06;
            this.dummy.position.set(px, py, pz);
            this.dummy.rotation.set(rock, vis.yaw, rock * 0.6);
            this.dummy.scale.setScalar(sizeScale);
            this.pushInstance(this.isopodCurled, agent);
          } else {
            if (this.isopod.count >= this.isopod.capacity) break;
            const scurry = Math.sin(this.elapsed * 9.5 + vis.phase) * 0.09;
            this.dummy.position.set(px, py + Math.abs(scurry) * 0.08 * sizeScale, pz);
            this.dummy.rotation.set(0, vis.yaw + scurry, scurry * 0.4);
            this.dummy.scale.setScalar(sizeScale);
            this.pushInstance(this.isopod, agent);
          }
          break;
        }

        case 'earthworm': {
          if (this.worm.count + WORM_SEGMENTS > this.worm.capacity) break;

          let sliceFace = 0; // 0: interior/surface, 1: +X, 2: -X, 3: +Z, 4: -Z
          if (inSolid) {
            if (cx >= sx - 1) sliceFace = 1;
            else if (cx <= 0) sliceFace = 2;
            else if (cz >= sz - 1) sliceFace = 3;
            else if (cz <= 0) sliceFace = 4;
          }

          const basePhase = this.elapsed * (isResting ? 1.8 : 4.2) + vis.phase;
          const spacing = 0.205 * sizeScale;

          for (let s = 0; s < WORM_SEGMENTS; s++) {
            const t = s - (WORM_SEGMENTS - 1) * 0.5;
            const wiggle = Math.sin(basePhase - s * 1.1) * (isResting ? 0.03 : 0.085) * sizeScale;

            let sxPos = vis.vx;
            let syPos = vis.vy;
            let szPos = vis.vz;
            let rotX = 0;
            let rotY = vis.yaw;
            let scaleX = 1.0;

            if (sliceFace === 1 || sliceFace === 2) {
              const sign = sliceFace === 1 ? 1 : -1;
              sxPos = (sliceFace === 1 ? sx - 1 : 0) + sign * 0.515;
              const angle = vis.pitch * 0.8 + Math.sin(vis.phase) * 0.55;
              syPos = vis.vy + Math.sin(angle) * t * spacing + wiggle;
              szPos = vis.vz + Math.cos(angle) * t * spacing;
              rotX = -angle;
              rotY = 0;
              scaleX = 0.55;
            } else if (sliceFace === 3 || sliceFace === 4) {
              const sign = sliceFace === 3 ? 1 : -1;
              szPos = (sliceFace === 3 ? sz - 1 : 0) + sign * 0.515;
              const angle = vis.pitch * 0.8 + Math.cos(vis.phase) * 0.55;
              syPos = vis.vy + Math.sin(angle) * t * spacing + wiggle;
              sxPos = vis.vx + Math.cos(angle) * t * spacing;
              rotY = Math.PI * 0.5;
              rotX = -angle;
              scaleX = 0.55;
            } else {
              const dirX = Math.sin(vis.yaw);
              const dirZ = Math.cos(vis.yaw);
              sxPos = vis.vx - dirX * t * spacing + dirZ * wiggle;
              syPos = inSolid ? vis.vy : vis.vy - 0.5 + 0.07 * sizeScale;
              szPos = vis.vz - dirZ * t * spacing - dirX * wiggle;
              rotY = vis.yaw + Math.cos(basePhase - s * 1.1) * 0.18;
            }

            const taper = s === 0 || s === WORM_SEGMENTS - 1 ? 0.82 : 1.0;
            this.dummy.position.set(sxPos, syPos, szPos);
            this.dummy.rotation.set(rotX, rotY, 0);
            this.dummy.scale.set(scaleX * taper * sizeScale, taper * sizeScale, sizeScale);

            // Warm pinkish-terracotta annelid with a lighter clitellum band on segment 1
            if (s === 1) {
              this.colorScratch.setRGB(0.86 * vigor, 0.62 * vigor, 0.56 * vigor);
            } else {
              const band = s % 2 === 0 ? 0.0 : -0.05;
              this.colorScratch.setRGB(
                (0.76 + band) * vigor,
                (0.44 + band * 0.7) * vigor,
                (0.40 + band * 0.7) * vigor,
              );
            }
            this.pushInstance(this.worm, agent);
          }
          break;
        }

        case 'aphid': {
          if (this.aphid.count >= this.aphid.capacity) break;

          let hopY = 0;
          let pitchX = 0;
          if (isFleeing || isHunting) {
            const hopCycle = Math.abs(Math.sin(this.elapsed * 9.0 + vis.phase));
            hopY = hopCycle * hopCycle * 0.16 * sizeScale;
            pitchX = -hopCycle * 0.18;
          } else if (vis.hopProgress < 1) {
            hopY = Math.sin(vis.hopProgress * Math.PI) * 0.06 * sizeScale;
          }

          const nibble = isResting ? 0 : Math.sin(this.elapsed * 6.5 + vis.phase) * 0.05;
          this.dummy.position.set(px, py + hopY, pz);
          this.dummy.rotation.set(pitchX + nibble, vis.yaw, nibble * 0.5);
          this.dummy.scale.setScalar(sizeScale);

          const vary = (0.94 + ((i * 29) % 8) * 0.018) * vigor;
          this.colorScratch.setRGB(vary, vary * 1.02, vary * 0.94);
          this.pushInstance(this.aphid, agent);
          break;
        }

        case 'snail': {
          if (this.snail.count >= this.snail.capacity) break;

          const glide = isResting ? 0 : Math.sin(this.elapsed * 2.6 + vis.phase);
          const stretchZ = isResting ? 0.84 : 1.0 + glide * 0.06;
          const stretchY = isResting ? 0.96 : 1.0 - glide * 0.03;
          const sway = isResting ? 0 : Math.sin(this.elapsed * 1.8 + vis.phase) * 0.04;

          this.dummy.position.set(px, py, pz);
          this.dummy.rotation.set(0, vis.yaw, sway);
          this.dummy.scale.set(sizeScale, sizeScale * stretchY, sizeScale * stretchZ);

          const warm = (0.92 + ((i * 41) % 9) * 0.02) * vigor;
          this.colorScratch.setRGB(warm * 1.02, warm, warm * 0.96);
          this.pushInstance(this.snail, agent);
          break;
        }

        case 'spider': {
          if (this.spider.count >= this.spider.capacity) break;

          const stepArc = vis.hopProgress < 1 ? Math.sin(vis.hopProgress * Math.PI) : 0;
          const activeHop = isHunting || isFleeing;
          const bounceWave = activeHop ? Math.abs(Math.sin(this.elapsed * 7.8 + vis.phase)) : 0;
          const hopHeight =
            Math.max(stepArc * 0.24, bounceWave * bounceWave * (isHunting ? 0.30 : 0.24)) *
            sizeScale;

          const pitchTilt =
            stepArc > 0.05
              ? (0.5 - vis.hopProgress) * 0.45
              : activeHop
                ? -bounceWave * 0.24
                : 0;
          const alertTwitch = isResting
            ? 0
            : Math.sin(this.elapsed * 11.0 + vis.phase) > 0.92
              ? 0.14
              : 0;
          const squashY = activeHop ? 1.0 + (bounceWave - 0.35) * 0.14 : 1.0;

          this.dummy.position.set(px, py + hopHeight, pz);
          this.dummy.rotation.set(pitchTilt, vis.yaw + alertTwitch, 0);
          this.dummy.scale.set(sizeScale, sizeScale * squashY, sizeScale);

          const shade = (0.93 + ((i * 53) % 8) * 0.02) * vigor;
          this.colorScratch.setRGB(shade, shade * 0.99, shade * 0.97);
          this.pushInstance(this.spider, agent);
          break;
        }

        case 'frog': {
          if (this.frog.count >= this.frog.capacity) break;

          const stepArc = vis.hopProgress < 1 ? Math.sin(vis.hopProgress * Math.PI) : 0;
          const activeHop = isHunting || isFleeing;
          const bounceWave = activeHop ? Math.abs(Math.sin(this.elapsed * 6.4 + vis.phase)) : 0;
          const hopHeight =
            Math.max(stepArc * 0.36, bounceWave * bounceWave * (isHunting ? 0.42 : 0.34)) *
            sizeScale;

          const pitchTilt =
            stepArc > 0.05
              ? (0.5 - vis.hopProgress) * 0.55
              : activeHop
                ? -bounceWave * 0.30
                : 0;

          // Subtle throat-pulse breathing when settled, squash & stretch when hopping
          const breathe = Math.sin(this.elapsed * 4.5 + vis.phase) * 0.03;
          const stretchY =
            hopHeight > 0.04 ? 1.0 + Math.min(0.18, hopHeight * 0.45) : 1.0 + breathe;
          const stretchXZ =
            hopHeight > 0.04 ? 1.0 - Math.min(0.10, hopHeight * 0.25) : 1.0 - breathe * 0.5;

          this.dummy.position.set(px, py + hopHeight, pz);
          this.dummy.rotation.set(pitchTilt, vis.yaw, 0);
          this.dummy.scale.set(sizeScale * stretchXZ, sizeScale * stretchY, sizeScale * stretchXZ);

          // Subtle jewel-morph variation (turquoise / emerald / cobalt-aqua)
          const morph = (i * 19) % 3;
          if (morph === 0) {
            this.colorScratch.setRGB(0.96 * vigor, 1.04 * vigor, 1.02 * vigor);
          } else if (morph === 1) {
            this.colorScratch.setRGB(0.82 * vigor, 0.94 * vigor, 1.12 * vigor);
          } else {
            this.colorScratch.setRGB(1.06 * vigor, 1.06 * vigor, 0.78 * vigor);
          }
          this.pushInstance(this.frog, agent);
          break;
        }
      }
    }

    // Periodically prune visuals for removed agents
    if (this.frameCounter % 60 === 0 && this.visuals.size > agents.length) {
      for (const [key, val] of this.visuals) {
        if (val.seenFrame !== this.frameCounter) {
          this.visuals.delete(key);
        }
      }
    }

    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      updateMeshBuffers(layer.mesh, layer.count);
    }
  }

  public resolveHit(hit: THREE.Intersection): Agent | null {
    const id = hit.instanceId;
    if (id === undefined || id < 0) return null;
    const list = this.meshToAgents.get(hit.object);
    if (!list || id >= (hit.object as THREE.InstancedMesh).count) return null;
    return list[id] ?? null;
  }

  public clear(): void {
    this.visuals.clear();
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      layer.agents.fill(null, 0, layer.mesh.count);
      layer.mesh.count = 0;
      layer.count = 0;
    }
  }

  public dispose(): void {
    this.clear();
    for (let i = 0; i < this.layers.length; i++) {
      const mesh = this.layers[i].mesh;
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.matteMat.dispose();
    this.moistMat.dispose();
  }
}
