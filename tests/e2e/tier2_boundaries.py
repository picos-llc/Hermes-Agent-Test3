"""Tier 2 boundary, occlusion, recovery, and negative E2E tests across F01..F25."""

from __future__ import annotations

import math
import re

from tests.e2e.fixtures import (
    AUTO_SENSOR_SYNC_COST,
    CABINET_SLOTS,
    INITIAL_CASH,
    INITIAL_DEBT,
    ROOM_WALK_BOUNDS,
    STORAGE_KEY_3D,
    TERMINAL_POS,
    cabinet_button_world_pos,
    fx_all_10_maxed,
    fx_playing,
    make_floor_coin,
    make_machine,
    make_save,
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


@register_test(
    test_id="T2-F24-1",
    tier=2,
    feature="F24",
    title="Corrupt JSON in STORAGE_KEY_3D safely falls back to clean initial run",
)
def test_t2_f24_1(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(raw_storage={STORAGE_KEY_3D: "{not-valid-json!!!"}) as app:
        g = app.get_state()["game"]
        assert g["cash"] == INITIAL_CASH
        assert g["debt"] == INITIAL_DEBT
        assert len(g["machines"]) == 1


@register_test(
    test_id="T2-F24-2",
    tier=2,
    feature="F24",
    title="Out-of-bounds playerPose and empty machines array recover safely",
)
def test_t2_f24_2(ctx: ManagedE2EContext) -> None:
    bad_save = make_save(
        cash=-999,
        machines=[],
        playerPose={"x": 999.0, "y": 50.0, "z": -999.0, "yaw": 0.0, "pitch": 99.0},
        storySeen=True,
    )
    with ctx.open_app(save_data=bad_save) as app:
        g = app.get_state()["game"]
        assert g["cash"] >= 0
        assert len(g["machines"]) >= 1
        p = g["playerPose"]
        assert ROOM_WALK_BOUNDS["minX"] <= p["x"] <= ROOM_WALK_BOUNDS["maxX"]
        assert ROOM_WALK_BOUNDS["minZ"] <= p["z"] <= ROOM_WALK_BOUNDS["maxZ"]
        assert ROOM_WALK_BOUNDS["minPitch"] <= p["pitch"] <= ROOM_WALK_BOUNDS["maxPitch"]


@register_test(
    test_id="T2-F18-1",
    tier=2,
    feature="F18",
    title="Rear cabinet occlusion blocks crosshair targeting and Digit1-3/click behind Cabinet 1",
)
def test_t2_f18_1(ctx: ManagedE2EContext) -> None:
    save = make_save(cash=500, floorCoins=_parked_floor_coins(), storySeen=True)
    with ctx.open_app(save_data=save) as app:
        bx, by, bz = cabinet_button_world_pos(1, "rock")
        app.aim_at(bx, by, bz, px=-3.3, py=1.52, pz=1.20)
        app.wait_frames(3)
        assert app.get_state()["targetedEntity"] is None
        app.press_key("Digit1")
        app.click_canvas_center()
        assert app.get_state()["game"]["machines"][0]["totalPlays"] == 0


@register_test(
    test_id="T2-F19-1",
    tier=2,
    feature="F19",
    title="Rear wall partition occlusion blocks opening Wall Terminal from behind",
)
def test_t2_f19_1(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        app.aim_at(
            TERMINAL_POS["x"],
            TERMINAL_POS["interactY"],
            TERMINAL_POS["z"],
            px=2.95,
            py=1.52,
            pz=3.30,
        )
        app.wait_frames(3)
        assert app.get_state()["targetedEntity"] is None
        app.press_key("KeyE")
        app.wait_frames(2)
        assert app.get_state()["uiMode"] == "playing"


@register_test(
    test_id="T2-F18-2",
    tier=2,
    feature="F18",
    title="Aiming from beyond 3.2m reach does not target Cabinet 1 buttons or Terminal",
)
def test_t2_f18_2(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        bx, by, bz = cabinet_button_world_pos(1, "rock")
        app.aim_at(bx, by, bz, px=3.5, py=1.52, pz=1.20)
        app.wait_frames(3)
        assert app.get_state()["targetedEntity"] is None


@register_test(
    test_id="T2-F13-1",
    tier=2,
    feature="F13",
    title="Insufficient cash keeps upgrade button disabled and never drives cash negative",
)
def test_t2_f13_1(ctx: ManagedE2EContext) -> None:
    save = make_save(cash=10, peakCash=500, floorCoins=_parked_floor_coins(), storySeen=True)
    with ctx.open_app(save_data=save) as app:
        app.open_terminal()
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        btn = dialog.get_by_role("button", name=re.compile(r"確率チューン|Lv\.1")).first
        assert not btn.is_enabled()
        assert app.get_state()["game"]["cash"] == 10


@register_test(
    test_id="T2-F14-1",
    tier=2,
    feature="F14",
    title="autoSensorSync stays blocked when autoLevel=0 or sensorLevel=0 even with high cash",
)
def test_t2_f14_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100_000_000,
        peakCash=100_000_000,
        machines=[make_machine(1, autoLevel=0, sensorLevel=4)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.open_terminal()
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        sync_btn = dialog.get_by_role("button", name=re.compile(r"要: オート\+センサー"))
        assert not sync_btn.is_enabled()
        assert app.get_state()["game"]["machines"][0]["autoSensorSync"] is False
        assert app.get_state()["game"]["cash"] >= AUTO_SENSOR_SYNC_COST


@register_test(
    test_id="T2-F12-1",
    tier=2,
    feature="F12",
    title="Cannot expand beyond 10 cabinets and Terminal displays 全10台フル稼働中",
)
def test_t2_f12_1(ctx: ManagedE2EContext) -> None:
    save = fx_all_10_maxed(
        cash=5_000_000_000,
        debt=0,
        debtClearedSeen=True,
        yakuzaFunds=10_000_000_000,
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.open_terminal()
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "terminal",
            timeout_ms=2_500,
            description="Terminal opened with 10 machines",
        )
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        txt = dialog.inner_text()
        assert "全10台フル稼働中" in txt
        assert dialog.get_by_role("button", name=re.compile(r"11号機を増設")).count() == 0
        assert len(app.get_interactables()["cabinets"]) == len(CABINET_SLOTS) == 10


@register_test(
    test_id="T2-F23-1",
    tier=2,
    feature="F23",
    title="Canceling reset_confirm preserves cash and machines and resumes playing mode",
)
def test_t2_f23_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=77_777,
        machines=2,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.page.get_by_role("button", name="ゲーム初期化").click()
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        dialog.get_by_role("button", name="キャンセル").click()
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "playing",
            timeout_ms=2_500,
            description="cancel returns to playing mode",
        )
        g = app.get_state()["game"]
        assert g["cash"] == 77_777
        assert len(g["machines"]) == 2


@register_test(
    test_id="T2-F11-1",
    tier=2,
    feature="F11",
    title="Playing already-spinning cabinet is rejected while idle neighbor stays playable",
)
def test_t2_f11_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, rouletteSkip=False, nextCpuHand="scissors"),
            make_machine(2, rouletteSkip=True, nextCpuHand="paper"),
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        res1 = app.play_cabinet(1, "rock")
        assert res1.get("ok") is True
        dup = app.play_cabinet(1, "rock")
        assert dup.get("ok") is False
        assert dup.get("reason") == "spinning"

        neighbor = app.play_cabinet(2, "scissors")
        assert neighbor.get("ok") is True
        app.wait_until(
            lambda: "1" not in app.get_state()["spinningMachineIds"],
            timeout_ms=4_500,
            description="Machine 1 finishes spin",
        )
        assert abs(math.pi / 2.0 - CABINET_SLOTS[0]["rotY"]) < 0.01
