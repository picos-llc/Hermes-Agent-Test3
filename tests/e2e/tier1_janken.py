"""Tier 1 opaque-box E2E tests for Janken, Sensors, Roulette & FEVER (F07..F11)."""

from __future__ import annotations

import math
import re
import time
from typing import Optional

from playwright.sync_api import Locator

from tests.e2e.fixtures import (
    COUNTER_HAND,
    HAND_HOTKEY,
    HANDS,
    INITIAL_YAKUZA_FUNDS,
    LOSING_HAND,
    ROULETTE_BASE_BOOSTS,
    ROULETTE_WEDGES,
    fx_playing,
    make_floor_coin,
    make_machine,
    make_save,
)
from tests.e2e.harness import (
    AppHandle,
    assert_3d_canvas_rendered,
    assert_frames_differ,
    decode_png_rgb,
)
from tests.e2e.registry import register_test
from tests.e2e.run_e2e import ManagedE2EContext


def _parked_floor_coins() -> list[dict[str, object]]:
    """Fill MAX_FLOOR_COINS=12 at x=6.5 (far from spawn/Machine 1) to prevent stray magnet pickups."""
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

HAND_JP: dict[str, str] = {
    "rock": "グー",
    "scissors": "チョキ",
    "paper": "パー",
}

FACING_MACHINE_1_POSE: dict[str, float] = {
    "x": -1.20,
    "y": 1.52,
    "z": 1.20,
    "yaw": math.pi / 2.0,
    "pitch": -0.22,
}


def _find_card_container(
    dialog: Locator,
    label_pattern: str | re.Pattern[str],
) -> Optional[Locator]:
    pat = re.compile(label_pattern) if isinstance(label_pattern, str) else label_pattern
    title_selectors = (
        "h2, h3, h4, h5, dt, strong, "
        "[class*='font-bold'], [class*='font-black'], [class*='font-semibold']"
    )
    titles = dialog.locator(title_selectors).filter(has_text=pat)
    for idx in range(titles.count()):
        cand = titles.nth(idx)
        if cand.locator("button").count() > 0:
            continue
        raw_txt = cand.inner_text().strip()
        if "。" in raw_txt or len(raw_txt) > 48:
            continue
        card = cand.locator("xpath=ancestor-or-self::*[.//button][1]")
        if card.count() == 1 and card.locator("button").count() == 1:
            return card

    leaves = dialog.locator("span, p, div, label").filter(has_text=pat)
    for idx in range(leaves.count()):
        cand = leaves.nth(idx)
        if cand.locator("button").count() > 0:
            continue
        raw_txt = cand.inner_text().strip()
        if "。" in raw_txt or len(raw_txt) > 48:
            continue
        card = cand.locator("xpath=ancestor-or-self::*[.//button][1]")
        if card.count() == 1 and card.locator("button").count() == 1:
            return card
    return None


def _find_terminal_action_button(
    dialog: Locator,
    label_pattern: str | re.Pattern[str],
) -> Locator:
    pat = re.compile(label_pattern) if isinstance(label_pattern, str) else label_pattern
    direct = dialog.get_by_role("button", name=pat)
    if direct.count() == 1:
        return direct.first
    card = _find_card_container(dialog, pat)
    if card is not None:
        return card.locator("button").first
    if direct.count() > 0:
        return direct.first
    raise AssertionError(
        f"Could not locate Terminal action button matching {pat.pattern!r}"
    )


def _open_terminal(app: AppHandle) -> Locator:
    app.open_terminal()
    app.wait_until(
        lambda: app.get_state()["uiMode"] == "terminal",
        timeout_ms=3_000,
        description="TerminalModal open",
    )
    dialog = app.page.get_by_role("dialog")
    dialog.wait_for(state="visible", timeout=3_000)
    return dialog


def _expected_win_payout(
    bet: int,
    roulette_multiplier: float,
    combo_multiplier: float,
    fever_multiplier: int,
) -> int:
    mult_scaled = round(roulette_multiplier * 100)
    combo_scaled = round(combo_multiplier * 100)
    return (bet * mult_scaled * combo_scaled * int(fever_multiplier)) // 10_000


# ---------------------------------------------------------------------------
# F07 — Pre-Rolled CPU Hand & Sensor Hints (T1-F07-1 .. T1-F07-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F07-1",
    tier=1,
    feature="F07",
    title="Lv0 cabinet pre-rolls valid nextCpuHand with nextHint: null",
)
def test_t1_f07_1(ctx: ManagedE2EContext) -> None:
    save = fx_playing(playerPose=FACING_MACHINE_1_POSE)
    with ctx.open_app(save_data=save) as app:
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["nextCpuHand"] in HANDS
        assert m0["nextHint"] is None
        body_text = app.page.locator("body").inner_text()
        assert re.search(r"センサー未搭載|未搭載", body_text), (
            f"Expected sensor uninstalled label in HUD: {body_text!r}"
        )


@register_test(
    test_id="T1-F07-2",
    tier=1,
    feature="F07",
    title="Upgrading sensorLevel to Lv1 immediately populates exclude 65% hint",
)
def test_t1_f07_2(ctx: ManagedE2EContext) -> None:
    save = make_save(cash=500, peakCash=500, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(dialog, r"基盤解析センサー").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["sensorLevel"] == 1,
            timeout_ms=3_000,
            description="sensorLevel upgrade to 1",
        )
        m0 = app.get_state()["game"]["machines"][0]
        hint = m0["nextHint"]
        assert hint is not None
        assert hint["mode"] == "exclude"
        assert hint["accuracyPercent"] == 65
        assert hint["hand"] in HANDS
        assert "消去法 (65%)" in app.page.locator("body").inner_text()


@register_test(
    test_id="T1-F07-3",
    tier=1,
    feature="F07",
    title="Upgrading sensorLevel to Lv2 & Lv3 switches hint to predict 80% / 92%",
)
def test_t1_f07_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100_000,
        peakCash=100_000,
        machines=[make_machine(1, sensorLevel=1)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)

        _find_terminal_action_button(dialog, r"基盤解析センサー").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["sensorLevel"] == 2,
            timeout_ms=3_000,
            description="sensorLevel upgrade to 2",
        )
        hint2 = app.get_state()["game"]["machines"][0]["nextHint"]
        assert hint2 is not None
        assert hint2["mode"] == "predict"
        assert hint2["accuracyPercent"] == 80

        _find_terminal_action_button(dialog, r"基盤解析センサー").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["sensorLevel"] == 3,
            timeout_ms=3_000,
            description="sensorLevel upgrade to 3",
        )
        hint3 = app.get_state()["game"]["machines"][0]["nextHint"]
        assert hint3 is not None
        assert hint3["mode"] == "predict"
        assert hint3["accuracyPercent"] == 92


@register_test(
    test_id="T1-F07-4",
    tier=1,
    feature="F07",
    title="Sensor Lv4 (100%) matches nextCpuHand 100% across 10 consecutive plays",
)
def test_t1_f07_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                sensorLevel=4,
                rouletteSkip=True,
                nextCpuHand="scissors",
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for idx in range(10):
            m0 = app.get_state()["game"]["machines"][0]
            hint = m0["nextHint"]
            assert hint is not None
            assert hint["mode"] == "predict"
            assert hint["accuracyPercent"] == 100
            assert hint["hand"] == m0["nextCpuHand"]

            hand_jp = HAND_JP[hint["hand"]]
            other_hands = "|".join(v for k, v in HAND_JP.items() if k != hint["hand"])
            hint_re = re.compile(
                rf"(?:予測|完全先読み|先読み|ヒント|消去法)(?:(?!(?:{other_hands}|[123]\s*(?:グー|チョキ|パー))).){{0,26}}{hand_jp}",
                re.DOTALL,
            )
            app.wait_until(
                lambda pat=hint_re: bool(pat.search(app.page.locator("body").inner_text())),
                timeout_ms=1_500,
                poll_ms=40,
                description=f"Sensor Lv4 hint HUD for {hand_jp}",
            )

            counter = COUNTER_HAND[hint["hand"]]
            app.press_key(HAND_HOTKEY[counter], settle_ms=50)
            app.wait_until(
                lambda expected=idx + 1: app.get_state()["game"]["machines"][0][
                    "totalPlays"
                ]
                == expected,
                timeout_ms=2_500,
                description=f"Sensor Lv4 hotkey play #{idx + 1}",
            )
            lr = app.get_state()["game"]["machines"][0]["lastResult"]
            assert lr is not None and lr["outcome"] == "win"

        assert app.get_state()["game"]["machines"][0]["winStreak"] == 10


@register_test(
    test_id="T1-F07-5",
    tier=1,
    feature="F07",
    title="Playing a hand immediately re-rolls nextCpuHand and nextHint",
)
def test_t1_f07_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        machines=[
            make_machine(
                1,
                sensorLevel=4,
                rouletteSkip=True,
                nextCpuHand="rock",
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        observed_hands: list[str] = []
        for _ in range(12):
            m0 = app.get_state()["game"]["machines"][0]
            res = app.play_cabinet(1, COUNTER_HAND[m0["nextCpuHand"]])
            assert res.get("ok") is True
            m_after = app.get_state()["game"]["machines"][0]
            nxt = m_after["nextCpuHand"]
            hint = m_after["nextHint"]
            assert nxt in HANDS
            assert hint is not None and hint["hand"] == nxt
            observed_hands.append(nxt)

        assert len(set(observed_hands)) >= 2, (
            f"nextCpuHand failed to re-roll across 12 plays: {observed_hands}"
        )


# ---------------------------------------------------------------------------
# F08 — Hand Judgment & Payout Math (T1-F08-1 .. T1-F08-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F08-1",
    tier=1,
    feature="F08",
    title="All 3 winning matchups (R>S, S>P, P>R) pay out & drain yakuzaFunds",
)
def test_t1_f08_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=1_000,
        yakuzaFunds=INITIAL_YAKUZA_FUNDS,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        seen_wins: set[tuple[str, str]] = set()
        for _ in range(45):
            st_before = app.get_state()["game"]
            m_before = st_before["machines"][0]
            cpu = m_before["nextCpuHand"]
            player = COUNTER_HAND[cpu]

            res = app.play_cabinet(1, player)
            assert res.get("ok") is True
            lr = res["result"]
            assert lr["outcome"] == "win"
            assert lr["payout"] >= lr["bet"]

            st_after = app.get_state()["game"]
            m_after = st_after["machines"][0]
            assert st_after["cash"] == st_before["cash"] - lr["bet"] + lr["payout"]
            assert st_after["yakuzaFunds"] == st_before["yakuzaFunds"] - lr["payout"]
            assert m_after["totalEarned"] == m_before["totalEarned"] + lr["payout"]

            seen_wins.add((player, cpu))
            if len(seen_wins) == 3:
                break

        assert seen_wins == {
            ("rock", "scissors"),
            ("scissors", "paper"),
            ("paper", "rock"),
        }, f"Missing win matchup(s): {seen_wins}"


@register_test(
    test_id="T1-F08-2",
    tier=1,
    feature="F08",
    title="All 3 draw matchups (R=R, S=S, P=P) refund exact bet",
)
def test_t1_f08_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        yakuzaFunds=INITIAL_YAKUZA_FUNDS,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, coinTier=1, winStreak=3, rouletteSkip=True)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        seen_draws: set[str] = set()
        for _ in range(45):
            st_before = app.get_state()["game"]
            cpu = st_before["machines"][0]["nextCpuHand"]

            res = app.play_cabinet(1, cpu)
            assert res.get("ok") is True
            lr = res["result"]
            assert lr["outcome"] == "draw"
            assert lr["payout"] == lr["bet"] == 5
            assert lr["netProfit"] == 0

            st_after = app.get_state()["game"]
            assert st_after["cash"] == 500
            assert st_after["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS
            assert st_after["machines"][0]["winStreak"] == 3
            app.wait_until(
                lambda: "アイコ！（返還）" in app.page.locator("body").inner_text(),
                timeout_ms=1_500,
                poll_ms=40,
                description="draw popup visible",
            )

            seen_draws.add(cpu)
            if len(seen_draws) == 3:
                break

        assert seen_draws == {"rock", "scissors", "paper"}


@register_test(
    test_id="T1-F08-3",
    tier=1,
    feature="F08",
    title="All 3 losing matchups (R<P, S<R, P<S) transfer bet to yakuzaFunds",
)
def test_t1_f08_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        yakuzaFunds=INITIAL_YAKUZA_FUNDS,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                coinTier=2,
                betCountLevel=2,
                winStreak=4,
                rouletteSkip=True,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        seen_losses: set[tuple[str, str]] = set()
        for _ in range(45):
            st_before = app.get_state()["game"]
            cpu = st_before["machines"][0]["nextCpuHand"]
            player = LOSING_HAND[cpu]

            res = app.play_cabinet(1, player)
            assert res.get("ok") is True
            lr = res["result"]
            assert lr["outcome"] == "lose"
            assert lr["bet"] == 30
            assert lr["payout"] == 0
            assert lr["netProfit"] == -30

            st_after = app.get_state()["game"]
            assert st_after["cash"] == st_before["cash"] - 30
            assert st_after["yakuzaFunds"] == st_before["yakuzaFunds"] + 30
            assert st_after["machines"][0]["winStreak"] == 0
            app.wait_until(
                lambda: "ズコッ -30円" in app.page.locator("body").inner_text(),
                timeout_ms=1_500,
                poll_ms=40,
                description="lose popup visible",
            )

            seen_losses.add((player, cpu))
            if len(seen_losses) == 3:
                break

        assert seen_losses == {
            ("rock", "paper"),
            ("scissors", "rock"),
            ("paper", "scissors"),
        }, f"Missing lose matchup(s): {seen_losses}"


@register_test(
    test_id="T1-F08-4",
    tier=1,
    feature="F08",
    title="Bet scales accurately as COIN_TIERS[coinTier] * BET_COUNTS[betCountLevel]",
)
def test_t1_f08_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=90_000,
        yakuzaFunds=INITIAL_YAKUZA_FUNDS,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, coinTier=5, betCountLevel=8, rouletteSkip=True)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        res = app.play_cabinet(1, LOSING_HAND[cpu])
        assert res.get("ok") is True
        assert res["result"]["bet"] == 50_000

        game = app.get_state()["game"]
        assert game["cash"] == 40_000
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS + 50_000


@register_test(
    test_id="T1-F08-5",
    tier=1,
    feature="F08",
    title="lastResult records full contract fields on manual play",
)
def test_t1_f08_5(ctx: ManagedE2EContext) -> None:
    save = fx_playing(
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
    )
    with ctx.open_app(save_data=save) as app:
        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        player = COUNTER_HAND[cpu]
        res = app.play_cabinet(1, player)
        assert res.get("ok") is True

        app.wait_until(
            lambda: "1" not in app.get_state()["spinningMachineIds"],
            timeout_ms=4_500,
            description="Machine 1 spin completion",
        )
        lr = app.get_state()["game"]["machines"][0]["lastResult"]
        assert lr is not None
        assert lr["machineId"] == 1
        assert lr["playerHand"] == player
        assert lr["cpuHand"] == cpu
        assert lr["outcome"] == "win"
        assert lr["bet"] == 1
        assert 0 <= lr["rouletteIndex"] <= 11
        assert lr["rouletteWedgeValue"] == ROULETTE_WEDGES[lr["rouletteIndex"]]
        assert lr["rouletteBaseBoost"] == 1
        assert lr["rouletteMultiplier"] == lr["rouletteWedgeValue"]
        assert lr["comboMultiplier"] == 1
        assert lr["feverMultiplier"] == 1
        assert lr["payout"] == lr["rouletteWedgeValue"]
        assert lr["netProfit"] == lr["payout"] - 1
        assert lr["isAuto"] is False
        assert lr["timestamp"] > 0


# ---------------------------------------------------------------------------
# F09 — Fixed 12-Wedge Roulette Math (Lv0–Lv10) (T1-F09-1 .. T1-F09-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F09-1",
    tier=1,
    feature="F09",
    title="Immutable 12-wedge values [50,1,2,7,4,2,16,1,2,7,4,2] govern wins",
)
def test_t1_f09_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        machines=[make_machine(1, rouletteLevel=5, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for _ in range(30):
            cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            res = app.play_cabinet(1, COUNTER_HAND[cpu])
            assert res.get("ok") is True
            lr = res["result"]
            assert lr["outcome"] == "win"
            assert 0 <= lr["rouletteIndex"] <= 11
            assert lr["rouletteWedgeValue"] == ROULETTE_WEDGES[lr["rouletteIndex"]]


@register_test(
    test_id="T1-F09-2",
    tier=1,
    feature="F09",
    title="baseBoost scales Lv0 (1.0x) -> Lv3 (1.05x) -> Lv6 (1.40x) -> Lv10 (2.50x)",
)
def test_t1_f09_2(ctx: ManagedE2EContext) -> None:
    for level in (0, 3, 6, 10):
        expected_boost = ROULETTE_BASE_BOOSTS[level]
        save = make_save(
            cash=10_000,
            machines=[
                make_machine(
                    1,
                    coinTier=4,
                    betCountLevel=0,
                    rouletteLevel=level,
                    rouletteSkip=True,
                )
            ],
            storySeen=True,
        )
        with ctx.open_app(save_data=save) as app:
            cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            res = app.play_cabinet(1, COUNTER_HAND[cpu])
            assert res.get("ok") is True
            lr = res["result"]
            assert lr["rouletteBaseBoost"] == expected_boost
            assert lr["rouletteMultiplier"] == round(
                lr["rouletteWedgeValue"] * expected_boost, 2
            )
            assert lr["payout"] == _expected_win_payout(
                100, lr["rouletteMultiplier"], lr["comboMultiplier"], lr["feverMultiplier"]
            )


@register_test(
    test_id="T1-F09-3",
    tier=1,
    feature="F09",
    title="Lv10 hit on wedge 50 or 16 pays 125x / 40x boosted multiplier",
)
def test_t1_f09_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=50_000,
        machines=[
            make_machine(1, coinTier=2, rouletteLevel=10, rouletteSkip=True)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        hit_result = None
        for _ in range(50):
            cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            res = app.play_cabinet(1, COUNTER_HAND[cpu])
            assert res.get("ok") is True
            lr = res["result"]
            if lr["rouletteIndex"] in (0, 6):
                hit_result = lr
                break

        assert hit_result is not None, "Expected wedge 50 or 16 within 50 Lv10 wins"
        if hit_result["rouletteIndex"] == 0:
            assert hit_result["rouletteWedgeValue"] == 50
            assert hit_result["rouletteMultiplier"] == 125
            assert hit_result["payout"] == 1_250
        else:
            assert hit_result["rouletteWedgeValue"] == 16
            assert hit_result["rouletteMultiplier"] == 40
            assert hit_result["payout"] == 400


@register_test(
    test_id="T1-F09-4",
    tier=1,
    feature="F09",
    title="Lv10 statistical high-wedge frequency vastly exceeds Lv0 (N=60 wins each)",
)
def test_t1_f09_4(ctx: ManagedE2EContext) -> None:
    def _sample_wins(roulette_level: int) -> tuple[int, float]:
        save = make_save(
            cash=10_000,
            machines=[
                make_machine(
                    1, rouletteLevel=roulette_level, rouletteSkip=True
                )
            ],
            storySeen=True,
        )
        with ctx.open_app(save_data=save) as app:
            high_hits = 0
            mult_sum = 0.0
            for _ in range(60):
                cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
                res = app.play_cabinet(1, COUNTER_HAND[cpu])
                assert res.get("ok") is True
                lr = res["result"]
                if lr["rouletteIndex"] in (0, 6):
                    high_hits += 1
                mult_sum += float(lr["rouletteMultiplier"])
            return (high_hits, mult_sum / 60.0)

    high_0, mean_mult_0 = _sample_wins(0)
    high_10, mean_mult_10 = _sample_wins(10)

    assert high_0 / 60.0 <= 0.15, f"Lv0 high-wedge rate too high: {high_0}/60"
    assert high_10 / 60.0 >= 0.42, f"Lv10 high-wedge rate too low: {high_10}/60"
    assert mean_mult_10 >= 32.0, (
        f"Lv10 mean_mult too low: {mean_mult_10:.2f} < 32.0 (expected ~54.7)"
    )
    assert mean_mult_10 > 10.0 * mean_mult_0, (
        f"Expected Lv10 mean_mult ({mean_mult_10:.2f}) > 10 * Lv0 ({mean_mult_0:.2f})"
    )


@register_test(
    test_id="T1-F09-5",
    tier=1,
    feature="F09",
    title="Roulette preview in Terminal shows Lv progression & EV shift",
)
def test_t1_f09_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        peakCash=500,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        assert "Lv.0" in dialog.inner_text() or "Lv0" in dialog.inner_text()

        _find_terminal_action_button(dialog, r"ルーレット盤面").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["rouletteLevel"] == 1,
            timeout_ms=3_000,
            description="rouletteLevel upgrade to 1",
        )
        assert app.get_state()["game"]["cash"] == 475

        _find_terminal_action_button(dialog, r"ルーレット盤面").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["rouletteLevel"] == 2,
            timeout_ms=3_000,
            description="rouletteLevel upgrade to 2",
        )
        assert app.get_state()["game"]["cash"] == 295
        txt = dialog.inner_text()
        assert "1,200円" in txt
        assert re.search(r"Lv\.?\s*2", txt)


# ---------------------------------------------------------------------------
# F10 — Combo Streak & FEVER Mode (T1-F10-1 .. T1-F10-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F10-1",
    tier=1,
    feature="F10",
    title="Combo Lv1..Lv6 multiplies win payout by 1 + min(winStreak-1, 10) * (comboLevel * 0.05)",
)
def test_t1_f10_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        machines=[
            make_machine(1, coinTier=4, comboLevel=4, rouletteSkip=True)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for expected_streak, expected_combo in ((1, 1.0), (2, 1.2), (3, 1.4)):
            cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            res = app.play_cabinet(1, COUNTER_HAND[cpu])
            assert res.get("ok") is True
            lr = res["result"]
            assert app.get_state()["game"]["machines"][0]["winStreak"] == expected_streak
            assert lr["comboMultiplier"] == expected_combo
            assert lr["payout"] == _expected_win_payout(
                100, lr["rouletteMultiplier"], expected_combo, lr["feverMultiplier"]
            )


@register_test(
    test_id="T1-F10-2",
    tier=1,
    feature="F10",
    title="Each win with comboLevel > 0 charges feverGauge by +20 (20->40->60->80)",
)
def test_t1_f10_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        machines=[
            make_machine(1, comboLevel=1, rouletteSkip=True, feverGauge=0)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        for expected_gauge in (20, 40, 60, 80):
            cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            res = app.play_cabinet(1, COUNTER_HAND[cpu])
            assert res.get("ok") is True
            m0 = app.get_state()["game"]["machines"][0]
            assert m0["feverGauge"] == expected_gauge
            assert m0["feverRemainingMs"] == 0


@register_test(
    test_id="T1-F10-3",
    tier=1,
    feature="F10",
    title="5th win triggers 10s FEVER (feverRemainingMs = 10_000, feverGauge = 0)",
)
def test_t1_f10_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, comboLevel=1, rouletteSkip=True, feverGauge=80)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.set_player_pose(**FACING_MACHINE_1_POSE)
        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        res = app.play_cabinet(1, COUNTER_HAND[cpu])
        assert res.get("ok") is True
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["feverGauge"] == 0
        assert 8_500 <= m0["feverRemainingMs"] <= 10_000
        fever_re = re.compile(r"MAX\s*FEVER|FEVER(?!\s*ゲージ)(?!\s*[:：]?\s*0%)")
        app.wait_until(
            lambda: bool(fever_re.search(app.page.locator("body").inner_text())),
            timeout_ms=2_000,
            poll_ms=40,
            description="FEVER badge visible on HUD near Machine 1",
        )


@register_test(
    test_id="T1-F10-4",
    tier=1,
    feature="F10",
    title="Active FEVER doubles win payout (feverMultiplier === 2)",
)
def test_t1_f10_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                coinTier=4,
                comboLevel=1,
                rouletteSkip=True,
                feverGauge=80,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        cpu1 = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        res1 = app.play_cabinet(1, COUNTER_HAND[cpu1])
        assert res1.get("ok") is True
        assert res1["result"]["outcome"] == "win"
        assert res1["result"]["feverMultiplier"] == 1

        m_fever = app.get_state()["game"]["machines"][0]
        assert m_fever["feverGauge"] == 0
        assert m_fever["feverRemainingMs"] > 0

        res2 = app.play_cabinet(1, COUNTER_HAND[m_fever["nextCpuHand"]])
        assert res2.get("ok") is True
        lr = res2["result"]
        assert lr["outcome"] == "win"
        assert lr["feverMultiplier"] == 2
        assert lr["payout"] == _expected_win_payout(
            100, lr["rouletteMultiplier"], lr["comboMultiplier"], 2
        )


@register_test(
    test_id="T1-F10-5",
    tier=1,
    feature="F10",
    title="FEVER timer counts down cleanly to 0 after 10s",
)
def test_t1_f10_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=1_000,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, comboLevel=1, rouletteSkip=True, feverGauge=80)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.set_player_pose(**FACING_MACHINE_1_POSE)
        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        res = app.play_cabinet(1, COUNTER_HAND[cpu])
        assert res.get("ok") is True
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["feverGauge"] == 0
        assert 8_500 <= m0["feverRemainingMs"] <= 10_000

        fever_re = re.compile(r"MAX\s*FEVER|FEVER(?!\s*ゲージ)(?!\s*[:：]?\s*0%)")
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["feverRemainingMs"] > 0
            and bool(fever_re.search(app.page.locator("body").inner_text())),
            timeout_ms=2_500,
            poll_ms=40,
            description="FEVER badge visible while feverRemainingMs > 0",
        )
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["feverRemainingMs"] == 0,
            timeout_ms=13_000,
            poll_ms=100,
            description="FEVER countdown to 0",
        )
        app.wait_until(
            lambda: not fever_re.search(app.page.locator("body").inner_text()),
            timeout_ms=1_500,
            poll_ms=50,
            description="FEVER badge disappears after countdown reaches 0",
        )


# ---------------------------------------------------------------------------
# F11 — Roulette Spin Chase vs Skip (T1-F11-1 .. T1-F11-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F11-1",
    tier=1,
    feature="F11",
    title="Manual win with rouletteSkip: false runs clockwise chase (~1.6s)",
)
def test_t1_f11_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=False)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()

        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        t0 = time.monotonic()
        app.press_key(HAND_HOTKEY[COUNTER_HAND[cpu]], settle_ms=40)

        app.wait_until(
            lambda: "1" in app.get_state()["spinningMachineIds"],
            timeout_ms=1_500,
            poll_ms=40,
            description="spin lock engaged for Machine 1",
        )
        spin_meta = app.get_state()["spinningMachineIds"]["1"]
        assert 900 <= spin_meta["durationMs"] <= 2_800

        app.wait_until(
            lambda: "1" not in app.get_state()["spinningMachineIds"],
            timeout_ms=4_500,
            poll_ms=80,
            description="spin lock cleared after chase",
        )
        elapsed_ms = (time.monotonic() - t0) * 1000.0
        assert 900 <= elapsed_ms <= 4_200

        srcs = [ev.get("src", "") for ev in app.get_audio_events()]
        assert any("sounds/roulette-tick.mp3" in s for s in srcs), srcs
        assert any("sounds/roulette-stop.mp3" in s for s in srcs), srcs


def _roulette_ring_diff(
    png_a: bytes,
    png_b: bytes,
    *,
    pixel_threshold: int = 16,
) -> dict[str, float | int]:
    """Compare only the 12-wedge roulette ring annulus around screen center (excluding LED dome & corner lamps)."""
    wa, ha, ra = decode_png_rgb(png_a)
    wb, hb, rb = decode_png_rgb(png_b)
    if (wa, ha) != (wb, hb):
        raise ValueError(f"Image size mismatch: {(wa, ha)} != {(wb, hb)}")
    cx = wa / 2.0
    cy = ha / 2.0
    r_inner = 0.088 * ha
    r_outer = 0.125 * ha
    x0 = max(0, int(math.floor(cx - r_outer)))
    x1 = min(wa, int(math.ceil(cx + r_outer)) + 1)
    y0 = max(0, int(math.floor(cy - r_outer)))
    y1 = min(ha, int(math.ceil(cy + r_outer)) + 1)
    count = 0
    changed = 0
    abs_sum = 0
    max_diff = 0
    for y in range(y0, y1):
        dy = y - cy
        dy_norm = dy / ha
        row_base = y * wa * 3
        for x in range(x0, x1):
            dx = x - cx
            r = math.hypot(dx, dy)
            if r < r_inner or r > r_outer:
                continue
            # Exclude top-left / top-right corner "かち" lamp zones
            if abs(dx) / ha >= 0.067 and dy_norm <= -0.068:
                continue
            count += 1
            idx = row_base + x * 3
            dr = abs(rb[idx] - ra[idx])
            dg = abs(rb[idx + 1] - ra[idx + 1])
            db = abs(rb[idx + 2] - ra[idx + 2])
            abs_sum += dr + dg + db
            pix_max = max(dr, dg, db)
            if pix_max > max_diff:
                max_diff = pix_max
            if pix_max > pixel_threshold:
                changed += 1
    if count <= 0:
        raise AssertionError("Empty roulette ring ROI")
    return {
        "pixel_count": count,
        "ring_mean_abs_diff": abs_sum / (3.0 * count),
        "ring_max_diff": max_diff,
        "ring_changed_pixels": changed,
        "ring_changed_ratio": changed / count,
    }


@register_test(
    test_id="T1-F11-2",
    tier=1,
    feature="F11",
    title="Spinning cabinet lands & highlights winning wedge + displays result popup",
)
def test_t1_f11_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=False)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        # Win #1: capture 3D before -> mid_spin -> after_landing inside one overlay-hidden pass,
        # aiming perpendicularly at Cabinet 1's faceplate roulette ring center.
        with app.hide_dom_overlays():
            app.aim_at(
                -2.293,
                1.118,
                1.20,
                px=-1.55,
                py=1.52,
                pz=1.20,
                wait_frames_count=3,
            )
            before_png = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(before_png)

            cpu1 = app.get_state()["game"]["machines"][0]["nextCpuHand"]
            app.press_key(HAND_HOTKEY[COUNTER_HAND[cpu1]], settle_ms=40)
            app.wait_until(
                lambda: "1" in app.get_state()["spinningMachineIds"],
                timeout_ms=1_500,
                poll_ms=40,
                description="Machine 1 spin active",
            )
            mid_spin_png = app.screenshot_png(canvas_only=True)
            mid_still_spinning = "1" in app.get_state()["spinningMachineIds"]
            assert_3d_canvas_rendered(mid_spin_png)
            assert_frames_differ(
                before_png,
                mid_spin_png,
                region=(0.36, 0.30, 0.64, 0.68),
                min_changed_ratio=0.004,
            )
            mid_ring = _roulette_ring_diff(before_png, mid_spin_png)
            assert (
                mid_ring["ring_changed_ratio"] >= 0.015
                and mid_ring["ring_max_diff"] >= 25
            ), f"Expected roulette wedge illumination in ring ROI during spin: {mid_ring}"

            app.wait_until(
                lambda: "1" not in app.get_state()["spinningMachineIds"],
                timeout_ms=4_500,
                poll_ms=40,
                description="Machine 1 spin settled",
            )
            app.wait_frames(2)
            after_landing_png = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(after_landing_png)
            assert_frames_differ(
                before_png,
                after_landing_png,
                region=(0.36, 0.30, 0.64, 0.68),
                min_changed_ratio=0.006,
            )
            landing_ring = _roulette_ring_diff(before_png, after_landing_png)
            assert (
                landing_ring["ring_changed_ratio"] >= 0.015
                and landing_ring["ring_max_diff"] >= 25
            ), f"Expected winning roulette wedge illumination in ring ROI after landing: {landing_ring}"
            if mid_still_spinning:
                assert_frames_differ(
                    mid_spin_png,
                    after_landing_png,
                    region=(0.36, 0.30, 0.64, 0.68),
                    min_changed_ratio=0.003,
                )

        # Win #2: verify 1250ms-TTL floating payout popup immediately on landing without screenshot latency.
        cpu2 = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        app.press_key(HAND_HOTKEY[COUNTER_HAND[cpu2]], settle_ms=40)
        app.wait_until(
            lambda: "1" in app.get_state()["spinningMachineIds"],
            timeout_ms=1_500,
            poll_ms=40,
            description="Machine 1 second spin active",
        )
        app.wait_until(
            lambda: "1" not in app.get_state()["spinningMachineIds"],
            timeout_ms=4_500,
            poll_ms=30,
            description="Machine 1 second spin settled",
        )
        popup_re = re.compile(r"\+\d[\d,]*円\s*\(×[\d.]+\)")
        body_txt = app.wait_until(
            lambda: txt
            if popup_re.search(txt := app.page.locator("body").inner_text())
            else "",
            timeout_ms=1_200,
            poll_ms=30,
            description="payout popup visible after landing",
        )
        lr2 = app.get_state()["game"]["machines"][0]["lastResult"]
        assert lr2 is not None and lr2["outcome"] == "win"
        assert f"+{lr2['payout']:,}円" in body_txt, (
            f"Expected payout '+{lr2['payout']:,}円' in popup text: {body_txt!r}"
        )


@register_test(
    test_id="T1-F11-3",
    tier=1,
    feature="F11",
    title="Manual win with rouletteSkip: true resolves instantaneously (<= 800ms)",
)
def test_t1_f11_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        cpu = app.get_state()["game"]["machines"][0]["nextCpuHand"]
        t0 = time.monotonic()
        app.page.keyboard.press(HAND_HOTKEY[COUNTER_HAND[cpu]])
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"] == 1,
            timeout_ms=1_000,
            poll_ms=25,
            description="instant skip win resolution",
        )
        elapsed_ms = (time.monotonic() - t0) * 1000.0
        st = app.get_state()
        assert elapsed_ms <= 800, f"rouletteSkip took too long: {elapsed_ms:.1f}ms"
        assert "1" not in st["spinningMachineIds"], (
            f"Expected rouletteSkip win to bypass spin lock, got spinningMachineIds={st['spinningMachineIds']!r}"
        )
        lr = st["game"]["machines"][0]["lastResult"]
        assert st["game"]["cash"] == 100 - 1 + lr["payout"]
        app.wait_until(
            lambda: bool(
                re.search(r"\+\d[\d,]*円", app.page.locator("body").inner_text())
            ),
            timeout_ms=1_200,
            poll_ms=40,
            description="instant payout popup visible",
        )


@register_test(
    test_id="T1-F11-4",
    tier=1,
    feature="F11",
    title="Spin lock is per-machine: Machine 1 spinning does NOT block Machine 2",
)
def test_t1_f11_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100,
        machines=[
            make_machine(1, rouletteSkip=False),
            make_machine(2, rouletteSkip=False),
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        ms = app.get_state()["game"]["machines"]
        cpu1 = ms[0]["nextCpuHand"]
        cpu2 = ms[1]["nextCpuHand"]

        r1 = app.play_cabinet(1, COUNTER_HAND[cpu1])
        assert r1.get("ok") is True
        assert "1" in app.get_state()["spinningMachineIds"]

        r2 = app.play_cabinet(2, COUNTER_HAND[cpu2])
        assert r2.get("ok") is True
        st = app.get_state()
        assert st["game"]["machines"][1]["totalPlays"] == 1
        assert "1" in st["spinningMachineIds"]
        assert "2" in st["spinningMachineIds"]

        app.wait_until(
            lambda: len(app.get_state()["spinningMachineIds"]) == 0,
            timeout_ms=4_500,
            poll_ms=80,
            description="both independent machine spins clear",
        )


@register_test(
    test_id="T1-F11-5",
    tier=1,
    feature="F11",
    title="Auto-play win resolves without locking manual spin indefinitely",
)
def test_t1_f11_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=1_000,
        playerPose=FACING_MACHINE_1_POSE,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                autoLevel=5,
                autoCooldownMs=50,
                rouletteSkip=False,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        # Capture a single atomic snapshot once >= 2 auto plays finish and cooldown >= 750ms
        # (autoLevel=5 is 1000ms), avoiding redundant get_state() IPC roundtrips before pressing hotkey.
        st_ready = app.wait_until(
            lambda: (
                st
                if (
                    "1" not in (st := app.get_state())["spinningMachineIds"]
                    and (m := st["game"]["machines"][0])["totalPlays"] >= 2
                    and m["autoCooldownMs"] >= 750
                )
                else None
            ),
            timeout_ms=4_500,
            poll_ms=25,
            description="auto-play executes >= 2 plays with fresh cooldown and no spin lock",
        )

        m_ready = st_ready["game"]["machines"][0]
        plays_before = m_ready["totalPlays"]
        expected_hand = COUNTER_HAND[m_ready["nextCpuHand"]]
        app.page.keyboard.press(HAND_HOTKEY[expected_hand])

        # Winning non-skip hotkey immediately sets spinningMachineIds["1"], pausing auto-ticks
        # for the entire ~1.6s spin so lastResult cannot be overwritten by an auto tick.
        st_spin = app.wait_until(
            lambda: (
                st
                if (
                    (m := (st := app.get_state())["game"]["machines"][0])["totalPlays"]
                    >= plays_before + 1
                    and m["lastResult"] is not None
                    and m["lastResult"]["isAuto"] is False
                    and m["lastResult"]["playerHand"] == expected_hand
                    and m["lastResult"]["outcome"] == "win"
                    and "1" in st["spinningMachineIds"]
                )
                else None
            ),
            timeout_ms=2_000,
            poll_ms=20,
            description="manual winning hotkey play locks spin cleanly (isAuto=False)",
        )
        plays_during_spin = st_spin["game"]["machines"][0]["totalPlays"]

        app.wait_until(
            lambda: "1" not in app.get_state()["spinningMachineIds"],
            timeout_ms=4_500,
            poll_ms=50,
            description="manual spin clears cleanly",
        )
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"]
            >= plays_during_spin + 1,
            timeout_ms=2_500,
            poll_ms=50,
            description="auto-play resumes cleanly after manual spin settles",
        )
