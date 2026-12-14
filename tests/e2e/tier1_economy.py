"""Tier 1 opaque-box E2E tests for Economy, Progression & Staging (F01..F06)."""

from __future__ import annotations

import json
import math
import re
import time
from typing import Optional

from playwright.sync_api import Locator

from tests.e2e.fixtures import (
    INITIAL_CASH,
    INITIAL_DEBT,
    INITIAL_YAKUZA_FUNDS,
    ROOM_WALK_BOUNDS,
    STORAGE_KEY_3D,
    TERMINAL_POS,
    fx_debt_final,
    fx_lucky_manual,
    fx_near_victory,
    fx_playing,
    fx_stage1_edge,
    fx_stage2_edge,
    fx_stage3_edge,
    fx_stage4_edge,
    make_floor_coin,
    make_machine,
    make_save,
)
from tests.e2e.harness import (
    AppHandle,
    assert_3d_canvas_rendered,
    assert_frames_differ,
    decode_png_rgb,
    images_diff,
)
from tests.e2e.registry import register_test
from tests.e2e.run_e2e import ManagedE2EContext


def _parked_floor_coins(start_id: int = 101, count: int = 12) -> list[dict[str, object]]:
    """Park coins at x=6.5 (far from spawn/aisles) to reach MAX_FLOOR_COINS=12 and prevent stray spawns."""
    return [
        make_floor_coin(
            coin_id=start_id + i,
            kind="yen_1",
            value=1,
            x=6.5,
            z=-4.5 + i * 0.72,
        )
        for i in range(count)
    ]


def _edge_floor_coins() -> list[dict[str, object]]:
    """1 target 1-yen coin at (0, 3.8) plus 11 distant parked coins (total=12) to prevent stray spawns."""
    return [make_floor_coin(1, "yen_1", 1, 0.0, 3.8)] + _parked_floor_coins(
        start_id=101, count=11
    )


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


def _open_terminal_via_walk_e(app: AppHandle) -> Locator:
    app.aim_at(
        TERMINAL_POS["x"],
        TERMINAL_POS["interactY"],
        TERMINAL_POS["z"],
        px=1.00,
        py=1.52,
        pz=3.40,
    )
    app.press_key("KeyE")
    app.wait_until(
        lambda: app.get_state()["uiMode"] == "terminal",
        timeout_ms=3_000,
        description="TerminalModal open via KeyE",
    )
    dialog = app.page.get_by_role("dialog")
    dialog.wait_for(state="visible", timeout=3_000)
    return dialog


def _open_terminal_via_bridge(app: AppHandle) -> Locator:
    app.open_terminal()
    app.wait_until(
        lambda: app.get_state()["uiMode"] == "terminal",
        timeout_ms=3_000,
        description="TerminalModal open via bridge",
    )
    dialog = app.page.get_by_role("dialog")
    dialog.wait_for(state="visible", timeout=3_000)
    return dialog


def _has_red_vignette_overlay(app: AppHandle) -> bool:
    return bool(
        app.page.evaluate(
            """() => {
              const els = document.querySelectorAll('div[aria-hidden="true"], [data-testid*="vignette"], .pointer-events-none');
              for (const el of els) {
                const st = window.getComputedStyle(el);
                const opacity = parseFloat(st.opacity || '1');
                if (st.display === 'none' || st.visibility === 'hidden' || opacity <= 0) continue;
                const rect = el.getBoundingClientRect();
                if (rect.width < window.innerWidth * 0.7 || rect.height < window.innerHeight * 0.7) continue;
                const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
                const combined = `${cls} ${st.backgroundColor} ${st.borderTopColor} ${st.backgroundImage} ${st.boxShadow}`;
                const rgbMatches = combined.matchAll(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/g);
                for (const m of rgbMatches) {
                  const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
                  if (r >= 90 && r > g * 1.8 && r > b * 1.8) return true;
                }
                if (/(?:^|\\s|[-_:])(red|rose|crimson)(?![a-z])/i.test(cls)) return true;
              }
              return false;
            }"""
        )
    )


def _hud_clock_text(app: AppHandle) -> str:
    banner = app.page.locator("header, [role='banner']")
    if banner.count() > 0:
        txt = banner.first.inner_text()
        if re.search(r"\d{2}分\d{2}秒", txt):
            return txt
    return app.page.locator("body").inner_text()


def _format_mmss(total_sec: int) -> str:
    return f"{total_sec // 60:02d}分{total_sec % 60:02d}秒"


def _gb_channel_diff(
    png_a: bytes,
    png_b: bytes,
    *,
    pixel_threshold: int = 8,
    region: tuple[float, float, float, float] = (0.15, 0.12, 0.85, 0.82),
) -> dict[str, float | int]:
    """Compare G+B channels only so pure red alarm light pulses cannot mask camera shake."""
    wa, ha, ra = decode_png_rgb(png_a)
    wb, hb, rb = decode_png_rgb(png_b)
    if (wa, ha) != (wb, hb):
        raise ValueError(f"Image size mismatch: {(wa, ha)} != {(wb, hb)}")
    x0 = max(0, min(wa - 1, int(round(region[0] * wa))))
    y0 = max(0, min(ha - 1, int(round(region[1] * ha))))
    x1 = max(x0 + 1, min(wa, int(round(region[2] * wa))))
    y1 = max(y0 + 1, min(ha, int(round(region[3] * ha))))
    count = (x1 - x0) * (y1 - y0)
    gb_abs_sum = 0
    gb_changed = 0
    gb_max_diff = 0
    for y in range(y0, y1):
        row_base = y * wa * 3
        for x in range(x0, x1):
            idx = row_base + x * 3
            dg = abs(rb[idx + 1] - ra[idx + 1])
            db = abs(rb[idx + 2] - ra[idx + 2])
            gb_abs_sum += dg + db
            pix_max = dg if dg >= db else db
            if pix_max > gb_max_diff:
                gb_max_diff = pix_max
            if pix_max > pixel_threshold:
                gb_changed += 1
    return {
        "pixel_count": count,
        "gb_mean_abs_diff": gb_abs_sum / (2.0 * count),
        "gb_max_diff": gb_max_diff,
        "gb_changed_pixels": gb_changed,
        "gb_changed_ratio": gb_changed / count,
    }


# ---------------------------------------------------------------------------
# F01 — Initial Run State (T1-F01-1 .. T1-F01-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F01-1",
    tier=1,
    feature="F01",
    title="Fresh start renders Intro modal & initial macro HUD",
)
def test_t1_f01_1(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=None) as app:
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=5_000)
        assert "闇金逆襲ストーリー" in dialog.inner_text()

        state = app.get_state()
        assert state["uiMode"] == "modal", f"uiMode={state['uiMode']!r}"
        assert state.get("activeModal") == "story", (
            f"activeModal={state.get('activeModal')!r}"
        )
        game = state["game"]
        assert game["cash"] == INITIAL_CASH, (
            f"Unexpected cash={game['cash']} (picked={game['totalPickedUpYen']}, coins={len(game['floorCoins'])})"
        )
        assert game["peakCash"] == INITIAL_CASH, f"peakCash={game['peakCash']}"
        assert game["debt"] == INITIAL_DEBT, f"debt={game['debt']}"
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS, (
            f"yakuzaFunds={game['yakuzaFunds']}"
        )

        body_text = app.page.locator("body").inner_text()
        assert "10円" in body_text, f"Missing 10円 in HUD: {body_text!r}"
        assert "1,000万円" in body_text, f"Missing 1,000万円 in HUD: {body_text!r}"
        assert "100億円" in body_text, f"Missing 100億円 in HUD: {body_text!r}"
        assert_3d_canvas_rendered(app.screenshot_png())


@register_test(
    test_id="T1-F01-2",
    tier=1,
    feature="F01",
    title="Dismissing Intro enters active FPS mode & marks storySeen",
)
def test_t1_f01_2(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=None) as app:
        app.dismiss_story_modal()
        assert app.page.locator("[role='dialog']:visible").count() == 0

        state = app.get_state()
        assert state["uiMode"] == "playing"
        assert state["game"]["storySeen"] is True

        raw = app.get_local_storage(STORAGE_KEY_3D)
        assert raw is not None
        saved = json.loads(raw)
        assert saved["storySeen"] is True


@register_test(
    test_id="T1-F01-3",
    tier=1,
    feature="F01",
    title="Initial cabinet starts as single Lv0 1号機",
)
def test_t1_f01_3(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        game = app.get_state()["game"]
        assert len(game["machines"]) == 1
        assert game["selectedMachineId"] == 1
        m0 = game["machines"][0]
        assert m0["id"] == 1
        assert m0["coinTier"] == 0
        assert m0["betCountLevel"] == 0
        assert m0["rouletteLevel"] == 0
        assert m0["autoLevel"] == 0
        assert m0["comboLevel"] == 0
        assert m0["sensorLevel"] == 0
        assert m0["autoSensorSync"] is False
        assert m0["rouletteSkip"] is False

        body_text = app.page.locator("body").inner_text()
        assert re.search(r"1/10|1号機", body_text), (
            f"HUD missing cabinet summary: {body_text!r}"
        )


@register_test(
    test_id="T1-F01-4",
    tier=1,
    feature="F01",
    title="Fresh run pre-spawns 8 floor coins in walkable aisles",
)
def test_t1_f01_4(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=None) as app:
        # Capture initial state while Story modal is active (uiMode=="modal") so
        # spawn-magnet overlap in front_lobby cannot collect a coin pre-assertion.
        initial_state = app.get_state()
        assert initial_state["uiMode"] == "modal"
        game = initial_state["game"]
        coins = game["floorCoins"]
        initial_coins = sum(1 for c in coins if c.get("spawnedAtMs", -1) == 0)
        assert initial_coins == 8, (
            f"Expected 8 pre-spawned coins with spawnedAtMs==0, got {initial_coins} "
            f"(total={len(coins)}, elapsedMs={game['elapsedMs']})"
        )
        natural_spawns = int(game["elapsedMs"] // 2_500)
        max_expected = min(12, 8 + natural_spawns)
        assert 8 <= len(coins) <= max_expected, (
            f"Expected 8 pre-spawned coins (+{natural_spawns} timed spawns), got {len(coins)} "
            f"(elapsedMs={game['elapsedMs']}, picked={game['totalPickedUpYen']})"
        )
        for coin in coins:
            assert coin["id"] > 0
            assert coin["value"] in (1, 5, 10)
            assert coin["kind"] in ("yen_1", "pile_5", "pile_10")
            assert ROOM_WALK_BOUNDS["minX"] <= coin["x"] <= ROOM_WALK_BOUNDS["maxX"]
            assert ROOM_WALK_BOUNDS["minZ"] <= coin["z"] <= ROOM_WALK_BOUNDS["maxZ"]

        inter = app.get_interactables()
        assert len(inter["floorCoins"]) == len(coins)

        app.dismiss_story_modal()
        playing_state = app.get_state()
        assert playing_state["uiMode"] == "playing"
        assert playing_state["game"]["storySeen"] is True


@register_test(
    test_id="T1-F01-5",
    tier=1,
    feature="F01",
    title="Spawn pose frames 1号機, Boss Monitor & Wall Terminal",
)
def test_t1_f01_5(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        pose = app.get_state()["game"]["playerPose"]
        assert abs(pose["x"] - 0.0) <= 0.05
        assert abs(pose["y"] - 1.52) <= 0.05
        assert abs(pose["z"] - 5.20) <= 0.05
        assert abs(pose["yaw"] - 0.0) <= 0.05
        assert abs(pose["pitch"] - (-0.06)) <= 0.05

        inter = app.get_interactables()
        assert len(inter["cabinets"]) == 1
        assert inter["cabinets"][0]["id"] == 1
        assert inter["terminal"]["id"] == "terminal"
        assert_3d_canvas_rendered(app.screenshot_png())


# ---------------------------------------------------------------------------
# F02 — Peak Cash & 25% Progressive Unlock (T1-F02-1 .. T1-F02-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F02-1",
    tier=1,
    feature="F02",
    title="Initial peakCash=10 shows Lv0->Lv1 roulette (cost 25) & hides higher costs",
)
def test_t1_f02_1(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save) as app:
        dialog = _open_terminal_via_walk_e(app)
        roulette_btn = _find_terminal_action_button(dialog, r"ルーレット盤面")
        roulette_btn.wait_for(state="visible", timeout=3_000)
        assert not roulette_btn.is_enabled()

        for locked_pat in (r"投入枚数", r"投入硬貨", r"2号機を増設"):
            assert (
                dialog.get_by_role("button", name=re.compile(locked_pat)).count() == 0
            ), f"Locked upgrade button {locked_pat!r} visible at peakCash=10"
            assert (
                _find_card_container(dialog, locked_pat) is None
            ), f"Locked upgrade card {locked_pat!r} visible at peakCash=10"
            assert (
                dialog.locator("h2, h3, h4, h5")
                .filter(has_text=re.compile(locked_pat))
                .count()
                == 0
            ), f"Locked upgrade heading {locked_pat!r} visible at peakCash=10"


@register_test(
    test_id="T1-F02-2",
    tier=1,
    feature="F02",
    title="Earning/picking up cash increases peakCash monotonically",
)
def test_t1_f02_2(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        prev_peak = app.get_state()["game"]["peakCash"]
        assert prev_peak == 10

        while True:
            game = app.get_state()["game"]
            if game["cash"] >= 25:
                break
            coins = game["floorCoins"]
            assert coins, "Ran out of floor coins before reaching 25 yen"
            res = app.collect_floor_coin(coins[0]["id"])
            assert res.get("ok") is True
            after = app.get_state()["game"]
            assert after["peakCash"] >= prev_peak
            assert after["peakCash"] == after["cash"]
            prev_peak = after["peakCash"]

        final_game = app.get_state()["game"]
        assert final_game["cash"] >= 25
        assert final_game["peakCash"] == final_game["cash"]
        assert final_game["totalPickedUpYen"] >= 15


@register_test(
    test_id="T1-F02-3",
    tier=1,
    feature="F02",
    title="Reaching floor(cost * 0.25) unlocks mid-tier upgrades & 2号機",
)
def test_t1_f02_3(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(
        save_data=make_save(cash=1_250, peakCash=1_250, storySeen=True)
    ) as app:
        dialog = _open_terminal_via_bridge(app)
        txt = dialog.inner_text()
        for expected in (
            re.compile(r"投入枚数"),
            re.compile(r"投入硬貨"),
            re.compile(r"オート連打アーム"),
            re.compile(r"基盤解析センサー"),
            re.compile(r"連勝コンボ"),
            re.compile(r"2号機を増設"),
        ):
            assert expected.search(txt), (
                f"Missing unlocked label {expected.pattern!r} in Terminal"
            )


@register_test(
    test_id="T1-F02-4",
    tier=1,
    feature="F02",
    title="Spending cash keeps previously unlocked rows visible",
)
def test_t1_f02_4(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(
        save_data=make_save(
            cash=1_500,
            peakCash=1_500,
            floorCoins=_parked_floor_coins(),
            storySeen=True,
        )
    ) as app:
        dialog = _open_terminal_via_bridge(app)

        _find_terminal_action_button(dialog, r"投入硬貨").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["coinTier"] == 1,
            timeout_ms=3_000,
            description="coinTier upgrade to 1",
        )
        _find_terminal_action_button(dialog, r"投入枚数").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["betCountLevel"] == 1,
            timeout_ms=3_000,
            description="betCountLevel upgrade to 1",
        )
        _find_terminal_action_button(dialog, r"オート連打アーム").click()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["autoLevel"] == 1,
            timeout_ms=3_000,
            description="autoLevel upgrade to 1",
        )

        game = app.get_state()["game"]
        assert game["cash"] == 1_150
        assert game["peakCash"] == 1_500

        txt = dialog.inner_text()
        assert re.search(r"2号機を増設", txt)
        assert "連勝コンボ" in txt
        buy_m2_btn = _find_terminal_action_button(dialog, re.compile(r"2号機を増設"))
        assert not buy_m2_btn.is_enabled()


@register_test(
    test_id="T1-F02-5",
    tier=1,
    feature="F02",
    title="Tech chips & global auto-catch reveal at 25% of 50k/15M/30M",
)
def test_t1_f02_5(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(
        save_data=make_save(cash=7_500_000, peakCash=7_500_000, storySeen=True)
    ) as app:
        dialog = _open_terminal_via_bridge(app)
        txt = dialog.inner_text()
        assert re.search(r"ルーレットスキップ", txt)
        assert re.search(r"ラッキー自動キャッチ", txt)
        assert re.search(r"AIオート連動", txt)


# ---------------------------------------------------------------------------
# F03 — 4-Stage Burst Debt Collection (T1-F03-1 .. T1-F03-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F03-1",
    tier=1,
    feature="F03",
    title="Stage 1 (totalRepaid < 500k): cash >= 100k collects 100k",
)
def test_t1_f03_1(ctx: ManagedE2EContext) -> None:
    save = fx_stage1_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["cash"] == 0
        assert game["debt"] == 9_900_000
        assert game["totalRepaid"] == 100_000
        assert game["collectionCount"] == 1
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS


@register_test(
    test_id="T1-F03-2",
    tier=1,
    feature="F03",
    title="Stage 2 (500k <= totalRepaid < 2M): cash >= 300k collects 250k",
)
def test_t1_f03_2(ctx: ManagedE2EContext) -> None:
    save = fx_stage2_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["cash"] == 50_000
        assert game["debt"] == 9_250_000
        assert game["totalRepaid"] == 750_000
        assert game["collectionCount"] == 6
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS


@register_test(
    test_id="T1-F03-3",
    tier=1,
    feature="F03",
    title="Stage 3 (2M <= totalRepaid < 5M): cash >= 800k collects 650k",
)
def test_t1_f03_3(ctx: ManagedE2EContext) -> None:
    save = fx_stage3_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["cash"] == 150_000
        assert game["debt"] == 7_350_000
        assert game["totalRepaid"] == 2_650_000
        assert game["collectionCount"] == 12
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS


@register_test(
    test_id="T1-F03-4",
    tier=1,
    feature="F03",
    title="Stage 4 (totalRepaid >= 5M): cash >= 2M collects 1.5M",
)
def test_t1_f03_4(ctx: ManagedE2EContext) -> None:
    save = fx_stage4_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["cash"] == 500_000
        assert game["debt"] == 3_500_000
        assert game["totalRepaid"] == 6_500_000
        assert game["collectionCount"] == 17
        assert game["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS


@register_test(
    test_id="T1-F03-5",
    tier=1,
    feature="F03",
    title="Janken win payout & jackpot_cash lucky claim both trigger burst collection",
)
def test_t1_f03_5(ctx: ManagedE2EContext) -> None:
    # coinTier=4 (100 yen) + rouletteLevel=4 (baseBoost=1.15) guarantees netProfit >= +15 on any wedge
    win_save = make_save(
        cash=99_999,
        debt=10_000_000,
        totalRepaid=0,
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(
                1,
                coinTier=4,
                rouletteLevel=4,
                rouletteSkip=True,
                nextCpuHand="rock",
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=win_save) as app:
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True
        assert res["result"]["outcome"] == "win"
        assert res["result"]["payout"] >= 115
        game = app.get_state()["game"]
        assert game["collectionCount"] >= 1
        assert game["totalRepaid"] == 100_000
        assert game["debt"] == 9_900_000

    lucky_save = fx_lucky_manual(
        cash=99_999,
        debt=10_000_000,
        totalRepaid=0,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, coinTier=2)],
    )
    with ctx.open_app(save_data=lucky_save) as app2:
        claim_res = app2.claim_lucky()
        assert claim_res.get("ok") is True
        assert claim_res["claim"]["kind"] == "jackpot_cash"
        game2 = app2.get_state()["game"]
        assert game2["collectionCount"] == 1
        assert game2["totalRepaid"] == 100_000
        assert game2["debt"] == 9_900_000


# ---------------------------------------------------------------------------
# F04 — Collection 3D Staging (Siren + Monitor + Shake) (T1-F04-1 .. T1-F04-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F04-1",
    tier=1,
    feature="F04",
    title="Danger toast renders exact collected & remaining debt copy",
)
def test_t1_f04_1(ctx: ManagedE2EContext) -> None:
    save = fx_stage1_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        toast = (
            app.page.get_by_role("status")
            .filter(has_text=re.compile(r"闇金|取り立て"))
            .first
        )
        toast.wait_for(state="visible", timeout=3_000)
        txt = toast.inner_text()
        assert "闇金が取り立てに来た！" in txt
        assert "-10万円" in txt
        assert "残り借金: 990万円" in txt
        assert "次のライン: 10万円" in txt


@register_test(
    test_id="T1-F04-2",
    tier=1,
    feature="F04",
    title="Collection event plays alert.mp3 audio cue",
)
def test_t1_f04_2(ctx: ManagedE2EContext) -> None:
    save = fx_stage1_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        app.wait_until(
            lambda: any(
                "sounds/alert.mp3" in ev.get("src", "")
                for ev in app.get_audio_events()
            ),
            timeout_ms=2_000,
            description="sounds/alert.mp3 playback on burst collection",
        )


@register_test(
    test_id="T1-F04-3",
    tier=1,
    feature="F04",
    title="Red edge HUD vignette activates during collection burst",
)
def test_t1_f04_3(ctx: ManagedE2EContext) -> None:
    save = fx_stage1_edge(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        assert not _has_red_vignette_overlay(app)
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True
        app.wait_until(
            lambda: _has_red_vignette_overlay(app),
            timeout_ms=1_500,
            poll_ms=50,
            description="red HUD vignette visible during burst",
        )
        app.wait_until(
            lambda: not _has_red_vignette_overlay(app),
            timeout_ms=5_000,
            poll_ms=150,
            description="red HUD vignette clears after burst",
        )


@register_test(
    test_id="T1-F04-4",
    tier=1,
    feature="F04",
    title="North wall Boss Monitor & 4 red patrol beacons visibly flash crimson",
)
def test_t1_f04_4(ctx: ManagedE2EContext) -> None:
    save = fx_stage1_edge(
        playerPose={"x": 0.0, "y": 1.52, "z": -1.5, "yaw": 0.0, "pitch": 0.15},
        floorCoins=_edge_floor_coins(),
    )
    with ctx.open_app(save_data=save) as app:
        with app.hide_dom_overlays():
            baseline = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(baseline)

            res = app.collect_floor_coin(1)
            assert res.get("ok") is True
            # Wait past 450ms camera shake (shakeDt = min(rawDelta, 0.25) clears in >= 2 frames)
            # while collectionFlashMs=3500 stays active.
            app.page.wait_for_timeout(800)
            app.wait_frames(3)

            siren = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(siren)
            diff = assert_frames_differ(
                baseline,
                siren,
                region=(0.15, 0.12, 0.85, 0.72),
                min_changed_ratio=0.01,
            )
            assert diff["delta_r_mean"] > 1.0, (
                f"Expected crimson red-channel boost on 3D Boss Monitor/beacons, got {diff}"
            )
            assert diff["delta_r_mean"] > max(diff["delta_g_mean"], diff["delta_b_mean"]) + 0.5, (
                f"Expected red channel to dominate G/B channels during crimson flash, got {diff}"
            )


@register_test(
    test_id="T1-F04-5",
    tier=1,
    feature="F04",
    title="Camera shake triggers smoothly and restores steady view",
)
def test_t1_f04_5(ctx: ManagedE2EContext) -> None:
    # Park all floor coins along North wall behind the South-facing camera so zero coins
    # spin in view or disappear inside the viewport when coin 1 is collected.
    south_hidden_coins = [make_floor_coin(1, "yen_1", 1, -6.5, -4.8)] + [
        make_floor_coin(101 + i, "yen_1", 1, -5.5 + i * 1.1, -5.2)
        for i in range(11)
    ]
    # Face strictly South toward center-south ceiling fluorescent fixture & cables,
    # keeping North Boss Monitor, all 4 patrol beacons (z <= 0.4), and Terminal outside view.
    save = fx_stage1_edge(
        playerPose={"x": 0.0, "y": 1.52, "z": 0.6, "yaw": math.pi, "pitch": 0.34},
        floorCoins=south_hidden_coins,
    )
    region = (0.15, 0.12, 0.85, 0.82)
    with ctx.open_app(save_data=save) as app:
        with app.hide_dom_overlays():
            baseline = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(baseline)

            res = app.collect_floor_coin(1)
            assert res.get("ok") is True
            early = app.screenshot_png(canvas_only=True)
            assert_3d_canvas_rendered(early)
            early_gb = _gb_channel_diff(
                baseline, early, pixel_threshold=8, region=region
            )
            assert (
                early_gb["gb_changed_ratio"] >= 0.0015
                and early_gb["gb_max_diff"] >= 40
                and early_gb["gb_mean_abs_diff"] >= 0.20
            ), (
                f"Expected spatial camera-shake shift on G+B channels in South view, got {early_gb}"
            )

            pose = app.get_state()["game"]["playerPose"]
            assert ROOM_WALK_BOUNDS["minX"] <= pose["x"] <= ROOM_WALK_BOUNDS["maxX"]
            assert ROOM_WALK_BOUNDS["minZ"] <= pose["z"] <= ROOM_WALK_BOUNDS["maxZ"]
            assert math.isfinite(pose["yaw"]) and math.isfinite(pose["pitch"])

            t_burst = time.monotonic()
            app.wait_frames(20)
            remaining_ms = max(0, int((0.8 - (time.monotonic() - t_burst)) * 1000))
            if remaining_ms > 0:
                app.page.wait_for_timeout(remaining_ms)
            settled1 = app.screenshot_png(canvas_only=True)
            app.page.wait_for_timeout(200)
            settled2 = app.screenshot_png(canvas_only=True)

            recover_gb = _gb_channel_diff(
                early, settled1, pixel_threshold=8, region=region
            )
            assert (
                recover_gb["gb_changed_ratio"] >= 0.0015
                and recover_gb["gb_max_diff"] >= 40
                and recover_gb["gb_mean_abs_diff"] >= 0.20
            ), (
                f"Expected settled view to recover from early shake displacement, got {recover_gb}"
            )

            settled_gb = _gb_channel_diff(
                settled1, settled2, pixel_threshold=8, region=region
            )
            assert (
                settled_gb["gb_mean_abs_diff"] < 0.2
                and settled_gb["gb_changed_ratio"] < 0.0005
            ), f"G+B channels not steady after shake settle: {settled_gb}"
            settled_diff = images_diff(settled1, settled2, region=region)
            assert settled_diff["mean_abs_diff"] < 2.5, (
                f"Scene did not settle steady after collection burst: {settled_diff}"
            )

            restore_gb = _gb_channel_diff(
                baseline, settled1, pixel_threshold=8, region=region
            )
            assert (
                restore_gb["gb_mean_abs_diff"] < 0.5
                and restore_gb["gb_changed_ratio"] < 0.0005
            ), (
                f"Camera view did not restore to steady baseline pose: {restore_gb}"
            )


# ---------------------------------------------------------------------------
# F05 — Clear Condition & Run Ending (T1-F05-1 .. T1-F05-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F05-1",
    tier=1,
    feature="F05",
    title="debt === 0 alone does NOT end the game",
)
def test_t1_f05_1(ctx: ManagedE2EContext) -> None:
    save = fx_debt_final(floorCoins=_edge_floor_coins())
    with ctx.open_app(save_data=save) as app:
        res = app.collect_floor_coin(1)
        assert res.get("ok") is True

        game = app.get_state()["game"]
        assert game["debt"] == 0
        assert game["debtClearedSeen"] is True
        assert game["endingSeen"] is False

        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=3_000)
        txt = dialog.inner_text()
        assert "借金 1,000万円 完済！！" in txt
        assert "完全勝利" not in txt


@register_test(
    test_id="T1-F05-2",
    tier=1,
    feature="F05",
    title="yakuzaFunds === 0 with debt > 0 does NOT end the game",
)
def test_t1_f05_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        debt=500_000,
        yakuzaFunds=500,
        cash=50_000_000,
        machines=[
            make_machine(
                1,
                coinTier=5,
                betCountLevel=8,
                rouletteLevel=10,
                rouletteSkip=True,
                nextCpuHand="rock",
            )
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True
        game = app.get_state()["game"]
        assert game["yakuzaFunds"] == 0
        assert game["debt"] > 0
        assert game["endingSeen"] is False
        assert "完全勝利" not in app.page.locator("body").inner_text()


@register_test(
    test_id="T1-F05-3",
    tier=1,
    feature="F05",
    title="Reaching debt <= 0 && yakuzaFunds <= 0 triggers Ending modal & fanfare.mp3",
)
def test_t1_f05_3(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_near_victory(), audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()

        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True

        game = app.get_state()["game"]
        assert game["debt"] == 0
        assert game["yakuzaFunds"] == 0
        assert game["endingSeen"] is True

        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=3_000)
        assert "完全勝利！闇金会社 廃業！！" in dialog.inner_text()

        app.wait_until(
            lambda: any(
                "sounds/fanfare.mp3" in ev.get("src", "")
                for ev in app.get_audio_events()
            ),
            timeout_ms=2_000,
            description="sounds/fanfare.mp3 playback on ending",
        )


@register_test(
    test_id="T1-F05-4",
    tier=1,
    feature="F05",
    title="Ending modal displays accurate run summary statistics",
)
def test_t1_f05_4(ctx: ManagedE2EContext) -> None:
    machines = [
        make_machine(
            1,
            coinTier=5,
            betCountLevel=8,
            rouletteLevel=10,
            rouletteSkip=True,
            nextCpuHand="rock",
        ),
        make_machine(2, coinTier=5),
        make_machine(3, coinTier=5),
    ]
    save = make_save(
        debt=0,
        totalRepaid=10_000_000,
        debtClearedSeen=True,
        yakuzaFunds=500,
        elapsedMs=1_865_000,
        totalPickedUpYen=1_234,
        collectionCount=18,
        luckyEventsClaimed=7,
        floorCoins=_parked_floor_coins(),
        machines=machines,
        cash=50_000_000,
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True

        game = app.get_state()["game"]
        assert 1_865_000 <= game["elapsedMs"] <= 1_910_000
        total_sec = int(game["elapsedMs"] // 1000)
        expected_clock = f"{total_sec // 60:02d}分{total_sec % 60:02d}秒"

        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=3_000)
        txt = dialog.inner_text()
        assert expected_clock in txt, f"Expected {expected_clock!r} in {txt!r}"
        assert "3台" in txt
        assert re.search(r"1,234\s*[枚円]", txt), (
            f"Expected picked-up total '1,234枚' or '1,234円' in {txt!r}"
        )
        assert "18回" in txt
        assert "7個" in txt


@register_test(
    test_id="T1-F05-5",
    tier=1,
    feature="F05",
    title="Clear pauses elapsedMs timer & 'このまま眺める' allows free exploration",
)
def test_t1_f05_5(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_near_victory(elapsedMs=120_000)) as app:
        res = app.play_cabinet(1, "paper")
        assert res.get("ok") is True
        frozen_ms = app.get_state()["game"]["elapsedMs"]

        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=3_000)
        explore_btn = dialog.get_by_role(
            "button", name=re.compile(r"このまま眺める|空間を見渡す")
        )
        explore_btn.click()

        app.wait_until(
            lambda: app.get_state()["uiMode"] == "playing",
            timeout_ms=3_000,
            description="return to playing mode from ending modal",
        )
        app.page.wait_for_timeout(1_500)
        after_ms = app.get_state()["game"]["elapsedMs"]
        assert abs(after_ms - frozen_ms) < 150, (
            f"elapsedMs was not paused after clear: {frozen_ms} -> {after_ms}"
        )

        z_before = app.get_state()["game"]["playerPose"]["z"]
        app.hold_key("KeyW", duration_ms=400, min_frames=4)
        z_after = app.get_state()["game"]["playerPose"]["z"]
        assert z_after < z_before - 0.5, (
            f"Expected free WASD exploration after clear, z={z_before} -> {z_after}"
        )


# ---------------------------------------------------------------------------
# F06 — Yen & Duration Formatters (T1-F06-1 .. T1-F06-5)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F06-1",
    tier=1,
    feature="F06",
    title="Sub-10,000円 amounts format with commas and 円",
)
def test_t1_f06_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=9_876,
        debt=1_234,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        txt = app.page.locator("body").inner_text()
        assert "9,876円" in txt
        assert "1,234円" in txt


@register_test(
    test_id="T1-F06-2",
    tier=1,
    feature="F06",
    title="万 tier formats clean exact and remainder values",
)
def test_t1_f06_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=125_400,
        debt=1_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        txt = app.page.locator("body").inner_text()
        assert "12万5,400円" in txt
        assert "100万円" in txt


@register_test(
    test_id="T1-F06-3",
    tier=1,
    feature="F06",
    title="億 tier formats 100億円 and mixed 億/万 values",
)
def test_t1_f06_3(ctx: ManagedE2EContext) -> None:
    save = make_save(yakuzaFunds=1_234_560_000, debt=10_000_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        assert "12億3,456万円" in app.page.locator("body").inner_text()

    with ctx.open_app(save_data=fx_playing()) as app2:
        assert "100億円" in app2.page.locator("body").inner_text()


@register_test(
    test_id="T1-F06-4",
    tier=1,
    feature="F06",
    title="Elapsed clock < 1h formats MM分SS秒 zero-padded",
)
def test_t1_f06_4(ctx: ManagedE2EContext) -> None:
    save = make_save(elapsedMs=65_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        ms1 = app.get_state()["game"]["elapsedMs"]
        assert 65_000 <= ms1 <= 110_000
        sec1 = int(ms1 // 1000)
        hud1 = _hud_clock_text(app)
        matched1 = [s for s in (sec1, sec1 + 1) if _format_mmss(s) in hud1]
        assert matched1, (
            f"Expected {_format_mmss(sec1)} or {_format_mmss(sec1 + 1)} in HUD: {hud1!r}"
        )
        assert not re.search(r"\d+時間", hud1)

        baseline_sec = matched1[-1]
        app.wait_until(
            lambda: int(app.get_state()["game"]["elapsedMs"] // 1000) >= baseline_sec + 1,
            timeout_ms=3_000,
            description="elapsed clock advance by 1 second",
        )
        ms2 = app.get_state()["game"]["elapsedMs"]
        sec2 = int(ms2 // 1000)
        hud2 = _hud_clock_text(app)
        assert any(_format_mmss(s) in hud2 for s in (sec2, sec2 + 1)), (
            f"Expected {_format_mmss(sec2)} or {_format_mmss(sec2 + 1)} in HUD: {hud2!r}"
        )


@register_test(
    test_id="T1-F06-5",
    tier=1,
    feature="F06",
    title="Elapsed clock >= 1h formats H時間MM分SS秒",
)
def test_t1_f06_5(ctx: ManagedE2EContext) -> None:
    save = make_save(elapsedMs=3_665_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        ms = app.get_state()["game"]["elapsedMs"]
        assert 3_665_000 <= ms <= 3_710_000
        sec = int(ms // 1000)
        hud_txt = _hud_clock_text(app)
        candidates = [
            f"{s // 3600}時間{(s % 3600) // 60:02d}分{s % 60:02d}秒"
            for s in (sec, sec + 1)
        ]
        assert any(c in hud_txt for c in candidates), (
            f"Expected one of {candidates} in HUD text {hud_txt!r}"
        )
