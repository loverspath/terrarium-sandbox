import * as THREE from 'three';
import type { World } from '../core/world';
import { Mat } from '../materials/registry';

interface AgentVisual {
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  phase: number;
  seenFrame: number;
}

const MAX_ISOPODS = 256;
const MAX_WORM_SEGMENTS = 1024; // up to 256 earthworms x 4 segments
const WORM_SEGMENTS = 4;

export class FaunaRenderer {
  public readonly group = new THREE.Group();

  private readonly isopodGeo: THREE.BufferGeometry;
  private readonly isopodMat: THREE.MeshStandardMaterial;
  private readonly isopodMesh: THREE.InstancedMesh;

  private readonly wormGeo: THREE.BufferGeometry;
  private readonly wormMat: THREE.MeshStandardMaterial;
  private readonly wormMesh: THREE.InstancedMesh;

  private readonly visuals = new Map<object, AgentVisual>();
  private frameCounter = 0;
  private elapsed = 0;

  // Reusable scratch objects (zero per-frame allocations)
  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();

  constructor() {
    this.group.name = 'Microfauna';

    // Isopod: compact arched pillbug silhouette
    this.isopodGeo = new THREE.BoxGeometry(0.32, 0.16, 0.48);
    this.isopodMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffffff),
      roughness: 0.62,
      metalness: 0.08,
    });
    this.isopodMesh = new THREE.InstancedMesh(this.isopodGeo, this.isopodMat, MAX_ISOPODS);
    this.isopodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.isopodMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_ISOPODS * 3), 3);
    this.isopodMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.isopodMesh.count = 0;
    this.isopodMesh.castShadow = true;
    this.isopodMesh.receiveShadow = true;
    this.isopodMesh.frustumCulled = false;

    // Earthworm: rounded capsule-like segment
    this.wormGeo = new THREE.BoxGeometry(0.16, 0.14, 0.24);
    this.wormMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xffffff),
      roughness: 0.42,
      metalness: 0.03,
    });
    this.wormMesh = new THREE.InstancedMesh(this.wormGeo, this.wormMat, MAX_WORM_SEGMENTS);
    this.wormMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wormMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_WORM_SEGMENTS * 3), 3);
    this.wormMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.wormMesh.count = 0;
    this.wormMesh.castShadow = false;
    this.wormMesh.receiveShadow = true;
    this.wormMesh.frustumCulled = false;

    this.group.add(this.isopodMesh);
    this.group.add(this.wormMesh);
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

    const agents = world.agents;
    const lerpRate = Math.min(1, dt * 7.5);

    let isoCount = 0;
    let wormSegCount = 0;

    for (let i = 0; i < agents.length; i++) {
      const agent = agents[i];
      let vis = this.visuals.get(agent);
      if (!vis) {
        vis = {
          vx: agent.x,
          vy: agent.y,
          vz: agent.z,
          yaw: ((i * 1.6180339) % 1) * Math.PI * 2,
          pitch: 0,
          phase: i * 1.73,
          seenFrame: this.frameCounter,
        };
        this.visuals.set(agent, vis);
      } else {
        vis.seenFrame = this.frameCounter;
        const dx = agent.x - vis.vx;
        const dy = agent.y - vis.vy;
        const dz = agent.z - vis.vz;
        const horizDist = Math.hypot(dx, dz);
        if (horizDist > 0.02) {
          const targetYaw = Math.atan2(dx, dz);
          let diff = targetYaw - vis.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          vis.yaw += diff * Math.min(1, dt * 10);
        }
        if (Math.abs(dy) > 0.02) {
          vis.pitch += (Math.atan2(dy, Math.max(0.25, horizDist)) - vis.pitch) * Math.min(1, dt * 8);
        } else {
          vis.pitch *= Math.max(0, 1 - dt * 4);
        }
        vis.vx += dx * lerpRate;
        vis.vy += dy * lerpRate;
        vis.vz += dz * lerpRate;
      }

      const cx = Math.max(0, Math.min(sx - 1, Math.round(agent.x)));
      const cy = Math.max(0, Math.min(sy - 1, Math.round(agent.y)));
      const cz = Math.max(0, Math.min(sz - 1, Math.round(agent.z)));
      const cellMat = world.get(cx, cy, cz);
      const inSolid = cellMat !== Mat.Air && cellMat !== Mat.Water;

      if (agent.kind === 'isopod') {
        if (isoCount >= MAX_ISOPODS) continue;

        let px = vis.vx;
        let py = inSolid ? vis.vy : vis.vy - 0.36;
        let pz = vis.vz;

        // Keep isopod visible if on an exterior slice inside solid
        if (inSolid) {
          if (cx === sx - 1) px = sx - 1 + 0.51;
          else if (cx === 0) px = -0.51;
          else if (cz === sz - 1) pz = sz - 1 + 0.51;
          else if (cz === 0) pz = -0.51;
        }

        const scurry = Math.sin(this.elapsed * 9.5 + vis.phase) * 0.09;
        this.dummy.position.set(px, py + Math.abs(scurry) * 0.12, pz);
        this.dummy.rotation.set(0, vis.yaw + scurry, scurry * 0.4);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.isopodMesh.setMatrixAt(isoCount, this.dummy.matrix);

        // Cool slate-grey shell with slight individual tone variation
        const shade = 0.38 + ((i * 37) % 10) * 0.014;
        this.colorScratch.setRGB(shade, shade + 0.03, shade + 0.05);
        this.isopodMesh.setColorAt(isoCount, this.colorScratch);
        isoCount++;
      } else {
        // Earthworm: render 4 articulated segments; press flush against glass on exterior slices
        if (wormSegCount + WORM_SEGMENTS > MAX_WORM_SEGMENTS) continue;

        // Detect exterior glass slice (within 0.65 cells of boundary)
        let sliceFace = 0; // 0: interior/surface, 1: +X, 2: -X, 3: +Z, 4: -Z
        if (inSolid) {
          if (cx >= sx - 1) sliceFace = 1;
          else if (cx <= 0) sliceFace = 2;
          else if (cz >= sz - 1) sliceFace = 3;
          else if (cz <= 0) sliceFace = 4;
        }

        const basePhase = this.elapsed * 4.2 + vis.phase;

        for (let s = 0; s < WORM_SEGMENTS; s++) {
          const t = s - (WORM_SEGMENTS - 1) * 0.5;
          const wiggle = Math.sin(basePhase - s * 1.1) * 0.09;
          const spacing = 0.21;

          let sxPos = vis.vx;
          let syPos = vis.vy;
          let szPos = vis.vz;
          let rotX = 0;
          let rotY = vis.yaw;
          let rotZ = 0;
          let scaleX = 1.0;
          let scaleY = 1.0;
          let scaleZ = 1.0;

          if (sliceFace === 1 || sliceFace === 2) {
            // Pressed visibly against +X or -X glass cross-section
            const sign = sliceFace === 1 ? 1 : -1;
            sxPos = (sliceFace === 1 ? sx - 1 : 0) + sign * 0.515;
            const angle = vis.pitch * 0.8 + Math.sin(vis.phase) * 0.55;
            syPos = vis.vy + Math.sin(angle) * t * spacing + wiggle;
            szPos = vis.vz + Math.cos(angle) * t * spacing;
            rotX = -angle;
            rotY = 0;
            scaleX = 0.55; // gently flattened against the glass wall
          } else if (sliceFace === 3 || sliceFace === 4) {
            // Pressed visibly against +Z or -Z glass cross-section
            const sign = sliceFace === 3 ? 1 : -1;
            szPos = (sliceFace === 3 ? sz - 1 : 0) + sign * 0.515;
            const angle = vis.pitch * 0.8 + Math.cos(vis.phase) * 0.55;
            syPos = vis.vy + Math.sin(angle) * t * spacing + wiggle;
            sxPos = vis.vx + Math.cos(angle) * t * spacing;
            rotY = Math.PI * 0.5;
            rotX = -angle;
            scaleX = 0.55;
          } else {
            // Surface or burrow interior
            const dirX = Math.sin(vis.yaw);
            const dirZ = Math.cos(vis.yaw);
            const perpX = dirZ;
            const perpZ = -dirX;
            sxPos = vis.vx - dirX * t * spacing + perpX * wiggle;
            syPos = inSolid ? vis.vy : vis.vy - 0.39;
            szPos = vis.vz - dirZ * t * spacing + perpZ * wiggle;
            rotY = vis.yaw + Math.cos(basePhase - s * 1.1) * 0.18;
          }

          // Slightly tapered head & tail segments
          const taper = s === 0 || s === WORM_SEGMENTS - 1 ? 0.82 : 1.0;
          this.dummy.position.set(sxPos, syPos, szPos);
          this.dummy.rotation.set(rotX, rotY, rotZ);
          this.dummy.scale.set(scaleX * taper, scaleY * taper, scaleZ);
          this.dummy.updateMatrix();
          this.wormMesh.setMatrixAt(wormSegCount, this.dummy.matrix);

          // Warm pinkish-terracotta annelid with a lighter clitellum band on segment 1
          if (s === 1) {
            this.colorScratch.setRGB(0.86, 0.62, 0.56);
          } else {
            const band = s % 2 === 0 ? 0.0 : -0.05;
            this.colorScratch.setRGB(0.76 + band, 0.44 + band * 0.7, 0.40 + band * 0.7);
          }
          this.wormMesh.setColorAt(wormSegCount, this.colorScratch);
          wormSegCount++;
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

    this.isopodMesh.count = isoCount;
    this.isopodMesh.instanceMatrix.needsUpdate = true;
    if (this.isopodMesh.instanceColor) {
      this.isopodMesh.instanceColor.needsUpdate = true;
    }

    this.wormMesh.count = wormSegCount;
    this.wormMesh.instanceMatrix.needsUpdate = true;
    if (this.wormMesh.instanceColor) {
      this.wormMesh.instanceColor.needsUpdate = true;
    }
  }

  public clear(): void {
    this.visuals.clear();
    this.isopodMesh.count = 0;
    this.wormMesh.count = 0;
  }

  public dispose(): void {
    this.visuals.clear();
    this.isopodMesh.dispose();
    this.wormMesh.dispose();
    this.isopodGeo.dispose();
    this.wormGeo.dispose();
    this.isopodMat.dispose();
    this.wormMat.dispose();
  }
}
