import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Agent } from '../agents/fauna';
import type { World } from '../core/world';
import { TerrariumCase } from './case';
import { FaunaRenderer } from './fauna';
import { VoxelRenderer, type VoxelPickResult } from './voxels';

export interface ScenePickResult extends VoxelPickResult {
  agent?: Agent;
}

const BACKDROP_DAY = new THREE.Color(0xe1e6d9);
const BACKDROP_NIGHT = new THREE.Color(0xc2cbbd);

const SUN_DAY_COLOR = new THREE.Color(0xfff4de);
const SUN_DUSK_COLOR = new THREE.Color(0xffbe82);
const SUN_NIGHT_COLOR = new THREE.Color(0x9ab6d8);

const HEMI_SKY_DAY = new THREE.Color(0xf7f9f2);
const HEMI_SKY_NIGHT = new THREE.Color(0x8ea4be);
const HEMI_GROUND_DAY = new THREE.Color(0x98a28f);
const HEMI_GROUND_NIGHT = new THREE.Color(0x4c544b);

const RIM_DAY_COLOR = new THREE.Color(0xdbe8df);
const RIM_NIGHT_COLOR = new THREE.Color(0x7c97b8);

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 3.2;

export class Diorama {
  private readonly host: HTMLElement;
  private world: World;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly controls: OrbitControls;

  private readonly dioramaRoot = new THREE.Group();
  private readonly terrariumCase: TerrariumCase;
  private readonly voxels: VoxelRenderer;
  private readonly fauna: FaunaRenderer;

  private readonly shadowPlane: THREE.Mesh;
  private readonly shadowPlaneMat: THREE.ShadowMaterial;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly deskAccentLight: THREE.PointLight;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly rayTargets: THREE.Object3D[];
  private readonly rayTargetsWithAgents: THREE.Object3D[];
  private readonly hitScratch: THREE.Intersection[] = [];
  private readonly tmpColor = new THREE.Color();

  private readonly resizeObserver: ResizeObserver;
  private width = 1;
  private height = 1;
  private disposed = false;

  constructor(host: HTMLElement, world: World) {
    this.host = host;
    this.world = world;

    // --- Renderer ---
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    this.host.appendChild(canvas);

    // --- Scene & Pale Warm Sage Backdrop ---
    this.scene = new THREE.Scene();
    this.scene.background = BACKDROP_DAY.clone();

    // --- Orthographic Camera & OrbitControls ---
    this.camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 400);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;
    this.controls.minZoom = MIN_ZOOM;
    this.controls.maxZoom = MAX_ZOOM;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;

    // --- Lighting Rig (Warm Cinematic + Day/Night + Soft Shadows) ---
    this.hemiLight = new THREE.HemisphereLight(HEMI_SKY_DAY, HEMI_GROUND_DAY, 0.82);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(SUN_DAY_COLOR, 1.85);
    this.sunLight.castShadow = true;
    const shadowSize = dpr > 1.25 ? 2048 : 1024;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    this.sunLight.shadow.radius = 2.4;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(RIM_DAY_COLOR, 0.42);
    this.rimLight.position.set(-42, 26, -34);
    this.scene.add(this.rimLight);

    // Subtle warm field-station lamp fill that emerges gently at night
    this.deskAccentLight = new THREE.PointLight(0xffcf94, 0, 90, 1.4);
    this.deskAccentLight.position.set(24, 22, 26);
    this.scene.add(this.deskAccentLight);

    // --- Diorama Assembly ---
    this.dioramaRoot.name = 'VivariumDiorama';
    this.scene.add(this.dioramaRoot);

    this.terrariumCase = new TerrariumCase();
    this.voxels = new VoxelRenderer(world.volume);
    this.fauna = new FaunaRenderer();

    this.dioramaRoot.add(this.terrariumCase.group);
    this.dioramaRoot.add(this.voxels.group);
    this.dioramaRoot.add(this.fauna.group);

    this.rayTargets = [this.voxels.opaqueMesh, this.voxels.translucentMesh];
    this.rayTargetsWithAgents = [
      this.voxels.opaqueMesh,
      this.voxels.translucentMesh,
      ...this.fauna.pickTargets,
    ];

    // Real soft-shadow catching tabletop plane matching the sage studio backdrop
    this.shadowPlaneMat = new THREE.ShadowMaterial({
      color: new THREE.Color(0x2d3328),
      opacity: 0.19,
      transparent: true,
    });
    const planeGeo = new THREE.PlaneGeometry(240, 240);
    this.shadowPlane = new THREE.Mesh(planeGeo, this.shadowPlaneMat);
    this.shadowPlane.rotation.x = -Math.PI * 0.5;
    this.shadowPlane.receiveShadow = true;
    this.scene.add(this.shadowPlane);

    // Initialize world layout, camera framing, and lighting
    this.applyWorldLayout();
    this.voxels.sync(this.world, true);
    this.fauna.update(this.world, 0.016);
    this.updateLighting(0.016);
    this.measureHost();
    this.resetView();

    // Responsive resize preserving current camera orientation and zoom
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.disposed) {
        this.handleResize();
      }
    });
    this.resizeObserver.observe(this.host);
  }

  public setWorld(world: World): void {
    const dimsChanged =
      world.sx !== this.world.sx || world.sy !== this.world.sy || world.sz !== this.world.sz;
    this.world = world;
    this.fauna.clear();

    if (dimsChanged) {
      this.applyWorldLayout();
      this.updateCameraFrustum();
    }

    this.voxels.sync(this.world, true);
    this.rayTargets[0] = this.voxels.opaqueMesh;
    this.rayTargets[1] = this.voxels.translucentMesh;
    this.rayTargetsWithAgents[0] = this.voxels.opaqueMesh;
    this.rayTargetsWithAgents[1] = this.voxels.translucentMesh;
    this.fauna.update(this.world, 0.016);
    this.updateLighting();
  }

  public render(deltaSeconds: number): void {
    if (this.disposed) return;

    const dt = Number.isFinite(deltaSeconds) ? Math.min(0.1, Math.max(0, deltaSeconds)) : 0.016;

    // Sync voxels only when world.revision increments (zero per-voxel allocations)
    const rebuilt = this.voxels.sync(this.world, false);
    if (rebuilt) {
      this.rayTargets[0] = this.voxels.opaqueMesh;
      this.rayTargets[1] = this.voxels.translucentMesh;
      this.rayTargetsWithAgents[0] = this.voxels.opaqueMesh;
      this.rayTargetsWithAgents[1] = this.voxels.translucentMesh;
    }

    this.voxels.update(dt);
    this.fauna.update(this.world, dt);
    this.updateLighting(dt);
    this.controls.update();

    this.renderer.render(this.scene, this.camera);
  }

  public pick(clientX: number, clientY: number, includeAgents = false): ScenePickResult | null {
    if (this.disposed) return null;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const rx = (clientX - rect.left) / rect.width;
    const ry = (clientY - rect.top) / rect.height;
    if (rx < 0 || rx > 1 || ry < 0 || ry > 1) return null;

    this.ndc.set(rx * 2 - 1, -(ry * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, this.camera);

    this.hitScratch.length = 0;
    const targets = includeAgents ? this.rayTargetsWithAgents : this.rayTargets;
    const hits = this.raycaster.intersectObjects(targets, false, this.hitScratch);
    if (hits.length === 0) return null;

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (includeAgents) {
        const agent = this.fauna.resolveHit(hit);
        if (agent) {
          const normal = hit.face?.normal;
          return {
            x: Math.max(0, Math.min(this.world.sx - 1, Math.round(agent.x))),
            y: Math.max(0, Math.min(this.world.sy - 1, Math.round(agent.y))),
            z: Math.max(0, Math.min(this.world.sz - 1, Math.round(agent.z))),
            nx: normal ? Math.round(normal.x) : 0,
            ny: normal ? Math.round(normal.y) : 1,
            nz: normal ? Math.round(normal.z) : 0,
            agent,
          };
        }
      }

      const voxelHit = this.voxels.resolveHit(hit);
      if (voxelHit) return voxelHit;
    }

    return null;
  }

  public zoom(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.camera.zoom * factor));
    this.camera.zoom = nextZoom;
    this.camera.updateProjectionMatrix();
  }

  public resetView(): void {
    const diag = Math.hypot(this.world.sx, this.world.sy, this.world.sz);
    const dist = Math.max(60, diag * 2.15);

    // Directed toward the origin (0, 0, 0) from positive X and Z (classic 3/4 field-station view)
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(dist * 0.63, dist * 0.45, dist * 0.63);
    this.camera.zoom = 1.0;
    this.updateCameraFrustum();
    this.camera.lookAt(0, 0, 0);
    this.controls.update();
  }

  private applyWorldLayout(): void {
    const { sx, sy, sz } = this.world;

    // Vertically center the glass vivarium + walnut plinth around world origin (0, 0, 0)
    this.dioramaRoot.position.set(0, -sy * 0.42, 0);
    this.terrariumCase.ensureSize(sx, sy, sz);

    // Seat shadow-catching tabletop flush beneath the walnut plinth's feet
    this.shadowPlane.position.set(0, this.dioramaRoot.position.y + this.terrariumCase.tabletopY, 0);

    // Fit directional shadow frustum tightly around the diorama for sharp, clean soft shadows
    const shadowHalf = Math.hypot(sx + 4, sy + 4, sz + 4) * 0.56;
    const sc = this.sunLight.shadow.camera;
    sc.left = -shadowHalf;
    sc.right = shadowHalf;
    sc.top = shadowHalf;
    sc.bottom = -shadowHalf;
    sc.near = 5;
    sc.far = shadowHalf * 4.5 + 40;
    sc.updateProjectionMatrix();
    this.sunLight.target.position.set(0, 0, 0);
  }

  private measureHost(): void {
    const rect = this.host.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width || this.host.clientWidth || 800));
    this.height = Math.max(1, Math.round(rect.height || this.host.clientHeight || 600));
    this.renderer.setSize(this.width, this.height, false);
  }

  private handleResize(): void {
    const rect = this.host.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || this.host.clientWidth));
    const h = Math.max(1, Math.round(rect.height || this.host.clientHeight));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    // Preserves current camera position, target, and zoom across resize
    this.updateCameraFrustum();
  }

  private updateCameraFrustum(): void {
    const aspect = this.width / Math.max(1, this.height);
    const maxXZ = Math.max(this.world.sx, this.world.sz);
    const sy = this.world.sy;

    // Projected visual extents of the glass case + stepped walnut base with generous breathing room
    const projHalfW = maxXZ * 0.72 + 2.6;
    const projHalfH = sy * 0.46 + maxXZ * 0.24 + 2.6;
    const breathingRoom = 1.24;

    const reqHalfW = projHalfW * breathingRoom;
    const reqHalfH = projHalfH * breathingRoom;
    const halfH = Math.max(reqHalfH, reqHalfW / aspect);

    this.camera.left = -halfH * aspect;
    this.camera.right = halfH * aspect;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  private updateLighting(dt = 0.016): void {
    const atmo = this.world.atmosphere;
    const light = Math.max(0, Math.min(1, atmo ? atmo.light : 1));
    const cycle = atmo ? atmo.lightCycle : 0.35;
    const humidity = Math.max(0, Math.min(1, atmo ? atmo.humidity : 0.6));

    // Smooth sun arc across the sky while maintaining crisp 3/4 shadow relief
    const angle = (cycle - 0.15) * Math.PI * 1.4;
    const radius = Math.max(48, Math.hypot(this.world.sx, this.world.sz) * 1.25);
    const sunX = Math.cos(angle) * radius * 0.78 + radius * 0.32;
    const sunZ = Math.sin(angle) * radius * 0.55 + radius * 0.45;
    const sunY = Math.max(22, (0.45 + 0.55 * light) * radius * 0.95);
    this.sunLight.position.set(sunX, sunY, sunZ);

    // Twilight factor peaks near dawn/dusk transitions (light ~ 0.35)
    const twilight = Math.max(0, 1 - Math.abs(light - 0.38) / 0.34);

    // Key sun / moonlight color & intensity
    this.tmpColor.copy(SUN_NIGHT_COLOR).lerp(SUN_DAY_COLOR, light);
    if (twilight > 0) {
      this.tmpColor.lerp(SUN_DUSK_COLOR, twilight * 0.55);
    }
    this.sunLight.color.copy(this.tmpColor);
    this.sunLight.intensity = 0.52 + light * 1.42;

    // Hemisphere ambient fill
    this.hemiLight.color.copy(HEMI_SKY_NIGHT).lerp(HEMI_SKY_DAY, light);
    this.hemiLight.groundColor.copy(HEMI_GROUND_NIGHT).lerp(HEMI_GROUND_DAY, light);
    this.hemiLight.intensity = 0.64 + light * 0.64;

    // Cool/warm silhouette rim light
    this.rimLight.color.copy(RIM_NIGHT_COLOR).lerp(RIM_DAY_COLOR, light);
    this.rimLight.intensity = 0.28 + light * 0.22;

    // Warm field-station desk lamp accent glows softly during night so diorama stays rich and legible
    const nightAmt = Math.max(0, 1 - light * 1.6);
    this.deskAccentLight.intensity = nightAmt * nightAmt * 22;

    // Real cast shadow softness on the pale warm sage backdrop
    this.shadowPlaneMat.opacity = 0.025 + light * 0.055;

    // Keep backdrop anchored to pale warm sage (#e1e6d9), subtly deepening only slightly at night
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(BACKDROP_NIGHT).lerp(BACKDROP_DAY, 0.25 + 0.75 * light);
    }

    this.terrariumCase.updateAtmosphere(humidity, light, this.world.lid === 'open', dt);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.terrariumCase.dispose();
    this.voxels.dispose();
    this.fauna.dispose();
    this.shadowPlane.geometry.dispose();
    this.shadowPlaneMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }
}
