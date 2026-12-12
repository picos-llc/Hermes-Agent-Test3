import { useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { isGameCleared } from "../../game/engine";
import type { FloorCoin, FloorCoinKind } from "../../game/types";
import { gameAnimationBus, useGameStore } from "../../state/useGameStore";
import { FLOOR_COIN_MAGNET_RADIUS, MAX_FLOOR_COINS } from "../layout";

const SCRATCH_OBJ = new THREE.Object3D();
const SCRATCH_COLOR = new THREE.Color();

function getCoinVisualStyle(kind: FloorCoinKind): {
  color: string;
  scale: number;
} {
  switch (kind) {
    case "pile_5":
      return { color: "#f59e0b", scale: 1.25 };
    case "pile_10":
      return { color: "#fb923c", scale: 1.4 };
    case "emergency_drop":
      return { color: "#fde047", scale: 1.55 };
    case "yen_1":
    default:
      return { color: "#cbd5e1", scale: 1.0 };
  }
}

function hasCoinId(coins: readonly FloorCoin[], id: number): boolean {
  for (let i = 0; i < coins.length; i++) {
    if (coins[i].id === id) return true;
  }
  return false;
}

function prunePendingPickups(
  pendingPickups: Set<number>,
  coins: readonly FloorCoin[],
): void {
  if (pendingPickups.size === 0) return;
  for (const pendingId of pendingPickups) {
    if (!hasCoinId(coins, pendingId)) {
      pendingPickups.delete(pendingId);
    }
  }
}

function syncFloorCoinsMesh(
  mesh: THREE.InstancedMesh,
  coins: readonly FloorCoin[],
  t: number,
  lastColorSignatureRef: { current: string },
): void {
  const activeCount = Math.min(coins.length, MAX_FLOOR_COINS);

  if (activeCount === 0) {
    if (mesh.count !== 0 || mesh.visible) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.computeBoundingSphere();
    }
    lastColorSignatureRef.current = "";
    return;
  }

  let colorSig = "";
  for (let i = 0; i < activeCount; i++) {
    const coin = coins[i];
    const style = getCoinVisualStyle(coin.kind);
    colorSig += `${coin.id}:${coin.kind};`;

    SCRATCH_OBJ.position.set(
      coin.x,
      0.095 + Math.sin(t * 2.8 + coin.id * 0.7) * 0.024,
      coin.z,
    );
    SCRATCH_OBJ.rotation.set(0.52, coin.yaw + t * 2.3, 0);
    SCRATCH_OBJ.scale.setScalar(style.scale);
    SCRATCH_OBJ.updateMatrix();
    mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
  }

  mesh.count = activeCount;
  mesh.visible = true;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();

  if (colorSig !== lastColorSignatureRef.current) {
    lastColorSignatureRef.current = colorSig;
    for (let i = 0; i < activeCount; i++) {
      const style = getCoinVisualStyle(coins[i].kind);
      SCRATCH_COLOR.set(style.color);
      mesh.setColorAt(i, SCRATCH_COLOR);
    }
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }
}

export function FloorCoins3D() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const elapsedRef = useRef(0);
  const pendingPickupsRef = useRef<Set<number>>(new Set());
  const lastColorSignatureRef = useRef("");

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    mesh.layers.enable(1);
    mesh.userData.isFloorCoinPool = true;

    // マウント時に全スロット分の instanceColor を初期化して USE_INSTANCING_COLOR を確定
    SCRATCH_COLOR.set("#cbd5e1");
    for (let i = 0; i < MAX_FLOOR_COINS; i++) {
      SCRATCH_OBJ.position.set(0, -10, 0);
      SCRATCH_OBJ.rotation.set(0, 0, 0);
      SCRATCH_OBJ.scale.set(1, 1, 1);
      SCRATCH_OBJ.updateMatrix();
      mesh.setMatrixAt(i, SCRATCH_OBJ.matrix);
      mesh.setColorAt(i, SCRATCH_COLOR);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.count = 0;
    mesh.visible = false;
    mesh.computeBoundingSphere();
    lastColorSignatureRef.current = "";

    syncFloorCoinsMesh(
      mesh,
      useGameStore.getState().game.floorCoins,
      elapsedRef.current,
      lastColorSignatureRef,
    );

    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      if (state.runEpoch !== prevState.runEpoch || state.uiMode !== "playing") {
        pendingPickupsRef.current.clear();
      }
      if (state.game.floorCoins === prevState.game.floorCoins) return;
      const currentMesh = meshRef.current;
      if (!currentMesh) return;
      prunePendingPickups(pendingPickupsRef.current, state.game.floorCoins);
      syncFloorCoinsMesh(
        currentMesh,
        state.game.floorCoins,
        elapsedRef.current,
        lastColorSignatureRef,
      );
    });

    return () => {
      unsubscribe();
      pendingPickupsRef.current.clear();
    };
  }, []);

  useFrame((_, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const dt = Math.min(rawDelta, 0.05);
    elapsedRef.current += dt;
    const t = elapsedRef.current;

    const state = useGameStore.getState();
    const { game, uiMode } = state;
    const coins = game.floorCoins;

    prunePendingPickups(pendingPickupsRef.current, coins);
    syncFloorCoinsMesh(mesh, coins, t, lastColorSignatureRef);

    // 60fps ウォークオーバー自動回収（playing中かつ未クリア時のみ）
    if (uiMode === "playing" && !isGameCleared(game)) {
      const px = gameAnimationBus.livePlayerPose.x;
      const pz = gameAnimationBus.livePlayerPose.z;
      const scheduledEpoch = state.runEpoch;
      for (let i = 0; i < coins.length; i++) {
        const coin = coins[i];
        if (
          !pendingPickupsRef.current.has(coin.id) &&
          Math.hypot(px - coin.x, pz - coin.z) <= FLOOR_COIN_MAGNET_RADIUS
        ) {
          pendingPickupsRef.current.add(coin.id);
          const targetCoin = coin;
          queueMicrotask(() => {
            const latest = useGameStore.getState();
            if (
              latest.uiMode !== "playing" ||
              isGameCleared(latest.game) ||
              latest.runEpoch !== scheduledEpoch ||
              !latest.game.floorCoins.some(
                (item) =>
                  item === targetCoin ||
                  (item.id === targetCoin.id &&
                    item.spawnedAtMs === targetCoin.spawnedAtMs),
              )
            ) {
              pendingPickupsRef.current.delete(targetCoin.id);
              return;
            }
            latest.collectFloorCoinAction(targetCoin.id);
          });
        }
      }
    } else if (pendingPickupsRef.current.size > 0) {
      pendingPickupsRef.current.clear();
    }
  });

  return (
    <instancedMesh
      ref={meshRef}
      name="floor-coins-pool"
      args={[undefined, undefined, MAX_FLOOR_COINS]}
      castShadow={false}
      receiveShadow={false}
      frustumCulled={false}
    >
      <cylinderGeometry args={[0.085, 0.085, 0.02, 14]} />
      <meshStandardMaterial
        color="#ffffff"
        metalness={0.78}
        roughness={0.22}
        emissive="#3b2c0a"
        emissiveIntensity={0.48}
      />
    </instancedMesh>
  );
}
