import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { gameAnimationBus, useGameStore } from "../../state/useGameStore";
import { TERMINAL_POSE } from "../layout";
import { TerminalScreenCanvas } from "../textures/roomTextures";

const TERMINAL_INTERACT_TAG = { kind: "terminal" } as const;

function markTerminalPartition(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.layers.enable(1);
  obj.userData.isTerminalPartition = true;
}

function markTerminalMesh(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.layers.enable(1);
  obj.userData.interactTarget = TERMINAL_INTERACT_TAG;
}

export function WallTerminalPC() {
  const screenMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const bezelMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const statusBarMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const terminalCanvasRef = useRef<TerminalScreenCanvas | null>(null);

  useEffect(() => {
    const controller = new TerminalScreenCanvas();
    terminalCanvasRef.current = controller;
    if (screenMatRef.current) {
      screenMatRef.current.map = controller.texture;
      screenMatRef.current.needsUpdate = true;
    }
    return () => {
      if (screenMatRef.current) {
        screenMatRef.current.map = null;
      }
      terminalCanvasRef.current = null;
      controller.dispose();
    };
  }, []);

  useFrame(() => {
    const state = useGameStore.getState();
    const isTargeted =
      state.uiMode === "playing" && state.targetedEntity?.kind === "terminal";

    if (bezelMatRef.current) {
      bezelMatRef.current.emissive.set(isTargeted ? "#10b981" : "#064e3b");
      bezelMatRef.current.emissiveIntensity = isTargeted ? 0.85 : 0.2;
    }

    if (statusBarMatRef.current) {
      statusBarMatRef.current.emissiveIntensity = isTargeted ? 1.5 : 0.7;
    }

    if (terminalCanvasRef.current) {
      const { game } = state;
      // Keep canvas readout synced to live cash/machine/debt/target state
      void gameAnimationBus.livePlayerPose;
      terminalCanvasRef.current.update({
        cash: game.cash,
        machineCount: game.machines.length,
        debt: game.debt,
        targeted: isTargeted,
      });
    }
  });

  return (
    <group
      name="wall-terminal-pc"
      position={[TERMINAL_POSE.x, TERMINAL_POSE.y, TERMINAL_POSE.z]}
      rotation={[0, TERMINAL_POSE.rotY, 0]}
    >
      {/* 背面スチールパーテーション（TERMINAL_OBSTACLE_BOX内・視線遮蔽専用） */}
      <mesh
        ref={markTerminalPartition}
        position={[0, 1.12, -0.2]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.84, 2.24, 0.12]} />
        <meshStandardMaterial
          color="#1e2430"
          roughness={0.62}
          metalness={0.45}
        />
      </mesh>

      {/* 上部エメラルドステータスバー */}
      <mesh position={[0, 2.27, -0.19]}>
        <boxGeometry args={[0.78, 0.06, 0.14]} />
        <meshStandardMaterial
          ref={statusBarMatRef}
          color="#059669"
          emissive="#34d399"
          emissiveIntensity={0.7}
          roughness={0.35}
        />
      </mesh>

      {/* スチール作業デスク */}
      <mesh
        ref={markTerminalMesh}
        position={[0, 0.74, 0.04]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.82, 0.05, 0.4]} />
        <meshStandardMaterial
          color="#28303f"
          roughness={0.45}
          metalness={0.6}
        />
      </mesh>

      {/* デスク脚 */}
      <mesh position={[-0.36, 0.37, 0.16]}>
        <boxGeometry args={[0.05, 0.74, 0.05]} />
        <meshStandardMaterial color="#181c24" roughness={0.6} metalness={0.5} />
      </mesh>
      <mesh position={[0.36, 0.37, 0.16]}>
        <boxGeometry args={[0.05, 0.74, 0.05]} />
        <meshStandardMaterial color="#181c24" roughness={0.6} metalness={0.5} />
      </mesh>

      {/* CRT/LCD モニター筐体＋発光画面（中央高さ y = TERMINAL_POSE.interactY = 1.18） */}
      <group position={[0, TERMINAL_POSE.interactY, -0.02]} rotation={[-0.08, 0, 0]}>
        <mesh ref={markTerminalMesh}>
          <boxGeometry args={[0.58, 0.44, 0.14]} />
          <meshStandardMaterial
            ref={bezelMatRef}
            color="#151c24"
            emissive="#064e3b"
            emissiveIntensity={0.2}
            roughness={0.45}
            metalness={0.4}
          />
        </mesh>

        {/* スクリーン */}
        <mesh ref={markTerminalMesh} position={[0, 0, 0.072]}>
          <planeGeometry args={[0.5, 0.36]} />
          <meshBasicMaterial ref={screenMatRef} toneMapped={false} />
        </mesh>
      </group>

      {/* モニタースタンド支柱 */}
      <mesh position={[0, 0.87, -0.05]}>
        <boxGeometry args={[0.14, 0.22, 0.1]} />
        <meshStandardMaterial color="#11161f" roughness={0.55} metalness={0.5} />
      </mesh>

      {/* キーボード & マウス */}
      <mesh ref={markTerminalMesh} position={[-0.06, 0.78, 0.15]}>
        <boxGeometry args={[0.38, 0.025, 0.14]} />
        <meshStandardMaterial color="#1b222e" roughness={0.6} metalness={0.25} />
      </mesh>
      <mesh ref={markTerminalMesh} position={[0.21, 0.78, 0.15]}>
        <boxGeometry args={[0.07, 0.022, 0.1]} />
        <meshStandardMaterial color="#1b222e" roughness={0.55} metalness={0.25} />
      </mesh>
    </group>
  );
}
