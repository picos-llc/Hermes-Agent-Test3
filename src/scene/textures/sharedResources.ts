import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import { CEILING_CABLE_CURVES } from "../layout";
import {
  createCeilingTexture,
  createConcreteFloorRoughnessTexture,
  createConcreteFloorTexture,
  createConcreteWallTexture,
  createContactShadowTexture,
  createHazardStripeTexture,
} from "./roomTextures";

export function disposeTexture(texture?: THREE.Texture | null): void {
  if (!texture) return;
  texture.dispose();
}

export function disposeMaterialWithTextures(
  material?: THREE.Material | THREE.Material[] | null,
): void {
  if (!material) return;
  const list = Array.isArray(material) ? material : [material];
  for (const mat of list) {
    for (const value of Object.values(mat)) {
      if (
        value &&
        typeof value === "object" &&
        "isTexture" in value &&
        (value as { isTexture?: boolean }).isTexture
      ) {
        (value as THREE.Texture).dispose();
      }
    }
    mat.dispose();
  }
}

export function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const maybeMesh = obj as THREE.Object3D & {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
      dispose?: () => void;
    };
    if (maybeMesh.geometry) {
      maybeMesh.geometry.dispose();
    }
    if (maybeMesh.material) {
      disposeMaterialWithTextures(maybeMesh.material);
    }
    if (typeof maybeMesh.dispose === "function" && obj !== root) {
      maybeMesh.dispose();
    }
  });
}

export interface CasinoRoomResources {
  floorMap: THREE.CanvasTexture;
  floorRoughnessMap: THREE.CanvasTexture;
  wallMap: THREE.CanvasTexture;
  ceilingMap: THREE.CanvasTexture;
  hazardMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;

  floorMaterial: THREE.MeshStandardMaterial;
  wallMaterialNS: THREE.MeshStandardMaterial;
  wallMaterialEW: THREE.MeshStandardMaterial;
  ceilingMaterial: THREE.MeshStandardMaterial;
  pillarMaterial: THREE.MeshStandardMaterial;
  hazardMaterial: THREE.MeshStandardMaterial;
  contactShadowMaterial: THREE.MeshBasicMaterial;
  cableMaterial: THREE.MeshStandardMaterial;
  fixtureHousingMaterial: THREE.MeshStandardMaterial;
  fixtureTubeMaterial: THREE.MeshBasicMaterial;
  slotPadMaterial: THREE.MeshStandardMaterial;

  cableGeometry: THREE.BufferGeometry;
  pillarGeometry: THREE.BoxGeometry;
  hazardCollarGeometry: THREE.BoxGeometry;
  fixtureHousingGeometry: THREE.BoxGeometry;
  fixtureTubeGeometry: THREE.CylinderGeometry;
  slotPadGeometry: THREE.PlaneGeometry;
  contactShadowGeometry: THREE.PlaneGeometry;
}

function createMergedCablesGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const pts of CEILING_CABLE_CURVES) {
    const curve = new THREE.CatmullRomCurve3(
      pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    );
    parts.push(new THREE.TubeGeometry(curve, 14, 0.024, 6, false));
  }
  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  return merged ?? new THREE.BufferGeometry();
}

export function createCasinoRoomResources(): CasinoRoomResources {
  const floorMap = createConcreteFloorTexture();
  const floorRoughnessMap = createConcreteFloorRoughnessTexture();
  const wallMap = createConcreteWallTexture();
  const ceilingMap = createCeilingTexture();
  const hazardMap = createHazardStripeTexture();
  const contactShadowMap = createContactShadowTexture();

  const floorMaterial = new THREE.MeshStandardMaterial({
    map: floorMap,
    roughnessMap: floorRoughnessMap,
    roughness: 0.92,
    metalness: 0.08,
  });

  const wallMaterialNS = new THREE.MeshStandardMaterial({
    map: wallMap,
    roughness: 0.88,
    metalness: 0.06,
  });

  // East/West walls are 12m vs 16m, reuse texture image cleanly without extra GPU upload via clone or shared map
  const wallMaterialEW = new THREE.MeshStandardMaterial({
    map: wallMap,
    roughness: 0.88,
    metalness: 0.06,
  });

  const ceilingMaterial = new THREE.MeshStandardMaterial({
    map: ceilingMap,
    roughness: 0.95,
    metalness: 0.05,
  });

  const pillarMaterial = new THREE.MeshStandardMaterial({
    color: "#22202c",
    roughness: 0.86,
    metalness: 0.08,
  });

  const hazardMaterial = new THREE.MeshStandardMaterial({
    map: hazardMap,
    roughness: 0.55,
    metalness: 0.18,
  });

  const contactShadowMaterial = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    depthWrite: false,
  });

  const cableMaterial = new THREE.MeshStandardMaterial({
    color: "#111216",
    roughness: 0.8,
    metalness: 0.1,
  });

  const fixtureHousingMaterial = new THREE.MeshStandardMaterial({
    color: "#1f2430",
    roughness: 0.5,
    metalness: 0.6,
  });

  const fixtureTubeMaterial = new THREE.MeshBasicMaterial({
    color: "#ffbe6b",
    toneMapped: false,
  });

  const slotPadMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.55,
    metalness: 0.25,
  });

  const cableGeometry = createMergedCablesGeometry();
  const pillarGeometry = new THREE.BoxGeometry(0.6, 4.0, 0.6);
  const hazardCollarGeometry = new THREE.BoxGeometry(0.64, 0.44, 0.64);
  const fixtureHousingGeometry = new THREE.BoxGeometry(2.3, 0.07, 0.16);
  const fixtureTubeGeometry = new THREE.CylinderGeometry(0.032, 0.032, 2.12, 8);
  fixtureTubeGeometry.rotateZ(Math.PI / 2);

  const slotPadGeometry = new THREE.PlaneGeometry(0.7, 0.74);
  slotPadGeometry.rotateX(-Math.PI / 2);

  const contactShadowGeometry = new THREE.PlaneGeometry(1, 1);
  contactShadowGeometry.rotateX(-Math.PI / 2);

  return {
    floorMap,
    floorRoughnessMap,
    wallMap,
    ceilingMap,
    hazardMap,
    contactShadowMap,
    floorMaterial,
    wallMaterialNS,
    wallMaterialEW,
    ceilingMaterial,
    pillarMaterial,
    hazardMaterial,
    contactShadowMaterial,
    cableMaterial,
    fixtureHousingMaterial,
    fixtureTubeMaterial,
    slotPadMaterial,
    cableGeometry,
    pillarGeometry,
    hazardCollarGeometry,
    fixtureHousingGeometry,
    fixtureTubeGeometry,
    slotPadGeometry,
    contactShadowGeometry,
  };
}

export function disposeCasinoRoomResources(
  resources: CasinoRoomResources,
): void {
  disposeTexture(resources.floorMap);
  disposeTexture(resources.floorRoughnessMap);
  disposeTexture(resources.wallMap);
  disposeTexture(resources.ceilingMap);
  disposeTexture(resources.hazardMap);
  disposeTexture(resources.contactShadowMap);

  resources.floorMaterial.dispose();
  resources.wallMaterialNS.dispose();
  resources.wallMaterialEW.dispose();
  resources.ceilingMaterial.dispose();
  resources.pillarMaterial.dispose();
  resources.hazardMaterial.dispose();
  resources.contactShadowMaterial.dispose();
  resources.cableMaterial.dispose();
  resources.fixtureHousingMaterial.dispose();
  resources.fixtureTubeMaterial.dispose();
  resources.slotPadMaterial.dispose();

  resources.cableGeometry.dispose();
  resources.pillarGeometry.dispose();
  resources.hazardCollarGeometry.dispose();
  resources.fixtureHousingGeometry.dispose();
  resources.fixtureTubeGeometry.dispose();
  resources.slotPadGeometry.dispose();
  resources.contactShadowGeometry.dispose();
}
