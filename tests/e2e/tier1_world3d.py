"""Tier 1 opaque-box E2E tests for 3D Cabinet, Mods, FPS Controls, Floor Coins & Golden Medal (F15..F18, F20..F21)."""

from __future__ import annotations

import math

from tests.e2e.fixtures import (
    COUNTER_HAND,
    HAND_HOTKEY,
    INITIAL_CASH,
    ROOM_WALK_BOUNDS,
    TERMINAL_POS,
    cabinet_button_world_pos,
    fx_lucky_autocatch,
    fx_lucky_manual,
    fx_playing,
    make_floor_coin,
    make_machine,
    make_save,
)
from tests.e2e.harness import (
    assert_3d_canvas_rendered,
    assert_frames_differ,
)
from tests.e2e.registry import register_test
from tests.e2e.run_e2e import ManagedE2EContext


def _parked_floor_coins() -> list[dict[str, object]]:
    return [
        make_floor_coin(
            coin_id=101 + i,
            kind="yen_1",
            value=1,
            x=6.5,
            z=-4.5 + i * 0.72,
        )
        for i in range(12)
    ]


# ---------------------------------------------------------------------------
# F15 — Authentic Jankenman 3D Cabinet (T1-F15-1 .. T1-F15-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F15-1",
    tier=1,
    feature="F15",
    title="Authentic Jankenman 3D cabinet renders cleanly in aisle close-up",
)
def test_t1_f15_1(ctx: ManagedE2EContext) -> None:
    save = fx_playing(
        playerPose={"x": -1.35, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.18},
        floorCoins=_parked_floor_coins(),
    )
    with ctx.open_app(save_data=save) as app:
        with app.hide_dom_overlays():
            png = app.screenshot_png(canvas_only=True)
            stats = assert_3d_canvas_rendered(png)
            assert stats["luma_std"] > 8.0


@register_test(
    test_id="T1-F15-2",
    tier=1,
    feature="F15",
    title="Clicking aimed 3D yellow convex buttons plays rock, scissors, and paper",
)
def test_t1_f15_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.click_canvas_center()
        app.wait_until(
            app.is_pointer_locked,
            timeout_ms=2_500,
            description="engage pointer lock before aiming at 3D buttons",
        )
        for idx, hand in enumerate(("rock", "scissors", "paper"), start=1):
            bx, by, bz = cabinet_button_world_pos(1, hand)
            app.aim_at(bx, by, bz, px=-1.55, py=1.52, pz=1.20)
            app.wait_until(
                lambda h=hand: app.get_state()["targetedEntity"]
                == {"kind": "button", "machineId": 1, "hand": h},
                timeout_ms=2_000,
                description=f"aim at {hand} convex button",
            )
            app.click_canvas_center()
            app.wait_until(
                lambda expected=idx: app.get_state()["game"]["machines"][0]["totalPlays"]
                == expected,
                timeout_ms=2_500,
                description=f"play triggered by clicking 3D {hand} button",
            )


@register_test(
    test_id="T1-F15-3",
    tier=1,
    feature="F15",
    title="Cabinet win with payout spawns chute coin shower cleanly within GPU limits",
)
def test_t1_f15_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=1_000,
        floorCoins=_parked_floor_coins(),
        playerPose={"x": -1.35, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.25},
        machines=[make_machine(1, coinTier=4, rouletteSkip=True, nextCpuHand="scissors")],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        res = app.play_cabinet(1, "rock")
        assert res.get("ok") is True
        assert res["result"]["outcome"] == "win"
        app.wait_frames(5)
        m = app.get_render_metrics()
        assert m["contextLost"] is False
        assert m["calls"] <= 120
        assert_3d_canvas_rendered(app.screenshot_png(canvas_only=True))


# ---------------------------------------------------------------------------
# F16 — Physical 3D "魔改造" Attachments (T1-F16-1 .. T1-F16-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F16-1",
    tier=1,
    feature="F16",
    title="Physical 魔改造 attachments visibly alter 3D cabinet geometry vs Lv0",
)
def test_t1_f16_1(ctx: ManagedE2EContext) -> None:
    pose = {"x": -1.35, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.15}
    base_save = make_save(
        cash=1_000,
        playerPose=pose,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1)],
        storySeen=True,
    )
    mod_save = make_save(
        cash=500_000,
        peakCash=500_000,
        playerPose=pose,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                coinTier=5,
                betCountLevel=8,
                rouletteLevel=10,
                autoLevel=8,
                autoCooldownMs=60_000,
                comboLevel=6,
                sensorLevel=4,
                autoSensorSync=True,
                rouletteSkip=True,
                feverRemainingMs=10_000,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=base_save) as app_base:
        with app_base.hide_dom_overlays():
            png_base = app_base.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(png_base)

    with ctx.open_app(save_data=mod_save) as app_mod:
        with app_mod.hide_dom_overlays():
            png_mod = app_mod.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(png_mod)

    diff = assert_frames_differ(
        png_base,
        png_mod,
        region=(0.25, 0.10, 0.75, 0.85),
        min_changed_ratio=0.04,
    )
    assert diff["changed_ratio"] >= 0.04


@register_test(
    test_id="T1-F16-2",
    tier=1,
    feature="F16",
    title="Upgrading autoLevel attaches robotic arm and drives autonomous plays",
)
def test_t1_f16_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, autoLevel=8, autoCooldownMs=150, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"] >= 4,
            timeout_ms=4_000,
            poll_ms=80,
            description="autonomous solenoid plays on Cabinet 1",
        )
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["lastResult"] is not None
        assert m0["lastResult"]["isAuto"] is True


@register_test(
    test_id="T1-F16-3",
    tier=1,
    feature="F16",
    title="Upgrading sensorLevel mounts hint LCD & syncs HUD readout",
)
def test_t1_f16_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        playerPose={"x": -1.25, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.18},
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, sensorLevel=4, nextCpuHand="paper")],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        body = app.page.locator("body").inner_text()
        assert "完全先読み (100%): パー" in body


# ---------------------------------------------------------------------------
# F17 — Pointer Lock FPS Movement & Collisions (T1-F17-1 .. T1-F17-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F17-1",
    tier=1,
    feature="F17",
    title="WASD movement translates playerPose along camera heading",
)
def test_t1_f17_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        playerPose={"x": 0.0, "y": 1.52, "z": 4.8, "yaw": 0.0, "pitch": 0.0},
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        z0 = app.get_state()["game"]["playerPose"]["z"]
        app.hold_key("KeyW", duration_ms=350, min_frames=4)
        z1 = app.get_state()["game"]["playerPose"]["z"]
        assert z1 < z0 - 0.5, f"Expected forward KeyW move (-Z), got {z0} -> {z1}"

        x1 = app.get_state()["game"]["playerPose"]["x"]
        app.hold_key("KeyD", duration_ms=350, min_frames=4)
        x2 = app.get_state()["game"]["playerPose"]["x"]
        assert x2 > x1 + 0.5, f"Expected strafe KeyD move (+X), got {x1} -> {x2}"


@register_test(
    test_id="T1-F17-2",
    tier=1,
    feature="F17",
    title="ShiftLeft sprint covers noticeably greater distance than normal walk",
)
def test_t1_f17_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        playerPose={"x": 0.0, "y": 1.52, "z": 5.0, "yaw": 0.0, "pitch": 0.0},
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        z_start = app.get_state()["game"]["playerPose"]["z"]
        app.hold_key("KeyW", duration_ms=400, min_frames=4)
        walk_dist = z_start - app.get_state()["game"]["playerPose"]["z"]

        app.set_player_pose(x=0.0, y=1.52, z=5.0, yaw=0.0, pitch=0.0)
        app.hold_keys(["ShiftLeft", "KeyW"], duration_ms=400, min_frames=4)
        sprint_dist = 5.0 - app.get_state()["game"]["playerPose"]["z"]

        assert walk_dist > 0.5
        assert sprint_dist > walk_dist * 1.2, (
            f"Expected sprint ({sprint_dist:.2f}m) > walk ({walk_dist:.2f}m) * 1.2"
        )


@register_test(
    test_id="T1-F17-3",
    tier=1,
    feature="F17",
    title="Room walls, cabinets, and terminal enforce AABB sliding collision bounds",
)
def test_t1_f17_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        playerPose={"x": 0.0, "y": 1.52, "z": -4.8, "yaw": 0.0, "pitch": 0.0},
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        # Walk into North wall
        app.hold_keys(["ShiftLeft", "KeyW"], duration_ms=500, min_frames=5)
        pose_wall = app.get_state()["game"]["playerPose"]
        assert ROOM_WALK_BOUNDS["minZ"] - 0.01 <= pose_wall["z"] <= ROOM_WALK_BOUNDS["maxZ"] + 0.01

        # Walk toward Cabinet 1 chassis from right side (-X): cannot enter cabinet X/Z footprint
        app.set_player_pose(x=-1.40, y=1.52, z=1.20, yaw=math.pi / 2.0, pitch=0.0)
        app.hold_key("KeyW", duration_ms=600, min_frames=6)
        pose_cab = app.get_state()["game"]["playerPose"]
        assert pose_cab["x"] >= -2.35 + 0.35, (
            f"Player penetrated Cabinet 1 AABB: x={pose_cab['x']}"
        )


# ---------------------------------------------------------------------------
# F18 — Crosshair Raycast & Direct Hotkeys (T1-F18-1 .. T1-F18-4)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F18-1",
    tier=1,
    feature="F18",
    title="Center crosshair raycast highlights exact button target within 3.2m reach",
)
def test_t1_f18_1(ctx: ManagedE2EContext) -> None:
    save = make_save(cash=500, floorCoins=_parked_floor_coins(), storySeen=True)
    with ctx.open_app(save_data=save) as app:
        bx, by, bz = cabinet_button_world_pos(1, "scissors")
        app.aim_at(bx, by, bz, px=-1.55, py=1.52, pz=1.20)
        app.wait_until(
            lambda: app.get_state()["targetedEntity"]
            == {"kind": "button", "machineId": 1, "hand": "scissors"},
            timeout_ms=2_000,
            description="crosshair targets Cabinet 1 scissors button",
        )
        assert "1号機 チョキ" in app.page.locator("body").inner_text()


@register_test(
    test_id="T1-F18-2",
    tier=1,
    feature="F18",
    title="Digit1/2/3 hotkeys directly trigger rock/scissors/paper on facing cabinet",
)
def test_t1_f18_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        playerPose={"x": -1.35, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.20},
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for idx, (hand, key) in enumerate(HAND_HOTKEY.items(), start=1):
            app.press_key(key)
            app.wait_until(
                lambda expected=idx: app.get_state()["game"]["machines"][0]["totalPlays"]
                == expected,
                timeout_ms=2_000,
                description=f"hotkey {key} plays {hand}",
            )
            assert app.get_state()["game"]["machines"][0]["lastResult"]["playerHand"] == hand


@register_test(
    test_id="T1-F18-3",
    tier=1,
    feature="F18",
    title="Arrow keys and unlocked canvas drag rotate FPS camera smoothly",
)
def test_t1_f18_3(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        yaw0 = app.get_state()["game"]["playerPose"]["yaw"]
        app.hold_key("ArrowLeft", duration_ms=300, min_frames=4)
        yaw1 = app.get_state()["game"]["playerPose"]["yaw"]
        assert yaw1 > yaw0 + 0.15, f"Expected ArrowLeft yaw increase: {yaw0} -> {yaw1}"

        app.drag_canvas(-120, 40, steps=10)
        pose2 = app.get_state()["game"]["playerPose"]
        assert abs(pose2["yaw"] - yaw1) > 0.05


@register_test(
    test_id="T1-F18-4",
    tier=1,
    feature="F18",
    title="KeyE activates currently aimed interactable entity",
)
def test_t1_f18_4(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        app.aim_at(
            TERMINAL_POS["x"],
            TERMINAL_POS["interactY"],
            TERMINAL_POS["z"],
            px=1.0,
            py=1.52,
            pz=3.4,
        )
        app.wait_until(
            lambda: app.get_state()["targetedEntity"] == {"kind": "terminal"},
            timeout_ms=2_000,
            description="aim at terminal",
        )
        app.press_key("KeyE")
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "terminal",
            timeout_ms=2_000,
            description="KeyE opens terminal",
        )


# ---------------------------------------------------------------------------
# F20 — Glowing Floor Coins & Zero-Softlock Spawner (T1-F20-1 .. T1-F20-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F20-1",
    tier=1,
    feature="F20",
    title="Walking within 1.05m magnet radius auto-collects floor coin",
)
def test_t1_f20_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10,
        playerPose={"x": 0.0, "y": 1.52, "z": 5.2, "yaw": 0.0, "pitch": -0.25},
        floorCoins=[make_floor_coin(coin_id=1, kind="pile_10", value=10, x=0.0, z=4.0)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.hold_keys(["ShiftLeft", "KeyW"], duration_ms=450, min_frames=6)
        app.wait_until(
            lambda: app.get_state()["game"]["cash"] >= 20,
            timeout_ms=3_000,
            description="walk-over magnet collects pile_10 floor coin",
        )
        assert app.get_state()["game"]["totalPickedUpYen"] >= 10


@register_test(
    test_id="T1-F20-2",
    tier=1,
    feature="F20",
    title="Aiming at floor coin within 3.2m and pressing KeyE collects it",
)
def test_t1_f20_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10,
        floorCoins=[make_floor_coin(coin_id=1, kind="pile_5", value=5, x=0.0, z=2.9)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.aim_at(0.0, 0.04, 2.9, px=0.0, py=1.52, pz=4.8)
        app.wait_until(
            lambda: (app.get_state()["targetedEntity"] or {}).get("kind") == "floor_coin",
            timeout_ms=2_500,
            description="floor_coin targeted by raycast",
        )
        app.press_key("KeyE")
        app.wait_until(
            lambda: app.get_state()["game"]["cash"] == 15,
            timeout_ms=2_500,
            description="KeyE collects targeted floor coin",
        )


@register_test(
    test_id="T1-F20-3",
    tier=1,
    feature="F20",
    title="Zero cash with empty floor spawns emergency_drop coins and restores playability",
)
def test_t1_f20_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=0,
        floorCoins=[],
        floorCoinSpawnCooldownMs=100,
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: any(
                c["kind"] == "emergency_drop"
                for c in app.get_state()["game"]["floorCoins"]
            ),
            timeout_ms=3_000,
            poll_ms=80,
            description="emergency_drop coin spawned when cash < minPlayableBet",
        )
        emerg = next(
            c
            for c in app.get_state()["game"]["floorCoins"]
            if c["kind"] == "emergency_drop"
        )
        res_coin = app.collect_floor_coin(emerg["id"])
        assert res_coin.get("ok") is True
        assert app.get_state()["game"]["cash"] >= 1
        res_play = app.play_cabinet(1, "rock")
        assert res_play.get("ok") is True


# ---------------------------------------------------------------------------
# F21 — Floating 3D Golden Medal & Ceiling Laser (T1-F21-1 .. T1-F21-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F21-1",
    tier=1,
    feature="F21",
    title="Active Golden Medal appears in getInteractables() and orbits room",
)
def test_t1_f21_1(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_lucky_manual()) as app:
        inter1 = app.get_interactables()
        medal1 = inter1["goldenMedal"]
        assert medal1 is not None
        assert "黄金の闇金メダル出現中" in app.page.locator("body").inner_text()
        app.page.wait_for_timeout(400)
        inter2 = app.get_interactables()
        medal2 = inter2["goldenMedal"]
        assert medal2 is not None
        dist_moved = math.hypot(medal2["x"] - medal1["x"], medal2["z"] - medal1["z"])
        assert dist_moved > 0.05


@register_test(
    test_id="T1-F21-2",
    tier=1,
    feature="F21",
    title="Aiming click/claim on Golden Medal awards jackpot or all_fever reward",
)
def test_t1_f21_2(ctx: ManagedE2EContext) -> None:
    save = fx_lucky_manual(cash=1_000, floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.claim_lucky()
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["luckyEventsClaimed"] == 1
        assert game["luckyEvent"] is None
        assert "黄金の闇金メダル獲得！" in app.page.locator("body").inner_text()


@register_test(
    test_id="T1-F21-3",
    tier=1,
    feature="F21",
    title="luckyAutoCatch=1 locks onto Golden Medal via ceiling laser and auto-claims",
)
def test_t1_f21_3(ctx: ManagedE2EContext) -> None:
    save = fx_lucky_autocatch(
        cash=1_000,
        floorCoins=_parked_floor_coins(),
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: app.get_state()["game"]["luckyEventsClaimed"] >= 1,
            timeout_ms=5_000,
            poll_ms=80,
            description="ceiling laser auto-claims Golden Medal after ~900ms lock-on",
        )
        assert app.get_state()["game"]["luckyEvent"] is None
