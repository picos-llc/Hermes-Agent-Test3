"""Tier 3 cross-feature pairwise E2E tests."""

from __future__ import annotations

from tests.e2e.fixtures import (
    fx_all_10_maxed,
    fx_debt_final,
    fx_playing,
    make_floor_coin,
    make_lucky_event,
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
    test_id="T3-01",
    tier=3,
    covered_features=("F07", "F10", "F14"),
    title="autoLevel=8 + sensorLevel=4 + autoSensorSync + comboLevel=6 triggers FEVER autonomously",
)
def test_t3_01(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                autoLevel=8,
                sensorLevel=4,
                autoSensorSync=True,
                comboLevel=6,
                rouletteSkip=True,
                autoCooldownMs=150,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["feverRemainingMs"] > 0,
            timeout_ms=5_000,
            poll_ms=80,
            description="autonomous 5-win FEVER activation",
        )
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["winStreak"] >= 5


@register_test(
    test_id="T3-02",
    tier=3,
    covered_features=("F03", "F04", "F11"),
    title="rouletteSkip win crossing Stage 1 threshold triggers burst collection & alert.mp3",
)
def test_t3_02(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=99_990,
        peakCash=99_990,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, coinTier=4, rouletteLevel=5, rouletteSkip=True, nextCpuHand="rock")
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True
        g = app.get_state()["game"]
        assert g["collectionCount"] >= 1
        assert g["debt"] < 10_000_000
        app.wait_until(
            lambda: any("sounds/alert.mp3" in ev.get("src", "") for ev in app.get_audio_events()),
            timeout_ms=2_000,
            description="alert.mp3 fired on win-triggered collection",
        )


@register_test(
    test_id="T3-03",
    tier=3,
    covered_features=("F03", "F05", "F21"),
    title="luckyAutoCatch finishing debt collection triggers debt_cleared modal cleanly",
)
def test_t3_03(ctx: ManagedE2EContext) -> None:
    save = fx_debt_final(
        cash=1_999_999,
        floorCoins=_parked_floor_coins(),
        luckyAutoCatchLevel=1,
        luckyEvent=make_lucky_event(
            id=9,
            kind="jackpot_cash",
            remainingMs=9_000,
            autoCatchRemainingMs=350,
        ),
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: app.get_state()["game"]["debt"] == 0
            and app.get_state()["activeModal"] == "debt_cleared",
            timeout_ms=4_000,
            poll_ms=80,
            description="auto-catch claim crosses final debt -> debt_cleared modal",
        )
        dialog = app.page.get_by_role("dialog")
        assert "借金 1,000万円 完済！！" in dialog.inner_text()


@register_test(
    test_id="T3-04",
    tier=3,
    covered_features=("F17", "F19", "F22"),
    title="Opening and closing Terminal preserves mute setting and restores WASD movement",
)
def test_t3_04(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing(muted=True, floorCoins=_parked_floor_coins())) as app:
        app.open_terminal()
        app.wait_until(lambda: app.get_state()["uiMode"] == "terminal", timeout_ms=2_000)
        app.press_key("Escape")
        app.wait_until(lambda: app.get_state()["uiMode"] == "playing", timeout_ms=2_000)
        assert app.get_state()["game"]["muted"] is True
        z0 = app.get_state()["game"]["playerPose"]["z"]
        app.hold_key("KeyW", duration_ms=300, min_frames=4)
        assert app.get_state()["game"]["playerPose"]["z"] < z0 - 0.3


@register_test(
    test_id="T3-05",
    tier=3,
    covered_features=("F15", "F16", "F20", "F21", "F25"),
    title="10 maxed FEVER cabinets + Golden Medal + Floor Coins + Bursts obey GPU budgets",
)
def test_t3_05(ctx: ManagedE2EContext) -> None:
    save = fx_all_10_maxed(
        cash=500_000_000,
        peakCash=500_000_000,
        luckyEvent=make_lucky_event(id=12, kind="jackpot_cash", autoCatchRemainingMs=800),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_frames(6)
        m = app.get_render_metrics()
        assert m["contextLost"] is False
        assert m["calls"] <= 120, f"calls={m['calls']} > 120"
        assert m["triangles"] <= 200_000, f"triangles={m['triangles']} > 200k"
        assert m["textures"] <= 32, f"textures={m['textures']} > 32"


@register_test(
    test_id="T3-06",
    tier=3,
    covered_features=("F11", "F23"),
    title="Resetting while Machine 1 is spinning cancels pending payout and resets cleanly",
)
def test_t3_06(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, coinTier=4, rouletteSkip=False, nextCpuHand="rock")],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True
        app.wait_until(
            lambda: "1" in app.get_state()["spinningMachineIds"],
            timeout_ms=1_500,
            poll_ms=30,
            description="Machine 1 spinning",
        )
        app.page.get_by_role("button", name="ゲーム初期化").click()
        app.page.get_by_role("button", name="初期化する").click()
        app.wait_until(
            lambda: app.get_state()["activeModal"] == "story",
            timeout_ms=2_500,
            description="reset complete during spin",
        )
        app.page.wait_for_timeout(2_000)
        st = app.get_state()
        assert st["spinningMachineIds"] == {}
        assert st["game"]["cash"] == 10
