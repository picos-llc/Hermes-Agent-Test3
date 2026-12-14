import { useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameAnimationBus, useGameStore } from "../../state/useGameStore";
import { CABINET_SLOTS } from "../layout";

export const COIN_BURST_POOL_SIZE = 144;

export const CHUTE_EXIT_LOCAL = {
  lx: -0.11,
  ly: 0.19,
  lz: 0.235,
} as const;

export interface SlotTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface LocalOffset3D {
  lx: number;
  ly: number;
  lz: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

export function transformChuteLocalToWorld(
  slot: SlotTransform,
  local: LocalOffset3D = CHUTE_EXIT_LOCAL,
): { x: number; y: number; z: number } {
  const cos = Math.cos(slot.rotY);
  const sin = Math.sin(slot.rotY);
  return {
    x: normalizeZero(slot.x + local.lx * cos + local.lz * sin),
    y: normalizeZero(slot.y + local.ly),
    z: normalizeZero(slot.z - local.lx * sin + local.lz * cos),
  };
}

export function transformChuteVelocityToWorld(
  slot: SlotTransform,
  vxL: number,
  vyL: number,
  vzL: number,
): { vx: number; vy: number; vz: number } {
  const cos = Math.cos(slot.rotY);
  const sin = Math.sin(slot.rotY);
  return {
    vx: normalizeZero(vxL * cos + vzL * sin),
    vy: normalizeZero(vyL),
    vz: normalizeZero(-vxL * sin + vzL * cos),
  };
}

interface BurstParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  scale: number;
  age: number;
  lifetime: number;
  tier: number;
}

function createEmptyParticle(): BurstParticle {
  return {
    x: 0,
    y: -10,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    scale: 1,
    age: 0,
    lifetime: 1,
    tier: 0,
  };
}

function copyParticle(dst: BurstParticle, src: BurstParticle): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
  dst.vx = src.vx;
  dst.vy = src.vy;
  dst.vz = src.vz;
  dst.rx = src.rx;
  dst.ry = src.ry;
  dst.rz = src.rz;
  dst.vrx = src.vrx;
  dst.vry = src.vry;
  dst.vrz = src.vrz;
  dst.scale = src.scale;
  dst.age = src.age;
  dst.lifetime = src.lifetime;
  dst.tier = src.tier;
}

const TIER_COLORS: readonly THREE.Color[] = [
  new THREE.Color("#cbd5e1"), // 1円玉
  new THREE.Color("#f59e0b"), // 5円玉
  new THREE.Color("#ea580c"), // 10円玉
  new THREE.Color("#e4e4e7"), // 50円玉
  new THREE.Color("#38bdf8"), // 100円玉
  new THREE.Color("#facc15"), // 500円玉
];

const TIER_SCALES: readonly number[] = [0.95, 1.02, 1.08, 1.05, 1.12, 1.25];
const SCRATCH_OBJ = new THREE.Object3D();

export interface CoinBurstPool3DProps {
  maxCoins?: number;
  slotOverrides?: Partial<Record<number, SlotTransform>>;
}

export function CoinBurstPool3D({
  maxCoins = COIN_BURST_POOL_SIZE,
  slotOverrides,
}: CoinBurstPool3DProps) {
  const capacity = Number.isFinite(maxCoins)
    ? Math.max(1, Math.floor(maxCoins))
    : COIN_BURST_POOL_SIZE;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const particlesRef = useRef<BurstParticle[]>([]);
  const activeCountRef = useRef(0);
  const lastConsumedIdRef = useRef(0);
  const lastRunEpochRef = useRef(0);

  if (particlesRef.current.length !== capacity) {
    particlesRef.current = Array.from({ length: capacity }, createEmptyParticle);
  }

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    activeCountRef.current = 0;
    lastRunEpochRef.current = useGameStore.getState().runEpoch;
    lastConsumedIdRef.current = 0;

    SCRATCH_OBJ.position.set(0, -20, 0);
    SCRATCH_OBJ.rotation.set(0, 0, 0);
    SCRATCH_OBJ.scale.setScalar(1);
    SCRATCH_OBJ.updateMatrix();

    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
      mesh.setColorAt(i, TIER_COLORS[0]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.count = 0;
    mesh.visible = false;
    mesh.computeBoundingSphere();

    return () => {
      activeCountRef.current = 0;
      lastConsumedIdRef.current = 0;
    };
  }, [capacity]);

  useFrame((_, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const dt = Math.min(Math.max(rawDelta, 0), 0.05);
    const store = useGameStore.getState();

    if (store.runEpoch !== lastRunEpochRef.current) {
      lastRunEpochRef.current = store.runEpoch;
      activeCountRef.current = 0;
      const bursts = gameAnimationBus.coinBursts;
      for (let i = 0; i < bursts.length; i++) {
        if (bursts[i].id > lastConsumedIdRef.current) {
          lastConsumedIdRef.current = bursts[i].id;
        }
      }
      if (mesh.count !== 0 || mesh.visible) {
        mesh.count = 0;
        mesh.visible = false;
        mesh.computeBoundingSphere();
      }
      return;
    }

    const pool = particlesRef.current;
    let activeCount = activeCountRef.current;
    let colorsDirty = false;

    const bursts = gameAnimationBus.coinBursts;
    for (let b = 0; b < bursts.length; b++) {
      const burst = bursts[b];
      if (burst.id <= lastConsumedIdRef.current) continue;
      lastConsumedIdRef.current = burst.id;

      const slot: SlotTransform | undefined =
        slotOverrides?.[burst.machineId] ?? CABINET_SLOTS[burst.machineId - 1];
      if (!slot) continue;

      const tier = Math.max(0, Math.min(TIER_COLORS.length - 1, burst.coinTier | 0));
      const spawnCount = Math.max(1, Math.min(capacity, burst.coinCount | 0));
      const origin = transformChuteLocalToWorld(slot, CHUTE_EXIT_LOCAL);
      const cos = Math.cos(slot.rotY);
      const sin = Math.sin(slot.rotY);

      let seed = (burst.id * 2654435761) >>> 0;
      const nextRand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      for (let k = 0; k < spawnCount; k++) {
        let targetIdx = activeCount;
        if (activeCount < capacity) {
          activeCount += 1;
        } else {
          // Overwrite oldest particle when pool is saturated
          let oldestIdx = 0;
          let maxRatio = -1;
          for (let j = 0; j < capacity; j++) {
            const ratio = pool[j].age / pool[j].lifetime;
            if (ratio > maxRatio) {
              maxRatio = ratio;
              oldestIdx = j;
            }
          }
          targetIdx = oldestIdx;
        }

        const p = pool[targetIdx];
        const jxL = (nextRand() - 0.5) * 0.04;
        const jyL = (nextRand() - 0.5) * 0.03;
        const jzL = nextRand() * 0.025;

        p.x = origin.x + jxL * cos + jzL * sin;
        p.y = origin.y + jyL;
        p.z = origin.z - jxL * sin + jzL * cos;

        const vxL = (nextRand() - 0.5) * 0.92;
        const vyL = 0.85 + nextRand() * 1.3;
        const vzL = 0.78 + nextRand() * 1.1;

        p.vx = vxL * cos + vzL * sin;
        p.vy = vyL;
        p.vz = -vxL * sin + vzL * cos;

        p.rx = nextRand() * Math.PI * 2;
        p.ry = nextRand() * Math.PI * 2;
        p.rz = nextRand() * Math.PI * 2;
        p.vrx = (nextRand() - 0.5) * 18;
        p.vry = (nextRand() - 0.5) * 18;
        p.vrz = (nextRand() - 0.5) * 18;
        p.scale = TIER_SCALES[tier] ?? 1;
        p.age = 0;
        p.lifetime = 1.1 + nextRand() * 0.5;
        p.tier = tier;
        colorsDirty = true;
      }
    }

    if (activeCount === 0) {
      activeCountRef.current = 0;
      if (mesh.count !== 0 || mesh.visible) {
        mesh.count = 0;
        mesh.visible = false;
        mesh.computeBoundingSphere();
      }
      return;
    }

    for (let i = activeCount - 1; i >= 0; i--) {
      const p = pool[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        const lastIdx = activeCount - 1;
        activeCount -= 1;
        colorsDirty = true;
        if (i !== lastIdx) {
          copyParticle(p, pool[lastIdx]);
          // pool[lastIdx] already aged & stepped in this backward pass; refresh slot i immediately
          const swappedRem = p.lifetime - p.age;
          const swappedFade =
            swappedRem < 0.25 ? Math.max(0.01, swappedRem / 0.25) : 1;
          SCRATCH_OBJ.position.set(p.x, p.y, p.z);
          SCRATCH_OBJ.rotation.set(p.rx, p.ry, p.rz);
          SCRATCH_OBJ.scale.setScalar(p.scale * swappedFade);
          SCRATCH_OBJ.updateMatrix();
          mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
        }
        continue;
      }

      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      if (p.y < 0.012 && p.vy < 0) {
        p.y = 0.012;
        p.vy = -p.vy * 0.42;
        p.vx *= 0.72;
        p.vz *= 0.72;
        p.vrx *= 0.65;
        p.vrz *= 0.65;
      }

      const remaining = p.lifetime - p.age;
      const fadeScale = remaining < 0.25 ? Math.max(0.01, remaining / 0.25) : 1;

      SCRATCH_OBJ.position.set(p.x, p.y, p.z);
      SCRATCH_OBJ.rotation.set(p.rx, p.ry, p.rz);
      SCRATCH_OBJ.scale.setScalar(p.scale * fadeScale);
      SCRATCH_OBJ.updateMatrix();
      mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
    }

    activeCountRef.current = activeCount;

    if (activeCount === 0) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.computeBoundingSphere();
      return;
    }

    if (colorsDirty && mesh.instanceColor) {
      for (let i = 0; i < activeCount; i++) {
        mesh.setColorAt(i, TIER_COLORS[pool[i].tier] ?? TIER_COLORS[0]);
      }
      mesh.instanceColor.needsUpdate = true;
    }

    mesh.count = activeCount;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  });

  return (
    <instancedMesh
      ref={meshRef}
      name="coin-burst-pool"
      args={[undefined, undefined, capacity]}
      castShadow={false}
      receiveShadow={false}
      frustumCulled={false}
    >
      <cylinderGeometry args={[0.026, 0.026, 0.006, 10]} />
      <meshStandardMaterial
        color="#ffffff"
        metalness={0.82}
        roughness={0.22}
        emissive="#3a2a08"
        emissiveIntensity={0.35}
      />
    </instancedMesh>
  );
}
