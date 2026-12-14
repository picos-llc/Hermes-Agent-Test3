"""Tier 1 opaque-box E2E tests for Expansion, Upgrades, Tech Chips & Wall Terminal (F12..F14, F19)."""

from __future__ import annotations

import math
import re
from typing import Optional

from playwright.sync_api import Locator

from tests.e2e.fixtures import (
    AISLE_Z_POSITIONS,
    AUTO_COSTS,
    BET_COUNT_COSTS,
    COIN_TIER_COSTS,
    COMBO_COSTS,
    COUNTER_HAND,
    INITIAL_YAKUZA_FUNDS,
    ROULETTE_COSTS,
    SENSOR_COSTS,
    TERMINAL_POS,
    fx_playing,
    make_floor_coin,
    make_machine,
    make_save,
)
from tests.e2e.harness import AppHandle
from tests.e2e.registry import register_test
from tests.e2e.run_e2e import ManagedE2EContext


def _parked_floor_coins() -> list[dict[str, object]]:
    """Fill MAX_FLOOR_COINS=12 at x=6.5 (far from spawn/Terminal) to prevent stray magnet pickups."""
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


_CARD_STATUS_RE = re.compile(
    r"Lv\.?\s*\d|MAX\s*改造済み|チップ|ハック|稼働中|搭載|円玉|枚|→"
)
_OTHER_CARD_MARKER_RE = re.compile(
    r"シマ稼働台|魔改造ボード|投入硬貨|投入枚数|ルーレット盤面|オート連打アーム|連勝コンボ|基盤解析センサー|AIオート連動|ルーレットスキップ|ラッキー自動キャッチ"
)
_NON_ROULETTE_CARD_RE = re.compile(
    r"投入硬貨|投入枚数|オート連打アーム|連勝コンボ|基盤解析センサー|AIオート連動|ルーレットスキップ|ラッキー自動キャッチ|2号機を増設"
)
ROULETTE_EV_RE = re.compile(
    r"(1\.87\d*|期待値\s*[:：]?\s*[×x]?\s*\d|12マス|50倍|×50|\[50,\s*1,\s*2)"
)


def _find_title_locator(
    dialog: Locator,
    label_pattern: str | re.Pattern[str],
    *,
    require_single_button_card: bool = False,
) -> Optional[Locator]:
    pat = re.compile(label_pattern) if isinstance(label_pattern, str) else label_pattern
    title_selectors = (
        "h2, h3, h4, h5, dt, strong, "
        "[class*='font-bold'], [class*='font-black'], [class*='font-semibold']"
    )
    for selector in (title_selectors, "span, p, div, label"):
        elems = dialog.locator(selector).filter(has_text=pat)
        for idx in range(elems.count()):
            cand = elems.nth(idx)
            if cand.locator("button").count() > 0:
                continue
            raw_txt = cand.inner_text().strip()
            if "。" in raw_txt or len(raw_txt) > 48:
                continue
            if require_single_button_card:
                card = cand.locator("xpath=ancestor-or-self::*[.//button][1]")
                if card.count() != 1 or card.locator("button").count() != 1:
                    continue
            return cand
    return None


def _find_card_container(
    dialog: Locator,
    label_pattern: str | re.Pattern[str],
) -> Optional[Locator]:
    title_el = _find_title_locator(
        dialog, label_pattern, require_single_button_card=True
    )
    if title_el is None:
        return None
    card = title_el.locator("xpath=ancestor-or-self::*[.//button][1]")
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


def _card_text(
    dialog: Locator,
    label_pattern: str | re.Pattern[str],
) -> str:
    pat = re.compile(label_pattern) if isinstance(label_pattern, str) else label_pattern
    card = _find_card_container(dialog, pat)
    if card is not None:
        return card.inner_text()

    title_el = _find_title_locator(dialog, pat, require_single_button_card=False)
    if title_el is None:
        return dialog.inner_text()

    best_txt: Optional[str] = None
    for depth in range(1, 5):
        anc = title_el.locator(f"xpath=ancestor::*[{depth}]")
        if anc.count() != 1:
            break
        if anc.get_attribute("role") == "dialog":
            break
        if anc.locator("button").count() > 1:
            break
        atxt = anc.inner_text()
        distinct_headers = {
            m.group(0)
            for m in _OTHER_CARD_MARKER_RE.finditer(atxt)
            if not pat.search(m.group(0))
        }
        if distinct_headers:
            break
        if _CARD_STATUS_RE.search(atxt):
            best_txt = atxt
    if best_txt is not None:
        return best_txt

    return dialog.inner_text()


def _find_roulette_preview_text(dialog: Locator) -> Optional[str]:
    """Find a standalone roulette EV preview panel inside TerminalModal without sibling card bleed."""
    candidates = dialog.locator("section, article, aside, div, p")
    best: Optional[str] = None
    for idx in range(candidates.count()):
        txt = candidates.nth(idx).inner_text().strip()
        if not txt or len(txt) > 1200:
            continue
        if _NON_ROULETTE_CARD_RE.search(txt):
            continue
        if ("ルーレット" in txt or "12マス" in txt) and ROULETTE_EV_RE.search(txt):
            if best is None or len(txt) < len(best):
                best = txt
    return best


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


def _click_upgrade_steps(
    app: AppHandle,
    dialog: Locator,
    row_pattern: str,
    field: str,
    target_level: int,
    *,
    machine_index: int = 0,
) -> None:
    current = app.get_state()["game"]["machines"][machine_index][field]
    while current < target_level:
        expected = current + 1
        _find_terminal_action_button(dialog, row_pattern).click()
        app.wait_until(
            lambda exp=expected: app.get_state()["game"]["machines"][machine_index][
                field
            ]
            == exp,
            timeout_ms=3_000,
            description=f"{field} -> {expected}",
        )
        current = expected


# ---------------------------------------------------------------------------
# F12 — Multi-Machine Expansion Logic (1–10) (T1-F12-1 .. T1-F12-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F12-1",
    tier=1,
    feature="F12",
    title="Buying 2号機 (5,000円) creates Lv0 cabinet at West slot 2",
)
def test_t1_f12_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        peakCash=5_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(dialog, re.compile(r"2号機を増設")).click()
        app.wait_until(
            lambda: len(app.get_state()["game"]["machines"]) == 2,
            timeout_ms=3_000,
            description="2号機 purchased",
        )
        app.close_terminal()
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "playing",
            timeout_ms=3_000,
            description="Terminal closed after buying 2号機",
        )

        app.set_player_pose(x=-1.20, y=1.52, z=-0.05, yaw=math.pi / 2.0, pitch=-0.20)
        game = app.get_state()["game"]
        assert game["cash"] == 0
        assert len(game["machines"]) == 2
        assert game["selectedMachineId"] == 2
        m2 = game["machines"][1]
        assert m2["id"] == 2
        assert m2["coinTier"] == 0
        assert m2["betCountLevel"] == 0
        assert m2["rouletteLevel"] == 0
        assert m2["autoLevel"] == 0
        assert m2["comboLevel"] == 0
        assert m2["sensorLevel"] == 0
        assert m2["autoSensorSync"] is False
        assert m2["rouletteSkip"] is False

        cabs = app.get_interactables()["cabinets"]
        assert len(cabs) == 2
        assert abs(cabs[1]["x"] - (-2.35)) < 0.02
        assert abs(cabs[1]["z"] - (-0.05)) < 0.02


@register_test(
    test_id="T1-F12-2",
    tier=1,
    feature="F12",
    title="Expanding to 5 machines populates entire West Aisle (シマ A)",
)
def test_t1_f12_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=20_000_000,
        peakCash=20_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        for target_count in (2, 3, 4, 5):
            _find_terminal_action_button(
                dialog, rf"{target_count}号機を増設"
            ).click()
            app.wait_until(
                lambda tc=target_count: len(app.get_state()["game"]["machines"]) == tc,
                timeout_ms=3_000,
                description=f"purchase machine #{target_count}",
            )

        game = app.get_state()["game"]
        assert len(game["machines"]) == 5
        assert game["cash"] == 20_000_000 - (5_000 + 80_000 + 1_000_000 + 10_000_000)

        cabs = app.get_interactables()["cabinets"]
        assert len(cabs) == 5
        for idx, expected_z in enumerate(AISLE_Z_POSITIONS):
            assert cabs[idx]["id"] == idx + 1
            assert abs(cabs[idx]["x"] - (-2.35)) < 0.02
            assert abs(cabs[idx]["z"] - expected_z) < 0.02


@register_test(
    test_id="T1-F12-3",
    tier=1,
    feature="F12",
    title="Buying 6号機 through 10号機 populates East Aisle (シマ B)",
)
def test_t1_f12_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=3_000_000_000,
        peakCash=3_000_000_000,
        machines=5,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        for target_count in (6, 7, 8, 9, 10):
            _find_terminal_action_button(
                dialog, rf"{target_count}号機を増設"
            ).click()
            app.wait_until(
                lambda tc=target_count: len(app.get_state()["game"]["machines"]) == tc,
                timeout_ms=3_000,
                description=f"purchase machine #{target_count}",
            )

        game = app.get_state()["game"]
        assert len(game["machines"]) == 10
        assert game["cash"] == 3_000_000_000 - (
            50_000_000 + 130_000_000 + 300_000_000 + 650_000_000 + 1_200_000_000
        )

        cabs = app.get_interactables()["cabinets"]
        assert len(cabs) == 10
        for idx, expected_z in enumerate(AISLE_Z_POSITIONS):
            east_cab = cabs[idx + 5]
            assert east_cab["id"] == idx + 6
            assert abs(east_cab["x"] - 2.35) < 0.02
            assert abs(east_cab["z"] - expected_z) < 0.02
            assert abs(east_cab["rotY"] - (-math.pi / 2.0)) < 0.02


@register_test(
    test_id="T1-F12-4",
    tier=1,
    feature="F12",
    title="Selecting different machines in Terminal updates selectedMachineId & board target",
)
def test_t1_f12_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100_000,
        peakCash=100_000,
        machines=[make_machine(1, coinTier=2), make_machine(2, coinTier=0)],
        selectedMachineId=1,
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        m2_card = dialog.get_by_role("button", name=re.compile(r"2号機(?!を増設)"))
        m2_card.first.click()
        app.wait_until(
            lambda: app.get_state()["game"]["selectedMachineId"] == 2,
            timeout_ms=3_000,
            description="selectedMachineId updated to 2",
        )
        assert re.search(r"2号機\s*魔改造ボード", dialog.inner_text())
        coin_txt = _card_text(dialog, r"投入硬貨")
        assert "1円玉" in coin_txt
        assert "10円玉" not in coin_txt


@register_test(
    test_id="T1-F12-5",
    tier=1,
    feature="F12",
    title="Owned cabinets accumulate independent totalEarned and totalPlays",
)
def test_t1_f12_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        machines=[
            make_machine(1, rouletteSkip=True),
            make_machine(2, rouletteSkip=True),
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        ms0 = app.get_state()["game"]["machines"]
        r1 = app.play_cabinet(1, COUNTER_HAND[ms0[0]["nextCpuHand"]])
        assert r1.get("ok") is True and r1["result"]["outcome"] == "win"

        r2 = app.play_cabinet(2, ms0[1]["nextCpuHand"])
        assert r2.get("ok") is True and r2["result"]["outcome"] == "draw"

        ms_after = app.get_state()["game"]["machines"]
        assert ms_after[0]["totalPlays"] == 1
        assert ms_after[0]["totalEarned"] > 0
        assert ms_after[1]["totalPlays"] == 1
        assert ms_after[1]["totalEarned"] == 0


# ---------------------------------------------------------------------------
# F13 — 6 Leveled Machine Upgrades (T1-F13-1 .. T1-F13-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F13-1",
    tier=1,
    feature="F13",
    title="coinTier upgrades Lv0->Lv5 (1->5->10->50->100->500円)",
)
def test_t1_f13_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=20_000_000,
        peakCash=20_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _click_upgrade_steps(app, dialog, r"投入硬貨", "coinTier", 5)

        game = app.get_state()["game"]
        assert game["machines"][0]["coinTier"] == 5
        assert game["cash"] == 20_000_000 - sum(COIN_TIER_COSTS)
        coin_card = _card_text(dialog, r"投入硬貨")
        assert "500円玉" in coin_card
        assert re.search(r"MAX\s*改造済み", coin_card)

        play_res = app.play_cabinet(1, "rock")
        assert play_res.get("ok") is True
        assert play_res["result"]["bet"] == 500


@register_test(
    test_id="T1-F13-2",
    tier=1,
    feature="F13",
    title="betCountLevel upgrades Lv0->Lv8 (1->2->3->5->10->20->30->50->100枚)",
)
def test_t1_f13_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=100_000_000,
        peakCash=100_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _click_upgrade_steps(app, dialog, r"投入枚数", "betCountLevel", 8)

        game = app.get_state()["game"]
        assert game["machines"][0]["betCountLevel"] == 8
        assert game["cash"] == 100_000_000 - sum(BET_COUNT_COSTS)
        bet_card = _card_text(dialog, r"投入枚数")
        assert "100枚" in bet_card
        assert re.search(r"MAX\s*改造済み", bet_card)


@register_test(
    test_id="T1-F13-3",
    tier=1,
    feature="F13",
    title="rouletteLevel upgrades Lv0->Lv10",
)
def test_t1_f13_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=1_500_000_000,
        peakCash=1_500_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _click_upgrade_steps(app, dialog, r"ルーレット盤面", "rouletteLevel", 10)

        game = app.get_state()["game"]
        assert game["machines"][0]["rouletteLevel"] == 10
        assert game["cash"] == 1_500_000_000 - sum(ROULETTE_COSTS)
        roulette_card = _card_text(dialog, r"ルーレット盤面")
        assert re.search(r"MAX\s*改造済み", roulette_card)


@register_test(
    test_id="T1-F13-4",
    tier=1,
    feature="F13",
    title="autoLevel upgrades Lv0->Lv8 (4.0s -> 0.38s) & runs auto plays",
)
def test_t1_f13_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=200_000_000,
        peakCash=200_000_000,
        debt=0,
        debtClearedSeen=True,
        floorCoins=_parked_floor_coins(),
        luckyAutoCatchLevel=0,
        luckyEvent=None,
        luckySpawnCooldownMs=600_000,
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _click_upgrade_steps(app, dialog, r"オート連打アーム", "autoLevel", 1)
        st_lv1 = app.get_state()["game"]
        m_lv1 = st_lv1["machines"][0]
        assert m_lv1["autoLevel"] == 1
        assert m_lv1["totalPlays"] == 0
        assert m_lv1["autoCooldownMs"] > 0
        assert st_lv1["cash"] == 200_000_000 - AUTO_COSTS[1], (
            f"Expected exact Lv0->1 deduction {AUTO_COSTS[1]}, got cash={st_lv1['cash']}"
        )

        _click_upgrade_steps(app, dialog, r"オート連打アーム", "autoLevel", 8)
        game = app.get_state()["game"]
        m0 = game["machines"][0]
        assert m0["autoLevel"] == 8
        assert game["debt"] == 0
        assert game["collectionCount"] == 0
        assert game["luckyEventsClaimed"] == 0

        plays_lv8 = m0["totalPlays"]
        earned_lv8 = m0["totalEarned"]
        # With debt=0, floorCoins parked at MAX_FLOOR_COINS, luckyAutoCatchLevel=0, and bet=1:
        # - draw: cash+yakuzaFunds unchanged, totalEarned unchanged
        # - lose: cash -= 1, yakuzaFunds += 1 => cash+yakuzaFunds unchanged
        # - win:  cash += payout - 1, yakuzaFunds -= payout, totalEarned += payout => cash+yakuzaFunds -= 1
        implied_wins = (
            (200_000_000 + INITIAL_YAKUZA_FUNDS)
            - (game["cash"] + game["yakuzaFunds"])
            - sum(AUTO_COSTS)
        )
        implied_losses = earned_lv8 - (INITIAL_YAKUZA_FUNDS - game["yakuzaFunds"])
        assert 0 <= implied_wins <= plays_lv8, (
            f"Unexpected (cash + yakuzaFunds) delta across autoLevel 1->8: "
            f"cash={game['cash']}, yakuzaFunds={game['yakuzaFunds']}, "
            f"sum(AUTO_COSTS)={sum(AUTO_COSTS)}, plays={plays_lv8}, "
            f"earned={earned_lv8}, implied_wins={implied_wins}"
        )
        assert 0 <= implied_losses <= plays_lv8 - implied_wins, (
            f"Unexpected yakuzaFunds delta across autoLevel 1->8: "
            f"implied_losses={implied_losses}, implied_wins={implied_wins}, "
            f"plays={plays_lv8}, earned={earned_lv8}"
        )
        if plays_lv8 == 0:
            assert game["cash"] == 200_000_000 - sum(AUTO_COSTS)
            assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS
        elif implied_wins == 0:
            assert earned_lv8 == 0
        else:
            assert earned_lv8 >= implied_wins

        app.close_terminal()
        # Upgrading 0->1 initializes autoCooldownMs=4000ms (Lv1); wait for at least 1 play
        # after reaching Lv8 so the cooldown wraps to AUTO_INTERVALS_MS[8] (380ms).
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"]
            >= max(1, plays_lv8 + 1),
            timeout_ms=6_000,
            poll_ms=80,
            description="initial cooldown settles & Lv8 cooldown wraps <= 400ms",
        )
        m_mid = app.get_state()["game"]["machines"][0]
        assert m_mid["autoCooldownMs"] <= 400, (
            f"Expected Lv8 autoCooldownMs <= 400 after wrap, got {m_mid['autoCooldownMs']}"
        )
        plays_mid = m_mid["totalPlays"]
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"]
            >= plays_mid + 3,
            timeout_ms=2_500,
            poll_ms=80,
            description="autoLevel=8 (380ms) executes >= 3 more plays within 2.5s",
        )
        m_after = app.get_state()["game"]["machines"][0]
        assert m_after["autoCooldownMs"] <= 400
        assert m_after["lastResult"] is not None
        assert m_after["lastResult"]["isAuto"] is True


@register_test(
    test_id="T1-F13-5",
    tier=1,
    feature="F13",
    title="comboLevel (Lv0->Lv6) & sensorLevel (Lv0->Lv4) max cleanly",
)
def test_t1_f13_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=200_000_000,
        peakCash=200_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _click_upgrade_steps(app, dialog, r"連勝コンボ", "comboLevel", 6)
        _click_upgrade_steps(app, dialog, r"基盤解析センサー", "sensorLevel", 4)

        game = app.get_state()["game"]
        m0 = game["machines"][0]
        assert m0["comboLevel"] == 6
        assert m0["sensorLevel"] == 4
        assert game["cash"] == 200_000_000 - sum(COMBO_COSTS) - sum(SENSOR_COSTS)
        assert re.search(r"MAX\s*改造済み", _card_text(dialog, r"連勝コンボ"))
        assert re.search(r"MAX\s*改造済み", _card_text(dialog, r"基盤解析センサー"))


# ---------------------------------------------------------------------------
# F14 — Binary Tech Chips (T1-F14-1 .. T1-F14-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F14-1",
    tier=1,
    feature="F14",
    title="autoSensorSync purchases cleanly when auto>=1 && sensor>=1",
)
def test_t1_f14_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=30_000_000,
        peakCash=30_000_000,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, autoLevel=1, sensorLevel=1, autoCooldownMs=60_000)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(
            dialog, r"センサー連動チップ|AIオート連動"
        ).click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["autoSensorSync"] is True,
            timeout_ms=3_000,
            description="autoSensorSync enabled",
        )
        game = app.get_state()["game"]
        assert game["cash"] == 0
        txt = dialog.inner_text()
        assert "AI連動稼働中" in txt
        assert "AI連動" in txt


@register_test(
    test_id="T1-F14-2",
    tier=1,
    feature="F14",
    title="autoSensorSync + Sensor Lv4 plays 100% optimal counter hands autonomously",
)
def test_t1_f14_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=10_000,
        peakCash=30_000_000,
        machines=[
            make_machine(
                1,
                autoLevel=8,
                sensorLevel=4,
                autoSensorSync=True,
                rouletteSkip=True,
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"] >= 6,
            timeout_ms=4_500,
            poll_ms=80,
            description="autoSensorSync plays >= 6 rounds",
        )
        m0 = app.get_state()["game"]["machines"][0]
        assert m0["totalPlays"] >= 6
        assert m0["winStreak"] == m0["totalPlays"]


@register_test(
    test_id="T1-F14-3",
    tier=1,
    feature="F14",
    title="rouletteSkip unlocks & marks '高速ON'",
)
def test_t1_f14_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=50_000,
        peakCash=50_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(
            dialog, r"演出カットを搭載|ルーレットスキップ"
        ).click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["rouletteSkip"] is True,
            timeout_ms=3_000,
            description="rouletteSkip enabled",
        )
        assert app.get_state()["game"]["cash"] == 0
        txt = dialog.inner_text()
        assert "高速ON" in txt or "高速処理チップ搭載" in txt


@register_test(
    test_id="T1-F14-4",
    tier=1,
    feature="F14",
    title="luckyAutoCatch (1,500万円) enables global auto-catch mode",
)
def test_t1_f14_4(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=15_000_000,
        peakCash=15_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(
            dialog, re.compile(r"監視ハック|ラッキー自動キャッチ")
        ).click()
        app.wait_until(
            lambda: app.get_state()["game"]["luckyAutoCatchLevel"] == 1,
            timeout_ms=3_000,
            description="luckyAutoCatchLevel == 1",
        )
        assert app.get_state()["game"]["cash"] == 0
        txt = dialog.inner_text()
        assert "稼働中" in txt
        assert re.search(r"黄金メダル自動回収中|自動回収中", txt)


@register_test(
    test_id="T1-F14-5",
    tier=1,
    feature="F14",
    title="Global luckyAutoCatch persists across newly purchased machines",
)
def test_t1_f14_5(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=20_000_000,
        peakCash=20_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        _find_terminal_action_button(
            dialog, re.compile(r"監視ハック|ラッキー自動キャッチ")
        ).click()
        app.wait_until(
            lambda: app.get_state()["game"]["luckyAutoCatchLevel"] == 1,
            timeout_ms=3_000,
            description="luckyAutoCatch purchased",
        )
        _find_terminal_action_button(dialog, re.compile(r"2号機を増設")).click()
        app.wait_until(
            lambda: len(app.get_state()["game"]["machines"]) == 2,
            timeout_ms=3_000,
            description="2号機 purchased after luckyAutoCatch",
        )

        m2_card = dialog.get_by_role("button", name=re.compile(r"2号機(?!を増設)"))
        if m2_card.count() > 0:
            m2_card.first.click()
        app.wait_until(
            lambda: app.get_state()["game"]["selectedMachineId"] == 2,
            timeout_ms=3_000,
            description="selectedMachineId is 2",
        )
        assert app.get_state()["game"]["luckyAutoCatchLevel"] == 1
        assert re.search(r"黄金メダル自動回収中|自動回収中", dialog.inner_text())


# ---------------------------------------------------------------------------
# F19 — In-Room Wall Terminal PC UI (T1-F19-1 .. T1-F19-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F19-1",
    tier=1,
    feature="F19",
    title="Approaching Wall Terminal PC (+2.10, 0, +2.75) & pressing E opens modal",
)
def test_t1_f19_1(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        app.aim_at(
            TERMINAL_POS["x"],
            TERMINAL_POS["interactY"],
            TERMINAL_POS["z"],
            px=1.00,
            py=1.52,
            pz=3.40,
        )
        app.wait_until(
            lambda: app.get_state()["targetedEntity"] == {"kind": "terminal"},
            timeout_ms=2_000,
            description="Terminal targeted by crosshair raycast",
        )
        assert "魔改造・増設端末" in app.page.locator("body").inner_text()

        app.press_key("KeyE")
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "terminal",
            timeout_ms=3_000,
            description="TerminalModal opened via KeyE",
        )
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=3_000)
        assert "魔改造" in dialog.inner_text()


@register_test(
    test_id="T1-F19-2",
    tier=1,
    feature="F19",
    title="Clicking Wall Terminal PC mesh within 3.0m opens modal & unlocks pointer",
)
def test_t1_f19_2(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        app.click_canvas_center()
        app.wait_until(
            app.is_pointer_locked,
            timeout_ms=2_500,
            description="Pointer Lock engaged on canvas click",
        )

        app.aim_at(
            TERMINAL_POS["x"],
            TERMINAL_POS["interactY"],
            TERMINAL_POS["z"],
            px=1.00,
            py=1.52,
            pz=3.40,
        )
        app.wait_until(
            lambda: app.get_state()["targetedEntity"] == {"kind": "terminal"},
            timeout_ms=2_000,
            description="Terminal targeted while pointer-locked",
        )

        app.click_canvas_center()
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "terminal",
            timeout_ms=3_000,
            description="TerminalModal opened by clicking Terminal mesh",
        )
        assert not app.is_pointer_locked()
        assert app.page.get_by_role("dialog").is_visible()


@register_test(
    test_id="T1-F19-3",
    tier=1,
    feature="F19",
    title="Terminal displays シマ稼働台 (N/10) and 魔改造ボード for selected machine",
)
def test_t1_f19_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=50_000,
        peakCash=50_000,
        machines=2,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        assert "シマ稼働台 (2/10)" in dialog.inner_text()

        m2_btn = dialog.get_by_role("button", name=re.compile(r"2号機(?!を増設)"))
        m2_btn.first.click()
        app.wait_until(
            lambda: app.get_state()["game"]["selectedMachineId"] == 2,
            timeout_ms=3_000,
            description="switch to 2号機",
        )
        assert re.search(r"2号機\s*魔改造ボード", dialog.inner_text())

        _click_upgrade_steps(
            app, dialog, r"ルーレット盤面", "rouletteLevel", 1, machine_index=1
        )
        game = app.get_state()["game"]
        assert game["machines"][1]["rouletteLevel"] == 1
        assert game["machines"][0]["rouletteLevel"] == 0
        assert game["cash"] == 49_975


@register_test(
    test_id="T1-F19-4",
    tier=1,
    feature="F19",
    title="Terminal displays 12-wedge roulette info & luckyAutoCatch when unlocked",
)
def test_t1_f19_4(ctx: ManagedE2EContext) -> None:
    save = make_save(cash=20_000_000, peakCash=20_000_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal(app)
        txt = dialog.inner_text()
        assert "ルーレット盤面" in txt
        roulette_text = _card_text(dialog, r"ルーレット盤面")
        assert not _NON_ROULETTE_CARD_RE.search(roulette_text), (
            f"Roulette card scope leaked unrelated cards: {roulette_text!r}"
        )
        assert re.search(r"Lv\.?\s*0", roulette_text), (
            f"Expected Lv.0 in scoped roulette card, got {roulette_text!r}"
        )
        ev_text = roulette_text
        if not ROULETTE_EV_RE.search(ev_text):
            preview_text = _find_roulette_preview_text(dialog)
            if preview_text:
                ev_text = preview_text
        assert ROULETTE_EV_RE.search(ev_text), (
            f"Missing 12-wedge EV info in scoped roulette card/preview: {ev_text!r}"
        )
        assert re.search(r"ラッキー自動キャッチ", txt)

        hack_btn = _find_terminal_action_button(
            dialog, re.compile(r"監視ハック|ラッキー自動キャッチ")
        )
        hack_btn.wait_for(state="visible", timeout=3_000)
        assert hack_btn.is_enabled()


@register_test(
    test_id="T1-F19-5",
    tier=1,
    feature="F19",
    title="Esc or '[ESC] でカジノに戻る' closes Terminal cleanly",
)
def test_t1_f19_5(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        dialog = _open_terminal(app)
        close_btn = dialog.get_by_role(
            "button",
            name=re.compile(r"カジノに戻る|閉じる|ESC"),
        ).first
        close_btn.click()
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "playing",
            timeout_ms=3_000,
            description="close Terminal via button",
        )
        assert app.page.locator("[role='dialog']:visible").count() == 0

        _open_terminal(app)
        app.press_key("Escape")
        app.wait_until(
            lambda: app.get_state()["uiMode"] == "playing",
            timeout_ms=3_000,
            description="close Terminal via Escape key",
        )
        assert app.page.locator("[role='dialog']:visible").count() == 0

        z_before = app.get_state()["game"]["playerPose"]["z"]
        app.hold_key("KeyW", duration_ms=300, min_frames=4)
        z_after = app.get_state()["game"]["playerPose"]["z"]
        assert z_after < z_before - 0.3, (
            f"FPS movement failed after closing Terminal: z={z_before} -> {z_after}"
        )
