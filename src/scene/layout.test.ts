import { describe, expect, it } from "vitest";
import * as CONSTANTS from "../game/constants";
import { clampPlayerPose } from "../game/engine";
import {
  BOSS_MONITOR_POSE,
  BOSS_MONITOR_SIZE,
  CABINET_BUTTON_LOCAL_OFFSETS,
  CABINET_DIMENSIONS,
  CABINET_SLOTS,
  CEILING_CABLE_CURVES,
  computeCabinetButtonWorldPosition,
  DEFAULT_PLAYER_POSE,
  FLOOR_COIN_MAGNET_RADIUS,
  FLOOR_COIN_SPAWN_ZONES,
  FLUORESCENT_FIXTURE_POSES,
  getActiveObstacles,
  PATROL_BEACON_POSES,
  PILLAR_DIMENSIONS,
  PILLAR_OBSTACLE_BOXES,
  PILLAR_POSES,
  PLAYER_MOVEMENT,
  RAYCAST_MEDAL_RANGE,
  RAYCAST_PICKUP_RANGE,
  resolvePlayerMovement,
  ROOM_DIMENSIONS,
  ROOM_WALK_BOUNDS,
  TERMINAL_OBSTACLE_BOX,
  TERMINAL_POSE,
  TURRET_POSE,
} from "./layout";

describe("src/scene/layout.ts", () => {
  it("re-exports single-source-of-truth spatial constants matching src/game/constants.ts", () => {
    expect(ROOM_DIMENSIONS).toBe(CONSTANTS.ROOM_DIMENSIONS);
    expect(ROOM_WALK_BOUNDS).toBe(CONSTANTS.ROOM_WALK_BOUNDS);
    expect(DEFAULT_PLAYER_POSE).toBe(CONSTANTS.DEFAULT_PLAYER_POSE);
    expect(PILLAR_OBSTACLE_BOXES).toBe(CONSTANTS.PILLAR_OBSTACLE_BOXES);
    expect(TERMINAL_OBSTACLE_BOX).toBe(CONSTANTS.TERMINAL_OBSTACLE_BOX);
    expect(CABINET_SLOTS).toBe(CONSTANTS.CABINET_SLOTS);
    expect(TERMINAL_POSE).toBe(CONSTANTS.TERMINAL_POSE);
    expect(BOSS_MONITOR_POSE).toBe(CONSTANTS.BOSS_MONITOR_POSE);
    expect(TURRET_POSE).toBe(CONSTANTS.TURRET_POSE);
    expect(CABINET_BUTTON_LOCAL_OFFSETS).toBe(
      CONSTANTS.CABINET_BUTTON_LOCAL_OFFSETS,
    );
    expect(FLOOR_COIN_SPAWN_ZONES).toBe(CONSTANTS.FLOOR_COIN_SPAWN_ZONES);
    expect(FLOOR_COIN_MAGNET_RADIUS).toBe(CONSTANTS.FLOOR_COIN_MAGNET_RADIUS);
    expect(RAYCAST_PICKUP_RANGE).toBe(CONSTANTS.RAYCAST_PICKUP_RANGE);
    expect(RAYCAST_MEDAL_RANGE).toBe(CONSTANTS.RAYCAST_MEDAL_RANGE);
  });

  it("defines valid architecture dimensions, beacons, fixtures, and drooping cables clear of eye height", () => {
    expect(CABINET_DIMENSIONS).toEqual({ width: 0.54, height: 1.48, depth: 0.58 });
    expect(PILLAR_DIMENSIONS).toEqual({ width: 0.6, height: 4.0, depth: 0.6 });
    expect(BOSS_MONITOR_SIZE).toEqual({ width: 4.8, height: 2.5, depth: 0.22 });
    expect(PLAYER_MOVEMENT).toEqual({
      walkSpeed: 4.5,
      sprintSpeed: 6.8,
      keyYawSpeed: 2.0,
      keyPitchSpeed: 1.5,
    });

    expect(PILLAR_POSES).toHaveLength(4);
    for (const pillar of PILLAR_POSES) {
      expect(Math.abs(pillar.x)).toBeCloseTo(4.8, 6);
      expect(pillar.y).toBeCloseTo(2.0, 6);
      expect([2.6, -3.2]).toContain(Number(pillar.z.toFixed(2)));
    }

    expect(PATROL_BEACON_POSES).toHaveLength(4);
    expect(PATROL_BEACON_POSES.map((b) => [b.x, b.y, b.z])).toEqual([
      [-2.65, 3.65, -5.6],
      [2.65, 3.65, -5.6],
      [-3.5, 3.85, 0.4],
      [3.5, 3.85, 0.4],
    ]);

    expect(FLUORESCENT_FIXTURE_POSES).toHaveLength(6);
    for (const fixture of FLUORESCENT_FIXTURE_POSES) {
      expect(fixture.y).toBeGreaterThan(3.5);
      expect(Math.abs(fixture.x)).toBeLessThan(ROOM_DIMENSIONS.width / 2);
      expect(Math.abs(fixture.z)).toBeLessThan(ROOM_DIMENSIONS.depth / 2);
    }

    expect(CEILING_CABLE_CURVES).toHaveLength(6);
    for (const curve of CEILING_CABLE_CURVES) {
      expect(curve).toHaveLength(3);
      for (const [cx, cy, cz] of curve) {
        expect(Math.abs(cx)).toBeLessThanOrEqual(ROOM_DIMENSIONS.width / 2);
        expect(Math.abs(cz)).toBeLessThanOrEqual(ROOM_DIMENSIONS.depth / 2);
        expect(cy).toBeGreaterThan(ROOM_WALK_BOUNDS.eyeHeight + 1.5);
        expect(cy).toBeLessThan(ROOM_DIMENSIONS.height);
      }
    }
  });

  it("maintains required aisle clearances and keeps floor coin spawn zones clear of obstacles", () => {
    const westSlot1 = CABINET_SLOTS[0];
    const eastSlot6 = CABINET_SLOTS[5];
    const aisleClearance =
      eastSlot6.x - eastSlot6.halfX - (westSlot1.x + westSlot1.halfX);
    expect(aisleClearance).toBeCloseTo(3.98, 2);

    const westSlot2 = CABINET_SLOTS[1];
    const interCabinetGap =
      westSlot1.z - westSlot1.halfZ - (westSlot2.z + westSlot2.halfZ);
    expect(interCabinetGap).toBeCloseTo(0.53, 2);

    const terminalToSlot6Gap =
      TERMINAL_OBSTACLE_BOX.minZ - (eastSlot6.z + eastSlot6.halfZ);
    expect(terminalToSlot6Gap).toBeCloseTo(0.69, 2);

    const allObstacles = getActiveObstacles(10);
    expect(allObstacles).toHaveLength(15);

    for (const zone of FLOOR_COIN_SPAWN_ZONES) {
      for (const box of allObstacles) {
        const overlapsX = zone.minX < box.maxX && zone.maxX > box.minX;
        const overlapsZ = zone.minZ < box.maxZ && zone.maxZ > box.minZ;
        expect(overlapsX && overlapsZ).toBe(false);
      }
    }
  });

  it("computes exact button world coordinates for west (Slot 1) and east (Slot 6) cabinets", () => {
    const slot1 = CABINET_SLOTS[0];
    expect(computeCabinetButtonWorldPosition(slot1, "rock")).toEqual({
      x: expect.closeTo(-2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.24, 6),
    });
    expect(computeCabinetButtonWorldPosition(slot1, "scissors")).toEqual({
      x: expect.closeTo(-2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.13, 6),
    });
    expect(computeCabinetButtonWorldPosition(slot1, "paper")).toEqual({
      x: expect.closeTo(-2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.02, 6),
    });

    const slot6 = CABINET_SLOTS[5];
    expect(computeCabinetButtonWorldPosition(slot6, "rock")).toEqual({
      x: expect.closeTo(2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.16, 6),
    });
    expect(computeCabinetButtonWorldPosition(slot6, "scissors")).toEqual({
      x: expect.closeTo(2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.27, 6),
    });
    expect(computeCabinetButtonWorldPosition(slot6, "paper")).toEqual({
      x: expect.closeTo(2.085, 6),
      y: 0.855,
      z: expect.closeTo(1.38, 6),
    });
  });

  it("clamps room boundaries and slides cleanly along obstacles without tunneling", () => {
    const wallNorth = resolvePlayerMovement(0, -5.3, 0, -1.5, 1);
    expect(wallNorth.z).toBe(ROOM_WALK_BOUNDS.minZ);
    expect(wallNorth.x).toBe(0);

    const wallEast = resolvePlayerMovement(7.3, 0, 2.0, 0.25, 1);
    expect(wallEast.x).toBe(ROOM_WALK_BOUNDS.maxX);
    expect(wallEast.z).toBeCloseTo(0.25, 5);

    // Diagonal motion into West Slot 1 cabinet slides smoothly along Z
    const slot1FrontX = CABINET_SLOTS[0].x + CABINET_SLOTS[0].halfX + ROOM_WALK_BOUNDS.playerRadius + 0.002;
    const slidSlot1 = resolvePlayerMovement(slot1FrontX, 1.2, -0.22, -0.35, 1);
    expect(slidSlot1.x).toBeGreaterThanOrEqual(
      CABINET_SLOTS[0].x + CABINET_SLOTS[0].halfX + ROOM_WALK_BOUNDS.playerRadius,
    );
    expect(slidSlot1.z).toBeLessThan(1.1);

    // Pillar collision push-out / slide
    const swPillar = PILLAR_OBSTACLE_BOXES[0];
    const nearPillar = resolvePlayerMovement(
      swPillar.maxX + ROOM_WALK_BOUNDS.playerRadius + 0.05,
      2.6,
      -0.4,
      0.2,
      1,
    );
    expect(nearPillar.x).toBeGreaterThanOrEqual(
      swPillar.maxX + ROOM_WALK_BOUNDS.playerRadius,
    );
    expect(nearPillar.z).toBeGreaterThan(2.6);

    // Terminal box collision keeps player outside padded terminal AABB
    const nearTerminal = resolvePlayerMovement(1.15, 2.75, 0.8, 0.1, 1);
    expect(nearTerminal.x).toBeLessThanOrEqual(
      TERMINAL_OBSTACLE_BOX.minX - ROOM_WALK_BOUNDS.playerRadius + 0.001,
    );

    // Large single-step sprint displacement cannot tunnel through Slot 1
    const noTunnel = resolvePlayerMovement(-1.3, 1.2, -2.5, 0, 1);
    expect(noTunnel.x).toBeGreaterThanOrEqual(
      CABINET_SLOTS[0].x + CABINET_SLOTS[0].halfX + ROOM_WALK_BOUNDS.playerRadius,
    );
  });

  it("prevents delta=10.0 (45m walk / 68m sprint) tunneling across pillars, all 10 cabinets, and terminal", () => {
    const r = ROOM_WALK_BOUNDS.playerRadius;

    // Pillars (45m walk & 68m sprint)
    for (const pillar of PILLAR_OBSTACLE_BOXES) {
      const centerZ = (pillar.minZ + pillar.maxZ) * 0.5;
      const startEastX = pillar.maxX + r + 0.01;
      const walkRes = resolvePlayerMovement(startEastX, centerZ, -45, 0, 1);
      expect(walkRes.x).toBeGreaterThanOrEqual(pillar.maxX + r - 1e-4);

      const sprintRes = resolvePlayerMovement(startEastX, centerZ, -68, 0, 1);
      expect(sprintRes.x).toBeGreaterThanOrEqual(pillar.maxX + r - 1e-4);
    }

    // All 10 cabinets (68m sprint from center-aisle side directly through cabinet)
    for (const slot of CABINET_SLOTS) {
      const dir = slot.x < 0 ? -1 : 1;
      const startX = slot.x - dir * (slot.halfX + r + 0.01);
      const sprintRes = resolvePlayerMovement(
        startX,
        slot.z,
        dir * 68,
        0,
        CABINET_SLOTS.length,
      );
      if (dir < 0) {
        expect(sprintRes.x).toBeGreaterThanOrEqual(slot.x + slot.halfX + r - 1e-4);
      } else {
        expect(sprintRes.x).toBeLessThanOrEqual(slot.x - slot.halfX - r + 1e-4);
      }
    }

    // Wall Terminal PC (68m sprint along +Z and +X)
    const termWalkZ = resolvePlayerMovement(
      2.1,
      TERMINAL_OBSTACLE_BOX.minZ - r - 0.01,
      0,
      45,
      1,
    );
    expect(termWalkZ.z).toBeLessThanOrEqual(TERMINAL_OBSTACLE_BOX.minZ - r + 1e-4);

    const termSprintZ = resolvePlayerMovement(
      2.1,
      TERMINAL_OBSTACLE_BOX.minZ - r - 0.01,
      0,
      68,
      1,
    );
    expect(termSprintZ.z).toBeLessThanOrEqual(TERMINAL_OBSTACLE_BOX.minZ - r + 1e-4);
  });

  it("bounds 1e9 and 1e308 extreme finite displacements without hanging or penetrating obstacles", () => {
    const r = ROOM_WALK_BOUNDS.playerRadius;
    const obstacles = getActiveObstacles(10);
    const extremeVectors: readonly [number, number, number, number][] = [
      [-1.629, 1.2, -1e9, 0],
      [-1.629, 1.2, -1e308, 0],
      [0, 0, 1e308, 1e308],
      [0, 0, -1e308, -1e308],
      [2.1, 1.889, 0, 1e308],
      [1e9, -1e9, 1e9, 1e9],
    ];

    const startedAt = performance.now();
    for (const [x, z, dx, dz] of extremeVectors) {
      const res = resolvePlayerMovement(x, z, dx, dz, 10);
      expect(Number.isFinite(res.x)).toBe(true);
      expect(Number.isFinite(res.z)).toBe(true);
      expect(res.x).toBeGreaterThanOrEqual(ROOM_WALK_BOUNDS.minX);
      expect(res.x).toBeLessThanOrEqual(ROOM_WALK_BOUNDS.maxX);
      expect(res.z).toBeGreaterThanOrEqual(ROOM_WALK_BOUNDS.minZ);
      expect(res.z).toBeLessThanOrEqual(ROOM_WALK_BOUNDS.maxZ);
      for (const box of obstacles) {
        const inside =
          res.x > box.minX - r &&
          res.x < box.maxX + r &&
          res.z > box.minZ - r &&
          res.z < box.maxZ + r;
        expect(inside).toBe(false);
      }
    }
    expect(performance.now() - startedAt).toBeLessThan(200);

    // Specifically verify -1e308 does not tunnel Slot 1
    const slot1Res = resolvePlayerMovement(-1.629, 1.2, -1e308, 0, 10);
    expect(slot1Res.x).toBeGreaterThanOrEqual(
      CABINET_SLOTS[0].x + CABINET_SLOTS[0].halfX + r - 1e-4,
    );
  });

  it("maintains exact activeMachineCount parity with clampPlayerPose on NaN, ±Infinity, and boundary counts", () => {
    const counts = [
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      -5,
      0,
      1,
      2.9,
      10,
      99,
    ];
    const probes: readonly [number, number][] = [
      [CABINET_SLOTS[0].x, CABINET_SLOTS[0].z],
      [CABINET_SLOTS[9].x, CABINET_SLOTS[9].z],
    ];

    for (const count of counts) {
      const obstacles = getActiveObstacles(count);
      const expectedObstacles =
        PILLAR_OBSTACLE_BOXES.length +
        1 +
        (Number.isNaN(count) || count === Number.NEGATIVE_INFINITY
          ? 0
          : count === Number.POSITIVE_INFINITY
            ? CABINET_SLOTS.length
            : Math.max(0, Math.min(CABINET_SLOTS.length, Math.floor(count))));
      expect(obstacles).toHaveLength(expectedObstacles);

      for (const [px, pz] of probes) {
        const moved = resolvePlayerMovement(px, pz, 0, 0, count);
        const clamped = clampPlayerPose({ x: px, z: pz }, count);
        expect(Math.abs(moved.x - clamped.x)).toBeLessThan(1e-6);
        expect(Math.abs(moved.z - clamped.z)).toBeLessThan(1e-6);
      }
    }
  });

  it("respects activeMachineCount and handles narrow gaps, -0, and non-finite inputs cleanly", () => {
    // Slot 2 is walkable when activeMachineCount = 1, blocked when activeMachineCount = 2
    const slot2 = CABINET_SLOTS[1];
    const passSlot2WhenOne = resolvePlayerMovement(
      slot2.x + 0.75,
      slot2.z,
      -0.75,
      0,
      1,
    );
    expect(passSlot2WhenOne.x).toBeCloseTo(slot2.x, 4);

    const stopSlot2WhenTwo = resolvePlayerMovement(
      slot2.x + 0.75,
      slot2.z,
      -0.75,
      0,
      2,
    );
    expect(stopSlot2WhenTwo.x).toBeGreaterThanOrEqual(
      slot2.x + slot2.halfX + ROOM_WALK_BOUNDS.playerRadius,
    );

    // Narrow gap between Terminal and Slot 6 when activeMachineCount = 10
    const slot6 = CABINET_SLOTS[5];
    const narrowCorner = resolvePlayerMovement(
      1.15,
      1.9,
      0.7,
      0.1,
      10,
    );
    const inTerminal =
      narrowCorner.x > TERMINAL_OBSTACLE_BOX.minX - ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.x < TERMINAL_OBSTACLE_BOX.maxX + ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.z > TERMINAL_OBSTACLE_BOX.minZ - ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.z < TERMINAL_OBSTACLE_BOX.maxZ + ROOM_WALK_BOUNDS.playerRadius;
    const inSlot6 =
      narrowCorner.x > slot6.x - slot6.halfX - ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.x < slot6.x + slot6.halfX + ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.z > slot6.z - slot6.halfZ - ROOM_WALK_BOUNDS.playerRadius &&
      narrowCorner.z < slot6.z + slot6.halfZ + ROOM_WALK_BOUNDS.playerRadius;
    expect(inTerminal || inSlot6).toBe(false);

    // -0 normalization and NaN/Infinity sanitization
    const negZero = resolvePlayerMovement(-0, -0, -0, -0, 1);
    expect(Object.is(negZero.x, -0)).toBe(false);
    expect(Object.is(negZero.z, -0)).toBe(false);

    const sanitized = resolvePlayerMovement(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
    );
    expect(Number.isFinite(sanitized.x)).toBe(true);
    expect(Number.isFinite(sanitized.z)).toBe(true);
  });
});

