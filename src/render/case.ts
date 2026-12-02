import * as THREE from 'three';
import {
  createBrassTexture,
  createCondensationTexture,
  createContactShadowTexture,
  createWalnutTexture,
} from './textures';

export class TerrariumCase {
  public readonly group = new THREE.Group();
  public readonly tabletopY = -2.4;

  private readonly walnutTex: THREE.CanvasTexture;
  private readonly brassTex: THREE.CanvasTexture;
  private readonly contactTex: THREE.CanvasTexture;
  private readonly condensationTex: THREE.CanvasTexture;

  private readonly walnutMat: THREE.MeshStandardMaterial;
  private readonly walnutDarkMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshPhysicalMaterial;
  private readonly glassEdgeMat: THREE.MeshPhysicalMaterial;
  private readonly condensationMat: THREE.MeshBasicMaterial;
  private readonly footMat: THREE.MeshStandardMaterial;
  private readonly contactMat: THREE.MeshBasicMaterial;

  private builtSx = 0;
  private builtSy = 0;
  private builtSz = 0;
  private geometries: THREE.BufferGeometry[] = [];
  private lidPivot: THREE.Group | null = null;
  private lidTopY = 0;
  private lidOpenMix = 0;

  constructor() {
    this.group.name = 'TerrariumCase';

    this.walnutTex = createWalnutTexture();
    this.brassTex = createBrassTexture();
    this.contactTex = createContactShadowTexture();
    this.condensationTex = createCondensationTexture();

    this.walnutMat = new THREE.MeshStandardMaterial({
      map: this.walnutTex,
      roughness: 0.56,
      metalness: 0.04,
    });

    this.walnutDarkMat = new THREE.MeshStandardMaterial({
      map: this.walnutTex,
      color: new THREE.Color(0xcab6a3),
      roughness: 0.68,
      metalness: 0.03,
    });

    this.brassMat = new THREE.MeshStandardMaterial({
      map: this.brassTex,
      color: new THREE.Color(0xdcc084),
      roughness: 0.34,
      metalness: 0.78,
    });

    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd7eee2),
      transparent: true,
      opacity: 0.085,
      roughness: 0.08,
      metalness: 0.04,
      reflectivity: 0.65,
      clearcoat: 0.8,
      clearcoatRoughness: 0.06,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.glassEdgeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x74b29a),
      transparent: true,
      opacity: 0.62,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      depthWrite: false,
    });

    this.condensationMat = new THREE.MeshBasicMaterial({
      map: this.condensationTex,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    this.footMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x2d2a26),
      roughness: 0.92,
      metalness: 0.02,
    });

    this.contactMat = new THREE.MeshBasicMaterial({
      map: this.contactTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
  }

  public ensureSize(sx: number, sy: number, sz: number): void {
    if (this.builtSx === sx && this.builtSy === sy && this.builtSz === sz) {
      return;
    }
    this.clearMeshes();
    this.builtSx = sx;
    this.builtSy = sy;
    this.builtSz = sz;

    const glassGap = 0.09;
    const glassW = sx + glassGap * 2;
    const glassD = sz + glassGap * 2;
    const glassH = sy + 0.95;

    // --- 1. Warm Layered Walnut Plinth ---
    const upperTrayW = glassW + 1.3;
    const upperTrayD = glassD + 1.3;
    const upperTrayH = 0.84;

    // Upper walnut cradle tray (y: -0.84 .. 0.0)
    const upperTray = this.addBox(
      upperTrayW,
      upperTrayH,
      upperTrayD,
      this.walnutMat,
      0,
      -upperTrayH * 0.5,
      0,
      true,
      true,
    );
    upperTray.name = 'WalnutUpperTray';

    // Subtle dark slate/walnut inner bed pad directly under the substrate (y: -0.02)
    this.addBox(
      sx + 0.14,
      0.06,
      sz + 0.14,
      this.walnutDarkMat,
      0,
      -0.01,
      0,
      false,
      true,
    );

    // Recessed brushed-brass reveal inlay band (y: -1.04 .. -0.84)
    const inlayH = 0.2;
    this.addBox(
      upperTrayW - 0.18,
      inlayH,
      upperTrayD - 0.18,
      this.brassMat,
      0,
      -upperTrayH - inlayH * 0.5,
      0,
      true,
      true,
    );

    // Lower stepped walnut base slab (y: -2.14 .. -1.04)
    const lowerBaseW = glassW + 2.75;
    const lowerBaseD = glassD + 2.75;
    const lowerBaseH = 1.1;
    this.addBox(
      lowerBaseW,
      lowerBaseH,
      lowerBaseD,
      this.walnutMat,
      0,
      -upperTrayH - inlayH - lowerBaseH * 0.5,
      0,
      true,
      true,
    );

    // Subtle dark walnut chamfer trim lip around bottom edge of lower slab
    this.addBox(
      lowerBaseW + 0.22,
      0.24,
      lowerBaseD + 0.22,
      this.walnutDarkMat,
      0,
      -2.02,
      0,
      true,
      true,
    );

    // Four low felt/rubber feet creating a shadow reveal gap above the tabletop
    const footSize = 1.5;
    const footH = 0.26;
    const footOffsetX = lowerBaseW * 0.5 - 1.65;
    const footOffsetZ = lowerBaseD * 0.5 - 1.65;
    const footY = this.tabletopY + footH * 0.5;
    for (const sxSign of [-1, 1]) {
      for (const szSign of [-1, 1]) {
        this.addBox(
          footSize,
          footH,
          footSize,
          this.footMat,
          sxSign * footOffsetX,
          footY,
          szSign * footOffsetZ,
          true,
          false,
        );
      }
    }

    // Small brushed-brass botanical specimen plaque on front (+Z) face of lower plinth
    const plaqueW = Math.min(5.2, lowerBaseW * 0.18);
    const plaqueH = 0.52;
    const plaqueD = 0.09;
    const plaqueY = -1.56;
    const plaqueZ = lowerBaseD * 0.5 + plaqueD * 0.45;
    this.addBox(plaqueW, plaqueH, plaqueD, this.brassMat, 0, plaqueY, plaqueZ, false, true);
    // Tiny corner rivets on the brass plaque
    const rivetOffset = plaqueW * 0.5 - 0.32;
    for (const sign of [-1, 1]) {
      this.addBox(
        0.1,
        0.1,
        0.13,
        this.walnutDarkMat,
        sign * rivetOffset,
        plaqueY,
        plaqueZ + 0.02,
        false,
        false,
      );
    }

    // --- 2. Slim Brass Perimeter Rails & Corner Posts ---
    const railThickness = 0.16;
    const cornerSize = 0.17;
    const halfW = glassW * 0.5;
    const halfD = glassD * 0.5;

    // 4 vertical slim brass corner mullions
    for (const sxSign of [-1, 1]) {
      for (const szSign of [-1, 1]) {
        this.addBox(
          cornerSize,
          glassH + 0.08,
          cornerSize,
          this.brassMat,
          sxSign * halfW,
          glassH * 0.5,
          szSign * halfD,
          false,
          true,
        );
      }
    }

    // 4 slim brass bottom channel rails sitting on the walnut cradle
    const bottomRailY = 0.1;
    this.addBox(glassW + cornerSize, 0.22, railThickness, this.brassMat, 0, bottomRailY, halfD, false, true);
    this.addBox(glassW + cornerSize, 0.22, railThickness, this.brassMat, 0, bottomRailY, -halfD, false, true);
    this.addBox(railThickness, 0.22, glassD + cornerSize, this.brassMat, halfW, bottomRailY, 0, false, true);
    this.addBox(railThickness, 0.22, glassD + cornerSize, this.brassMat, -halfW, bottomRailY, 0, false, true);

    // Subtle brass corner L-clasps at the top corners (leaving long greenish glass rims exposed)
    const claspLen = 1.65;
    const claspH = 0.2;
    const topY = glassH;
    for (const sxSign of [-1, 1]) {
      for (const szSign of [-1, 1]) {
        this.addBox(
          claspLen,
          claspH,
          railThickness + 0.02,
          this.brassMat,
          sxSign * (halfW - claspLen * 0.5 + cornerSize * 0.5),
          topY,
          szSign * halfD,
          false,
          true,
        );
        this.addBox(
          railThickness + 0.02,
          claspH,
          claspLen,
          this.brassMat,
          sxSign * halfW,
          topY,
          szSign * (halfD - claspLen * 0.5 + cornerSize * 0.5),
          false,
          true,
        );
      }
    }

    // --- 3. Greenish-Edged Low-Iron Glass Enclosure ---
    const edgeThick = 0.13;
    const edgeHeight = 0.15;
    // Exposed greenish glass top edges between corner clasps
    const rimSpanW = Math.max(1, glassW - claspLen * 2 + 0.15);
    const rimSpanD = Math.max(1, glassD - claspLen * 2 + 0.15);
    this.addBox(rimSpanW, edgeHeight, edgeThick, this.glassEdgeMat, 0, topY, halfD, false, false);
    this.addBox(rimSpanW, edgeHeight, edgeThick, this.glassEdgeMat, 0, topY, -halfD, false, false);
    this.addBox(edgeThick, edgeHeight, rimSpanD, this.glassEdgeMat, halfW, topY, 0, false, false);
    this.addBox(edgeThick, edgeHeight, rimSpanD, this.glassEdgeMat, -halfW, topY, 0, false, false);

    // 4 outer glass panels (FrontSide so only camera-facing exterior glass renders softly)
    const panelH = glassH - 0.18;
    const panelY = glassH * 0.5 + 0.04;
    this.addGlassPanel(glassW - 0.1, panelH, 0, panelY, halfD, 0, this.glassMat);
    this.addGlassPanel(glassW - 0.1, panelH, 0, panelY, -halfD, Math.PI, this.glassMat);
    this.addGlassPanel(glassD - 0.1, panelH, halfW, panelY, 0, Math.PI * 0.5, this.glassMat);
    this.addGlassPanel(glassD - 0.1, panelH, -halfW, panelY, 0, -Math.PI * 0.5, this.glassMat);

    const lidPivot = new THREE.Group();
    lidPivot.name = 'TerrariumLidPivot';
    lidPivot.position.set(0, topY, -halfD);
    const lidGeo = new THREE.PlaneGeometry(glassW - 0.1, glassD - 0.1);
    this.geometries.push(lidGeo);
    const lid = new THREE.Mesh(lidGeo, this.glassMat);
    lid.position.set(0, 0, halfD);
    lid.rotation.x = -Math.PI / 2;
    lid.renderOrder = 10;
    const handleGeo = new THREE.BoxGeometry(Math.min(3.4, glassW * 0.14), 0.11, 0.14);
    this.geometries.push(handleGeo);
    const handle = new THREE.Mesh(handleGeo, this.brassMat);
    handle.position.set(0, 0.06, glassD - 0.24);
    handle.castShadow = true;
    lidPivot.add(lid, handle);
    this.group.add(lidPivot);
    this.lidPivot = lidPivot;
    this.lidTopY = topY;

    // 4 subtle inner condensation planes modulated by humidity
    const mistInset = 0.04;
    this.addGlassPanel(glassW - 0.25, panelH - 0.3, 0, panelY, halfD - mistInset, 0, this.condensationMat);
    this.addGlassPanel(glassW - 0.25, panelH - 0.3, 0, panelY, -halfD + mistInset, Math.PI, this.condensationMat);
    this.addGlassPanel(glassD - 0.25, panelH - 0.3, halfW - mistInset, panelY, 0, Math.PI * 0.5, this.condensationMat);
    this.addGlassPanel(glassD - 0.25, panelH - 0.3, -halfW + mistInset, panelY, 0, -Math.PI * 0.5, this.condensationMat);

    // --- 4. Grounding Contact Shadow under Plinth ---
    const shadowGeo = new THREE.PlaneGeometry(lowerBaseW * 1.44, lowerBaseD * 1.44);
    this.geometries.push(shadowGeo);
    const contactMesh = new THREE.Mesh(shadowGeo, this.contactMat);
    contactMesh.rotation.x = -Math.PI * 0.5;
    contactMesh.position.set(0, this.tabletopY + 0.015, 0);
    contactMesh.renderOrder = -1;
    this.group.add(contactMesh);
  }

  public updateAtmosphere(humidity: number, light: number, lidOpen = false, dt = 0.016): void {
    const target = lidOpen ? 1 : 0;
    this.lidOpenMix += (target - this.lidOpenMix) * Math.min(1, dt * 6.5);
    if (this.lidPivot) {
      this.lidPivot.rotation.x = -this.lidOpenMix * 0.34;
      this.lidPivot.position.y = this.lidTopY + this.lidOpenMix * 0.12;
    }

    // Subtle botanical condensation when humidity rises above ~45%, clearing when vented
    const mist = Math.max(0, (humidity - 0.45) / 0.55);
    this.condensationMat.opacity = mist * mist * 0.16 * (1 - this.lidOpenMix * 0.85);

    // Grounding shadow softens slightly in dim nocturnal light
    this.contactMat.opacity = 0.62 + 0.26 * Math.max(0, Math.min(1, light));
  }

  private addBox(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.Mesh {
    const geo = new THREE.BoxGeometry(w, h, d);
    this.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    this.group.add(mesh);
    return mesh;
  }

  private addGlassPanel(
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    mat: THREE.Material,
  ): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(w, h);
    this.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    mesh.renderOrder = 10;
    this.group.add(mesh);
    return mesh;
  }

  private clearMeshes(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries = [];
    this.lidPivot = null;
  }

  public dispose(): void {
    this.clearMeshes();
    this.walnutTex.dispose();
    this.brassTex.dispose();
    this.contactTex.dispose();
    this.condensationTex.dispose();
    this.walnutMat.dispose();
    this.walnutDarkMat.dispose();
    this.brassMat.dispose();
    this.glassMat.dispose();
    this.glassEdgeMat.dispose();
    this.condensationMat.dispose();
    this.footMat.dispose();
    this.contactMat.dispose();
  }
}
