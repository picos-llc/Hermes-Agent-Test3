import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  CABINET_SLOTS,
  FLUORESCENT_FIXTURE_POSES,
  PILLAR_POSES,
  ROOM_DIMENSIONS,
  TERMINAL_POSE,
} from "../layout";
import {
  type CasinoRoomResources,
  createCasinoRoomResources,
  disposeCasinoRoomResources,
} from "../textures/sharedResources";

interface CasinoRoomProps {
  activeMachineCount: number;
}

const SCRATCH_DUMMY = new THREE.Object3D();
const SCRATCH_COLOR = new THREE.Color();
const TOTAL_CONTACT_SHADOW_SLOTS = 4 + 1 + CABINET_SLOTS.length;

function enableLayer1AndFreeze(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.layers.enable(1);
  obj.matrixAutoUpdate = false;
  obj.updateMatrix();
}

function freezeStaticMatrix(obj: THREE.Object3D | null): void {
  if (!obj) return;
  obj.matrixAutoUpdate = false;
  obj.updateMatrix();
}

export function CasinoRoom({ activeMachineCount }: CasinoRoomProps) {
  const [resources, setResources] = useState<CasinoRoomResources | null>(null);

  const pillarsRef = useRef<THREE.InstancedMesh>(null);
  const collarsRef = useRef<THREE.InstancedMesh>(null);
  const fixtureHousingsRef = useRef<THREE.InstancedMesh>(null);
  const fixtureTubesRef = useRef<THREE.InstancedMesh>(null);
  const slotPadsRef = useRef<THREE.InstancedMesh>(null);
  const contactShadowsRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const bundle = createCasinoRoomResources();
    setResources(bundle);
    return () => {
      disposeCasinoRoomResources(bundle);
    };
  }, []);

  // Populate static architecture instances once resources mount
  useLayoutEffect(() => {
    if (!resources) return;

    if (pillarsRef.current) {
      const mesh = pillarsRef.current;
      PILLAR_POSES.forEach((p, idx) => {
        SCRATCH_DUMMY.position.set(p.x, p.y, p.z);
        SCRATCH_DUMMY.rotation.set(0, 0, 0);
        SCRATCH_DUMMY.scale.set(1, 1, 1);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(idx, SCRATCH_DUMMY.matrix);
      });
      mesh.count = PILLAR_POSES.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.layers.enable(1);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }

    if (collarsRef.current) {
      const mesh = collarsRef.current;
      PILLAR_POSES.forEach((p, idx) => {
        SCRATCH_DUMMY.position.set(p.x, 0.22, p.z);
        SCRATCH_DUMMY.rotation.set(0, 0, 0);
        SCRATCH_DUMMY.scale.set(1, 1, 1);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(idx, SCRATCH_DUMMY.matrix);
      });
      mesh.count = PILLAR_POSES.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }

    if (fixtureHousingsRef.current) {
      const mesh = fixtureHousingsRef.current;
      FLUORESCENT_FIXTURE_POSES.forEach((f, idx) => {
        SCRATCH_DUMMY.position.set(f.x, f.y + 0.05, f.z);
        SCRATCH_DUMMY.rotation.set(0, f.rotY, 0);
        SCRATCH_DUMMY.scale.set(1, 1, 1);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(idx, SCRATCH_DUMMY.matrix);
      });
      mesh.count = FLUORESCENT_FIXTURE_POSES.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }

    if (fixtureTubesRef.current) {
      const mesh = fixtureTubesRef.current;
      FLUORESCENT_FIXTURE_POSES.forEach((f, idx) => {
        SCRATCH_DUMMY.position.set(f.x, f.y - 0.01, f.z);
        SCRATCH_DUMMY.rotation.set(0, f.rotY, 0);
        SCRATCH_DUMMY.scale.set(1, 1, 1);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(idx, SCRATCH_DUMMY.matrix);
      });
      mesh.count = FLUORESCENT_FIXTURE_POSES.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }
  }, [resources]);

  // Update slot floor pad tints & contact shadows whenever machine count changes
  useLayoutEffect(() => {
    if (!resources) return;
    const clampedCount = Math.max(
      0,
      Math.min(CABINET_SLOTS.length, Math.floor(activeMachineCount)),
    );

    if (slotPadsRef.current) {
      const mesh = slotPadsRef.current;
      CABINET_SLOTS.forEach((slot, idx) => {
        SCRATCH_DUMMY.position.set(slot.x, 0.004, slot.z);
        SCRATCH_DUMMY.rotation.set(0, slot.rotY, 0);
        SCRATCH_DUMMY.scale.set(1, 1, 1);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(idx, SCRATCH_DUMMY.matrix);

        const isOwned = slot.id <= clampedCount;
        SCRATCH_COLOR.set(isOwned ? "#8a6220" : "#1f2430");
        mesh.setColorAt(idx, SCRATCH_COLOR);
      });
      mesh.count = CABINET_SLOTS.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.computeBoundingSphere();
    }

    if (contactShadowsRef.current) {
      const mesh = contactShadowsRef.current;
      let cursor = 0;

      // 4 structural pillars
      for (const p of PILLAR_POSES) {
        SCRATCH_DUMMY.position.set(p.x, 0.002, p.z);
        SCRATCH_DUMMY.rotation.set(0, 0, 0);
        SCRATCH_DUMMY.scale.set(1.2, 1, 1.2);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(cursor++, SCRATCH_DUMMY.matrix);
      }

      // Wall Terminal PC station
      SCRATCH_DUMMY.position.set(TERMINAL_POSE.x, 0.002, TERMINAL_POSE.z);
      SCRATCH_DUMMY.rotation.set(0, TERMINAL_POSE.rotY, 0);
      SCRATCH_DUMMY.scale.set(1.3, 1, 1.1);
      SCRATCH_DUMMY.updateMatrix();
      mesh.setMatrixAt(cursor++, SCRATCH_DUMMY.matrix);

      // Active cabinets
      for (let i = 0; i < clampedCount; i++) {
        const slot = CABINET_SLOTS[i];
        SCRATCH_DUMMY.position.set(slot.x, 0.002, slot.z);
        SCRATCH_DUMMY.rotation.set(0, slot.rotY, 0);
        SCRATCH_DUMMY.scale.set(0.95, 1, 0.95);
        SCRATCH_DUMMY.updateMatrix();
        mesh.setMatrixAt(cursor++, SCRATCH_DUMMY.matrix);
      }

      mesh.count = cursor;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [resources, activeMachineCount]);

  const halfW = ROOM_DIMENSIONS.width * 0.5;
  const halfD = ROOM_DIMENSIONS.depth * 0.5;
  const wallH = ROOM_DIMENSIONS.height;

  return (
    <group name="casino-room">
      <color attach="background" args={["#0b0910"]} />
      <fogExp2 attach="fog" args={["#0b0910", 0.055]} />

      {/* 固定ライトリグ（マウント後に増減・アンマウント禁止） */}
      <ambientLight intensity={0.4} color="#8c84aa" />
      <hemisphereLight args={["#ffd098", "#100d18", 0.44]} />
      <directionalLight
        position={[3.5, 7.5, 4.0]}
        intensity={1.9}
        color="#ffd9a8"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-normalBias={0.02}
        shadow-bias={-0.0001}
        shadow-camera-near={0.5}
        shadow-camera-far={26}
        shadow-camera-left={-9}
        shadow-camera-right={9}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
      />
      <pointLight
        position={[0, 3.55, 0.5]}
        intensity={60}
        distance={14}
        decay={2}
        color="#ffb454"
        castShadow={false}
      />
      <pointLight
        position={[0, 3.55, -2.5]}
        intensity={60}
        distance={14}
        decay={2}
        color="#ffb454"
        castShadow={false}
      />

      {resources && (
        <>
          {/* コンクリート床 */}
          <mesh
            ref={freezeStaticMatrix}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, 0, 0]}
            receiveShadow
            material={resources.floorMaterial}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.width, ROOM_DIMENSIONS.depth]} />
          </mesh>

          {/* 天井（Layer 1 レイキャスト遮蔽有効） */}
          <mesh
            ref={enableLayer1AndFreeze}
            rotation={[Math.PI / 2, 0, 0]}
            position={[0, wallH, 0]}
            material={resources.ceilingMaterial}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.width, ROOM_DIMENSIONS.depth]} />
          </mesh>

          {/* 4壁（Layer 1 レイキャスト遮蔽有効） */}
          <mesh
            ref={enableLayer1AndFreeze}
            position={[0, wallH * 0.5, -halfD]}
            receiveShadow
            material={resources.wallMaterialNS}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.width, wallH]} />
          </mesh>
          <mesh
            ref={enableLayer1AndFreeze}
            position={[0, wallH * 0.5, halfD]}
            rotation={[0, Math.PI, 0]}
            receiveShadow
            material={resources.wallMaterialNS}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.width, wallH]} />
          </mesh>
          <mesh
            ref={enableLayer1AndFreeze}
            position={[-halfW, wallH * 0.5, 0]}
            rotation={[0, Math.PI / 2, 0]}
            receiveShadow
            material={resources.wallMaterialEW}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.depth, wallH]} />
          </mesh>
          <mesh
            ref={enableLayer1AndFreeze}
            position={[halfW, wallH * 0.5, 0]}
            rotation={[0, -Math.PI / 2, 0]}
            receiveShadow
            material={resources.wallMaterialEW}
          >
            <planeGeometry args={[ROOM_DIMENSIONS.depth, wallH]} />
          </mesh>

          {/* 4本のコンクリート柱 + トラ柄ベースカラー */}
          <instancedMesh
            ref={pillarsRef}
            args={[resources.pillarGeometry, resources.pillarMaterial, PILLAR_POSES.length]}
            castShadow
            receiveShadow
          />
          <instancedMesh
            ref={collarsRef}
            args={[
              resources.hazardCollarGeometry,
              resources.hazardMaterial,
              PILLAR_POSES.length,
            ]}
            receiveShadow
          />

          {/* 垂れ下がる天井配線ケーブル（結合済み1ドローコール） */}
          <mesh
            ref={freezeStaticMatrix}
            geometry={resources.cableGeometry}
            material={resources.cableMaterial}
          />

          {/* 蛍光灯筐体 & 暖色アンバー発光管 */}
          <instancedMesh
            ref={fixtureHousingsRef}
            args={[
              resources.fixtureHousingGeometry,
              resources.fixtureHousingMaterial,
              FLUORESCENT_FIXTURE_POSES.length,
            ]}
          />
          <instancedMesh
            ref={fixtureTubesRef}
            args={[
              resources.fixtureTubeGeometry,
              resources.fixtureTubeMaterial,
              FLUORESCENT_FIXTURE_POSES.length,
            ]}
          />

          {/* 10台分のスロット床パッド */}
          <instancedMesh
            ref={slotPadsRef}
            args={[
              resources.slotPadGeometry,
              resources.slotPadMaterial,
              CABINET_SLOTS.length,
            ]}
            receiveShadow
          />

          {/* 接地コンタクトシャドウ */}
          <instancedMesh
            ref={contactShadowsRef}
            args={[
              resources.contactShadowGeometry,
              resources.contactShadowMaterial,
              TOTAL_CONTACT_SHADOW_SLOTS,
            ]}
          />
        </>
      )}
    </group>
  );
}
