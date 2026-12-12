import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { getCurrentCollectionRule } from "../../game/engine";
import { gameAnimationBus, useGameStore } from "../../state/useGameStore";
import {
  BOSS_MONITOR_POSE,
  BOSS_MONITOR_SIZE,
  PATROL_BEACON_POSES,
} from "../layout";
import { BossMonitorCanvas } from "../textures/roomTextures";

export function YakuzaBossMonitor() {
  const screenMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const frameMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const domeMatRefs = useRef<Array<THREE.MeshStandardMaterial | null>>([]);
  const alarmLightRef = useRef<THREE.PointLight>(null);
  const reflectorRefs = useRef<Array<THREE.Mesh | null>>([]);
  const bossCanvasRef = useRef<BossMonitorCanvas | null>(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    const controller = new BossMonitorCanvas();
    bossCanvasRef.current = controller;
    if (screenMatRef.current) {
      screenMatRef.current.map = controller.texture;
      screenMatRef.current.needsUpdate = true;
    }
    return () => {
      if (screenMatRef.current) {
        screenMatRef.current.map = null;
      }
      bossCanvasRef.current = null;
      controller.dispose();
    };
  }, []);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    elapsedRef.current += dt;
    const t = elapsedRef.current;

    // gameAnimationBus.collectionFlashMs の唯一の減算オーナー
    if (gameAnimationBus.collectionFlashMs > 0) {
      const flashDt = Math.min(rawDelta, 0.25);
      gameAnimationBus.collectionFlashMs = Math.max(
        0,
        gameAnimationBus.collectionFlashMs - flashDt * 1000,
      );
    }
    const alertActive = gameAnimationBus.collectionFlashMs > 0;

    if (alarmLightRef.current) {
      alarmLightRef.current.intensity = alertActive
        ? 80 + 80 * (0.5 + 0.5 * Math.sin(t * 14))
        : 0;
    }

    const domeIntensity = alertActive
      ? 1.6 + 1.8 * Math.abs(Math.sin(t * 14))
      : 0.15;
    for (const domeMat of domeMatRefs.current) {
      if (domeMat) {
        domeMat.emissiveIntensity = domeIntensity;
      }
    }

    if (frameMatRef.current) {
      if (alertActive) {
        frameMatRef.current.emissive.set("#ef4444");
        frameMatRef.current.emissiveIntensity = 0.8 + 0.7 * Math.abs(Math.sin(t * 14));
      } else {
        frameMatRef.current.emissive.set("#2b0910");
        frameMatRef.current.emissiveIntensity = 0.2;
      }
    }

    if (alertActive) {
      for (const reflector of reflectorRefs.current) {
        if (reflector) {
          reflector.rotation.y += dt * 10.5;
        }
      }
    }

    if (bossCanvasRef.current) {
      const game = useGameStore.getState().game;
      const rule = getCurrentCollectionRule(game);
      bossCanvasRef.current.update({
        cash: game.cash,
        debt: game.debt,
        yakuzaFunds: game.yakuzaFunds,
        nextThreshold: rule ? rule.threshold : null,
        alertActive,
        alertPhase: alertActive ? Math.floor(t * 10) : 0,
      });
    }
  });

  return (
    <group name="yakuza-boss-monitor-system">
      {/* 常設の赤色アラームライト（条件付きアンマウント禁止・intensityのみで切替） */}
      <pointLight
        ref={alarmLightRef}
        position={[0, 3.45, -4.6]}
        color="#ff1e2d"
        intensity={0}
        distance={22}
        decay={2}
        castShadow={false}
      />

      {/* 北壁巨大闇金社長モニター */}
      <group
        position={[BOSS_MONITOR_POSE.x, BOSS_MONITOR_POSE.y, BOSS_MONITOR_POSE.z]}
      >
        <mesh>
          <boxGeometry
            args={[
              BOSS_MONITOR_SIZE.width,
              BOSS_MONITOR_SIZE.height,
              BOSS_MONITOR_SIZE.depth,
            ]}
          />
          <meshStandardMaterial
            ref={frameMatRef}
            color="#18181f"
            roughness={0.5}
            metalness={0.65}
            emissive="#2b0910"
            emissiveIntensity={0.2}
          />
        </mesh>

        {/* 表示スクリーン */}
        <mesh position={[0, 0, BOSS_MONITOR_SIZE.depth * 0.5 + 0.01]}>
          <planeGeometry
            args={[BOSS_MONITOR_SIZE.width - 0.28, BOSS_MONITOR_SIZE.height - 0.26]}
          />
          <meshBasicMaterial
            ref={screenMatRef}
            toneMapped={false}
            fog={true}
          />
        </mesh>
      </group>

      {/* 4基の赤色回転パトランプ */}
      {PATROL_BEACON_POSES.map((beacon, index) => (
        <group key={beacon.id} position={[beacon.x, beacon.y, beacon.z]}>
          {/* 天井台座 */}
          <mesh position={[0, 0.14, 0]}>
            <cylinderGeometry args={[0.14, 0.16, 0.08, 12]} />
            <meshStandardMaterial
              color="#181a22"
              roughness={0.5}
              metalness={0.7}
            />
          </mesh>

          {/* 回転反射板 */}
          <mesh
            ref={(el) => {
              reflectorRefs.current[index] = el;
            }}
            position={[0, 0.02, 0]}
            rotation={[0, beacon.phase, 0]}
          >
            <boxGeometry args={[0.12, 0.12, 0.035]} />
            <meshBasicMaterial color="#ffd5d5" toneMapped={false} />
          </mesh>

          {/* 赤色半透明ドーム */}
          <mesh position={[0, 0.01, 0]}>
            <cylinderGeometry args={[0.1, 0.12, 0.2, 14]} />
            <meshStandardMaterial
              ref={(el) => {
                domeMatRefs.current[index] = el;
              }}
              color="#dc2626"
              emissive="#ef4444"
              emissiveIntensity={0.15}
              roughness={0.25}
              metalness={0.1}
              transparent
              opacity={0.78}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
