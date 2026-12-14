"""Tier 4 realistic end-to-end FPS scenarios and Tier 5 adversarial stress tests."""

from __future__ import annotations

import math
import re

from tests.e2e.fixtures import (
    INITIAL_CASH,
    INITIAL_DEBT,
    ROOM_WALK_BOUNDS,
    TERMINAL_POS,
    fx_all_10_maxed,
    fx_clean,
    fx_debt_final,
    fx_near_victory,
    make_floor_coin,
    make_save,
)
from tests.e2e.harness import assert_3d_canvas_rendered
from tests.e2e.registry import register_test
from tests.e2e.run_e2e import ManagedE2EContext


def _edge_floor_coins() -> list[dict[str, object]]:
    return [make_floor_coin(coin_id=1, kind="yen_1", value=1, x=-5.8, z=-4.8)] + [
        make_floor_coin(coin_id=101 + i, kind="yen_1", value=1, x=6.5, z=-4.5 + i * 0.72)
        for i in range(11)
    ]


@register_test(
    test_id="T4-01",
    tier=4,
    covered_features=("F01", "F02", "F08", "F12", "F19", "F20", "F24"),
    title="End-to-end early loop: Story -> coins -> Terminal upgrade -> reload -> clean reset",
)
def test_t4_01(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_clean()) as app:
        app.dismiss_story_modal()

        # Pick up enough floor coins to reach 25 yen (Lv1 roulette upgrade)
        for _ in range(15):
            st = app.get_state()["game"]
            if st["cash"] >= 25:
                break
            coins = st["floorCoins"]
            if coins:
                app.collect_floor_coin(coins[0]["id"])
        assert app.get_state()["game"]["cash"] >= 25

        # Walk near Wall Terminal PC & open via real E key
        app.aim_at(
            TERMINAL_POS["x"],
            TERMINAL_POS["interactY"],
            TERMINAL_POS["z"],
            px=1.0,
            py=1.52,
            pz=3.4,
        )
        app.wait_until(lambda: app.get_state()["targetedEntity"] == {"kind": "terminal"}, timeout_ms=2_000)
        app.press_key("KeyE")
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)

        # Upgrade roulette Lv0 -> Lv1
        dialog.get_by_role("button", name=re.compile(r"確率チューン")).click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["rouletteLevel"] == 1,
            timeout_ms=2_500,
        )
        app.press_key("Escape")
        app.wait_until(lambda: app.get_state()["uiMode"] == "playing", timeout_ms=2_500)

        # Play facing Cabinet 1 and reload to verify persistence
        app.set_player_pose(x=-1.35, y=1.52, z=1.20, yaw=math.pi / 2.0, pitch=-0.2)
        app.press_key("Digit1")
        app.wait_until(lambda: app.get_state()["game"]["machines"][0]["totalPlays"] >= 1, timeout_ms=2_000)

        app.reload()
        reloaded = app.get_state()["game"]
        assert reloaded["machines"][0]["rouletteLevel"] == 1
        assert reloaded["machines"][0]["totalPlays"] >= 1


@register_test(
    test_id="T4-02",
    tier=4,
    covered_features=("F03", "F05", "F06", "F17", "F23"),
    title="Endgame flow: clear debt -> victory -> explore room -> restart cleanly",
)
def test_t4_02(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_debt_final(floorCoins=_edge_floor_coins())) as app:
        app.collect_floor_coin(1)
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        assert "借金 1,000万円 完済！！" in dialog.inner_text()
        dialog.get_by_role("button", name="反撃続行").click()
        app.wait_until(lambda: app.get_state()["uiMode"] == "playing", timeout_ms=2_500)

    with ctx.open_app(save_data=fx_near_victory(elapsedMs=95_000), audio_spy=True) as app2:
        app2.click_canvas_center()
        app2.clear_audio_events()
        res = app2.play_cabinet(1, "paper")
        assert res.get("ok") is True

        dialog2 = app2.page.get_by_role("dialog")
        dialog2.wait_for(state="visible", timeout=2_500)
        assert "完全勝利！闇金会社 廃業！！" in dialog2.inner_text()
        app2.wait_until(
            lambda: any("sounds/fanfare.mp3" in ev.get("src", "") for ev in app2.get_audio_events()),
            timeout_ms=2_000,
        )

        dialog2.get_by_role("button", name="このまま眺める").click()
        app2.wait_until(lambda: app2.get_state()["uiMode"] == "playing", timeout_ms=2_500)
        z0 = app2.get_state()["game"]["playerPose"]["z"]
        app2.hold_key("KeyW", duration_ms=300, min_frames=4)
        assert app2.get_state()["game"]["playerPose"]["z"] < z0 - 0.3

        app2.page.get_by_role("button", name="ゲーム初期化").click()
        app2.page.get_by_role("button", name="初期化する").click()
        app2.wait_until(lambda: app2.get_state()["activeModal"] == "story", timeout_ms=2_500)
        assert app2.get_state()["game"]["cash"] == INITIAL_CASH
        assert app2.get_state()["game"]["debt"] == INITIAL_DEBT


@register_test(
    test_id="T4-03",
    tier=4,
    covered_features=("F15", "F16", "F17", "F25"),
    title="6-pose full-casino 10-maxed-cabinet visual and GPU budget sweep",
)
def test_t4_03(ctx: ManagedE2EContext) -> None:
    save = fx_all_10_maxed(cash=500_000_000, peakCash=500_000_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        poses = [
            (0.0, 1.52, 5.20, 0.0, -0.06),
            (-1.45, 1.52, 1.20, math.pi / 2.0, -0.25),
            (1.45, 1.52, 1.20, -math.pi / 2.0, -0.25),
            (1.20, 1.52, 3.40, -0.945, -0.15),
            (0.0, 1.52, 1.80, 0.0, -0.06),
            (0.0, 1.52, -2.0, math.pi, -0.06),
        ]
        for x, y, z, yaw, pitch in poses:
            app.set_player_pose(x=x, y=y, z=z, yaw=yaw, pitch=pitch)
            app.wait_frames(3)
            m = app.get_render_metrics()
            assert m["contextLost"] is False
            assert m["calls"] <= 120
            assert m["triangles"] <= 200_000
            assert m["textures"] <= 32
            assert_3d_canvas_rendered(app.screenshot_png(canvas_only=True))


@register_test(
    test_id="T4-04",
    tier=4,
    covered_features=("F17", "F18", "F19", "F23", "F25"),
    title="Adversarial rapid-input burst stress across Terminal, hotkeys, movement, and mute",
)
def test_t4_04(ctx: ManagedE2EContext) -> None:
    coins = [
        make_floor_coin(coin_id=101 + i, kind="yen_1", value=1, x=6.5, z=-4.5 + i * 0.72)
        for i in range(12)
    ]
    save = make_save(
        cash=50_000,
        playerPose={"x": -1.35, "y": 1.52, "z": 1.20, "yaw": math.pi / 2.0, "pitch": -0.2},
        floorCoins=coins,
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for _ in range(3):
            app.press_key("Digit1", settle_ms=30)
            app.press_key("Digit2", settle_ms=30)
            app.press_key("Digit3", settle_ms=30)
            app.open_terminal()
            app.press_key("Escape", settle_ms=30)
            app.page.get_by_role("button", name=re.compile(r"ミュート|ミュート解除")).click()

        app.hold_keys(["ShiftLeft", "KeyW"], duration_ms=250, min_frames=3)
        st = app.get_state()
        assert st["uiMode"] == "playing"
        p = st["game"]["playerPose"]
        assert ROOM_WALK_BOUNDS["minX"] <= p["x"] <= ROOM_WALK_BOUNDS["maxX"]
        assert ROOM_WALK_BOUNDS["minZ"] <= p["z"] <= ROOM_WALK_BOUNDS["maxZ"]
        assert app.get_render_metrics()["contextLost"] is False
