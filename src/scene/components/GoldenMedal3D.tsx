import { useEffect, useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getLuckyMedalPosition } from "../../game/engine";
import { useGameStore } from "../../state/useGameStore";
import { TURRET_POSE } from "../layout";
import {
  createGlowHaloTexture,
  resolvePublicAssetUrl,
} from "../textures/roomTextures";

const GOLDEN_MEDAL_INTERACT_TAG = { kind: "golden_medal" } as const;

const SCRATCH_TURRET = new THREE.Vector3(
  TURRET_POSE.x,
  TURRET_POSE.y,
  TURRET_POSE.z,
);
const SCRATCH_MEDAL = new THREE.Vector3();
const SCRATCH_MID = new THREE.Vector3();
const SCRATCH_DIR = new THREE.Vector3();
const SCRATCH_UP = new THREE.Vector3(0, 1, 0);
const SCRATCH_QUAT = new THREE.Quaternion();

function markMedalPickable(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.layers.enable(1);
  obj.userData.interactTarget = GOLDEN_MEDAL_INTERACT_TAG;
}

export function GoldenMedal3D() {
  const luckyEvent = useGameStore((s) => s.game.luckyEvent);
  const luckyAutoCatchLevel = useGameStore((s) => s.game.luckyAutoCatchLevel);

  const medalGroupRef = useRef<THREE.Group>(null);
  const medalSpinnerRef = useRef<THREE.Group>(null);
  const haloMeshRef = useRef<THREE.Mesh>(null);
  const frontMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const backMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const turretHeadRef = useRef<THREE.Group>(null);
  const laserGroupRef = useRef<THREE.Group>(null);
  const outerLaserMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const activeEventIdRef = useRef<number | null>(null);
  const smoothAngleRef = useRef(0);
  const elapsedRef = useRef(0);

  const showTurret = luckyAutoCatchLevel >= 1;
  const hasMedal = luckyEvent !== null;
  const showLaser =
    luckyEvent !== null &&
    luckyAutoCatchLevel >= 1 &&
    luckyEvent.autoCatchRemainingMs !== null;

  // メダルテクスチャ & ハローテクスチャの StrictMode 安全管理
  useEffect(() => {
    if (!hasMedal) return;

    let cancelled = false;
    const loader = new THREE.TextureLoader();
    const medalTex = loader.load(
      resolvePublicAssetUrl("images/golden-medal.webp"),
      (loaded) => {
        if (cancelled) return;
        loaded.needsUpdate = true;
      },
      undefined,
      () => {
        // 画像読み込み失敗時もゴールドコイン本体は継続描画
      },
    );
    medalTex.colorSpace = THREE.SRGBColorSpace;
    medalTex.repeat.set(0.58, 0.58);
    medalTex.offset.set(0.21, 0.21);

    const haloTex = createGlowHaloTexture();

    if (frontMatRef.current) {
      frontMatRef.current.map = medalTex;
      frontMatRef.current.needsUpdate = true;
    }
    if (backMatRef.current) {
      backMatRef.current.map = medalTex;
      backMatRef.current.needsUpdate = true;
    }
    if (haloMatRef.current) {
      haloMatRef.current.map = haloTex;
      haloMatRef.current.needsUpdate = true;
    }

    return () => {
      cancelled = true;
      if (frontMatRef.current) frontMatRef.current.map = null;
      if (backMatRef.current) backMatRef.current.map = null;
      if (haloMatRef.current) haloMatRef.current.map = null;
      medalTex.dispose();
      haloTex.dispose();
    };
  }, [hasMedal]);

  useLayoutEffect(() => {
    const ev = useGameStore.getState().game.luckyEvent;
    if (!ev) return;
    const pos = getLuckyMedalPosition(ev);
    activeEventIdRef.current = ev.id;
    smoothAngleRef.current = ev.orbitAngle;
    SCRATCH_MEDAL.set(pos.x, pos.y, pos.z);
    if (medalGroupRef.current) {
      medalGroupRef.current.position.copy(SCRATCH_MEDAL);
    }
    if (turretHeadRef.current) {
      turretHeadRef.current.lookAt(SCRATCH_MEDAL);
    }
    if (laserGroupRef.current && showLaser) {
      SCRATCH_DIR.subVectors(SCRATCH_MEDAL, SCRATCH_TURRET);
      const len = SCRATCH_DIR.length();
      if (len > 1e-4) {
        SCRATCH_DIR.divideScalar(len);
        SCRATCH_MID.addVectors(SCRATCH_TURRET, SCRATCH_MEDAL).multiplyScalar(0.5);
        SCRATCH_QUAT.setFromUnitVectors(SCRATCH_UP, SCRATCH_DIR);
        laserGroupRef.current.position.copy(SCRATCH_MID);
        laserGroupRef.current.quaternion.copy(SCRATCH_QUAT);
        laserGroupRef.current.scale.set(1, len, 1);
      }
    }
  }, [luckyEvent?.id, showLaser]);

  useFrame((r3fState, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    elapsedRef.current += dt;

    const state = useGameStore.getState();
    const ev = state.game.luckyEvent;

    if (!ev) {
      activeEventIdRef.current = null;
      return;
    }

    if (activeEventIdRef.current !== ev.id) {
      activeEventIdRef.current = ev.id;
      smoothAngleRef.current = ev.orbitAngle;
    } else {
      smoothAngleRef.current += ev.orbitSpeed * dt;
      const diff = Math.atan2(
        Math.sin(ev.orbitAngle - smoothAngleRef.current),
        Math.cos(ev.orbitAngle - smoothAngleRef.current),
      );
      smoothAngleRef.current += diff * Math.min(1, dt * 8);
    }

    const angle = smoothAngleRef.current;
    const mx = ev.orbitCenterX + Math.cos(angle) * ev.orbitRadius;
    const my = ev.orbitHeight + Math.sin(angle * 2) * 0.18;
    const mz = ev.orbitCenterZ + Math.sin(angle) * ev.orbitRadius;
    SCRATCH_MEDAL.set(mx, my, mz);

    if (medalGroupRef.current) {
      medalGroupRef.current.position.copy(SCRATCH_MEDAL);
    }

    if (haloMeshRef.current) {
      haloMeshRef.current.quaternion.copy(r3fState.camera.quaternion);
    }

    if (medalSpinnerRef.current) {
      medalSpinnerRef.current.rotation.y += dt * 2.6;
    }

    if (turretHeadRef.current) {
      turretHeadRef.current.lookAt(SCRATCH_MEDAL);
    }

    if (
      laserGroupRef.current &&
      state.game.luckyAutoCatchLevel >= 1 &&
      ev.autoCatchRemainingMs !== null
    ) {
      SCRATCH_DIR.subVectors(SCRATCH_MEDAL, SCRATCH_TURRET);
      const len = SCRATCH_DIR.length();
      if (len > 1e-4) {
        SCRATCH_DIR.divideScalar(len);
        SCRATCH_MID.addVectors(SCRATCH_TURRET, SCRATCH_MEDAL).multiplyScalar(0.5);
        SCRATCH_QUAT.setFromUnitVectors(SCRATCH_UP, SCRATCH_DIR);

        laserGroupRef.current.position.copy(SCRATCH_MID);
        laserGroupRef.current.quaternion.copy(SCRATCH_QUAT);
        laserGroupRef.current.scale.set(1, len, 1);

        if (outerLaserMatRef.current) {
          outerLaserMatRef.current.opacity =
            0.48 + 0.28 * Math.sin(elapsedRef.current * 24);
        }
      }
    }
  });

  return (
    <group name="golden-medal-surveillance">
      {/* 天井監視ハック・ジンバルタレット（luckyAutoCatchLevel >= 1 で稼働表示） */}
      {showTurret && (
        <group
          name="surveillance-turret"
          position={[TURRET_POSE.x, TURRET_POSE.y, TURRET_POSE.z]}
        >
          {/* 天井ベースマウント */}
          <mesh position={[0, 0.2, 0]}>
            <cylinderGeometry args={[0.18, 0.24, 0.14, 14]} />
            <meshStandardMaterial
              color="#1b2230"
              roughness={0.45}
              metalness={0.75}
            />
          </mesh>
          <mesh position={[0, 0.08, 0]}>
            <cylinderGeometry args={[0.1, 0.14, 0.14, 12]} />
            <meshStandardMaterial
              color="#283142"
              roughness={0.4}
              metalness={0.8}
            />
          </mesh>

          {/* 旋回ジンバルヘッド */}
          <group ref={turretHeadRef}>
            <mesh>
              <sphereGeometry args={[0.14, 14, 10]} />
              <meshStandardMaterial
                color="#1f2937"
                roughness={0.35}
                metalness={0.85}
              />
            </mesh>
            {/* 照準バレル & マゼンタセンサーレンズ */}
            <mesh position={[0, 0, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.045, 0.06, 0.2, 12]} />
              <meshStandardMaterial
                color="#334155"
                roughness={0.35}
                metalness={0.85}
              />
            </mesh>
            <mesh position={[0, 0, 0.255]}>
              <sphereGeometry args={[0.04, 10, 8]} />
              <meshBasicMaterial color="#e879f9" toneMapped={false} />
            </mesh>
          </group>
        </group>
      )}

      {/* 旋回中の3Dゴールデンメダル（luckyEvent !== null のときのみマウント） */}
      {hasMedal && (
        <group ref={medalGroupRef} name="golden-medal-orbit">
          {/* 判定用の広めヒットスフィア（Layer 1） */}
          <mesh ref={markMedalPickable}>
            <sphereGeometry args={[0.42, 12, 10]} />
            <meshBasicMaterial
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>

          {/* 柔らかな発光ハロー */}
          <mesh ref={haloMeshRef}>
            <planeGeometry args={[1.25, 1.25]} />
            <meshBasicMaterial
              ref={haloMatRef}
              color="#fde047"
              transparent
              opacity={0.45}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>

          <group ref={medalSpinnerRef}>
            {/* メダル側面リブ */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.32, 0.32, 0.056, 28, 1, true]} />
              <meshStandardMaterial
                color="#f59e0b"
                metalness={0.88}
                roughness={0.22}
                emissive="#78350f"
                emissiveIntensity={0.45}
              />
            </mesh>

            {/* 外周ベゼルリング */}
            <mesh>
              <torusGeometry args={[0.32, 0.02, 8, 28]} />
              <meshStandardMaterial
                color="#fde047"
                metalness={0.9}
                roughness={0.18}
                emissive="#92400e"
                emissiveIntensity={0.35}
              />
            </mesh>

            {/* 表面（golden-medal.webp 円形クロップ） */}
            <mesh ref={markMedalPickable} position={[0, 0, 0.028]}>
              <circleGeometry args={[0.315, 28]} />
              <meshStandardMaterial
                ref={frontMatRef}
                color="#ffffff"
                metalness={0.62}
                roughness={0.24}
                emissive="#6b4408"
                emissiveIntensity={0.45}
              />
            </mesh>

            {/* 裏面 */}
            <mesh
              ref={markMedalPickable}
              position={[0, 0, -0.028]}
              rotation={[0, Math.PI, 0]}
            >
              <circleGeometry args={[0.315, 28]} />
              <meshStandardMaterial
                ref={backMatRef}
                color="#ffffff"
                metalness={0.62}
                roughness={0.24}
                emissive="#6b4408"
                emissiveIntensity={0.45}
              />
            </mesh>
          </group>
        </group>
      )}

      {/* 監視ハック捕捉マゼンタレーザー（CylinderGeometry 二重層） */}
      {showLaser && (
        <group ref={laserGroupRef} name="surveillance-capture-laser">
          <mesh>
            <cylinderGeometry args={[0.015, 0.015, 1, 8]} />
            <meshBasicMaterial color="#fdf4ff" toneMapped={false} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.044, 0.044, 1, 8]} />
            <meshBasicMaterial
              ref={outerLaserMatRef}
              color="#e879f9"
              transparent
              opacity={0.55}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}
