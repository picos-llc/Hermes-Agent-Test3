import { useEffect } from "react";
import { Preload } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { gameAnimationBus, useGameStore } from "../state/useGameStore";
import { CasinoRoom } from "./components/CasinoRoom";
import { CoinBurstPool3D } from "./components/CoinBurstPool3D";
import { FloorCoins3D } from "./components/FloorCoins3D";
import { FPSController } from "./components/FPSController";
import { GoldenMedal3D } from "./components/GoldenMedal3D";
import { JankenCabinetBank3D } from "./components/JankenCabinet3D";
import { WallTerminalPC } from "./components/WallTerminalPC";
import { YakuzaBossMonitor } from "./components/YakuzaBossMonitor";

function CanvasMetricsReporter() {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (event: Event) => {
      event.preventDefault();
      gameAnimationBus.renderMetrics.contextLost = true;
    };
    const onRestored = () => {
      gameAnimationBus.renderMetrics.contextLost = false;
    };

    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [gl]);

  useFrame((state) => {
    const metrics = gameAnimationBus.renderMetrics;
    metrics.calls = state.gl.info.render.calls;
    metrics.triangles = state.gl.info.render.triangles;
    metrics.lines = state.gl.info.render.lines;
    metrics.points = state.gl.info.render.points;
    metrics.geometries = state.gl.info.memory.geometries;
    metrics.textures = state.gl.info.memory.textures;
    metrics.programs = state.gl.info.programs?.length ?? 0;
    metrics.width = state.size.width;
    metrics.height = state.size.height;
    metrics.dpr = state.viewport.dpr;
    metrics.contextLost = state.gl.getContext().isContextLost();
    metrics.updatedAtMs = performance.now();
  });

  return null;
}

function CasinoWorldScene() {
  const machines = useGameStore((s) => s.game.machines);
  const targetedEntity = useGameStore((s) => s.targetedEntity);

  return (
    <>
      <CasinoRoom activeMachineCount={machines.length} />
      <YakuzaBossMonitor />
      <WallTerminalPC />
      <FloorCoins3D />
      <GoldenMedal3D />
      <JankenCabinetBank3D
        machines={machines}
        targetedEntity={targetedEntity}
        includeLedAndMods={true}
        capacity={10}
      />
      <CoinBurstPool3D maxCoins={144} />
      <FPSController />
      <CanvasMetricsReporter />
      <Preload all />
    </>
  );
}

export function CasinoCanvas() {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      frameloop="always"
      camera={{ fov: 68, near: 0.08, far: 120, position: [0, 1.52, 5.2] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl, size, viewport }) => {
        gl.setClearColor("#0b0910");
        const metrics = gameAnimationBus.renderMetrics;
        metrics.width = size.width;
        metrics.height = size.height;
        metrics.dpr = viewport.dpr;
        metrics.contextLost = gl.getContext().isContextLost();
      }}
    >
      <CasinoWorldScene />
    </Canvas>
  );
}
