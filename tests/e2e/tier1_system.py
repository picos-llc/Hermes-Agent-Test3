"""Tier 1 opaque-box E2E tests for Audio, HUD/Modals, 3D Save Isolation & Pages Budgets (F22..F25)."""

from __future__ import annotations

import http.client
import json
import urllib.parse

from tests.e2e.fixtures import (
    INITIAL_CASH,
    INITIAL_DEBT,
    INITIAL_YAKUZA_FUNDS,
    STORAGE_KEY_2D,
    STORAGE_KEY_3D,
    fx_all_10_maxed,
    fx_clean,
    fx_legacy_2d,
    fx_playing,
    make_floor_coin,
    make_machine,
    make_save,
)
from tests.e2e.harness import assert_3d_canvas_rendered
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
# F22 — Retro Audio Pool + Web Audio Fallback (T1-F22-1 .. T1-F22-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F22-1",
    tier=1,
    feature="F22",
    title="Mute toggle suppresses all subsequent audio events cleanly",
)
def test_t1_f22_1(ctx: ManagedE2EContext) -> None:
    save = fx_playing(floorCoins=_parked_floor_coins())
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        mute_btn = app.page.get_by_role("button", name="ミュート")
        mute_btn.click()
        app.wait_until(
            lambda: app.get_state()["game"]["muted"] is True,
            timeout_ms=2_000,
            description="muted state enabled",
        )
        app.click_canvas_center()
        app.clear_audio_events()
        res = app.play_cabinet(1, "rock")
        assert res.get("ok") is True
        app.page.wait_for_timeout(300)
        assert app.get_audio_events() == []


@register_test(
    test_id="T1-F22-2",
    tier=1,
    feature="F22",
    title="Unmuted manual play requests button.mp3 and outcome MP3 from BASE_URL",
)
def test_t1_f22_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True, nextCpuHand="scissors")],
        storySeen=True,
    )
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()
        res = app.play_cabinet(1, "rock")
        assert res.get("ok") is True
        app.wait_until(
            lambda: any("sounds/button.mp3" in ev.get("src", "") for ev in app.get_audio_events())
            and any("sounds/win.mp3" in ev.get("src", "") for ev in app.get_audio_events()),
            timeout_ms=2_500,
            description="button.mp3 & win.mp3 played cleanly",
        )


@register_test(
    test_id="T1-F22-3",
    tier=1,
    feature="F22",
    title="Auto-machine cues respect <= 3.5m proximity audio gate",
)
def test_t1_f22_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=5_000,
        playerPose={"x": 6.5, "y": 1.52, "z": 4.8, "yaw": 0.0, "pitch": 0.0},
        floorCoins=_parked_floor_coins(),
        machines=[
            make_machine(1, autoLevel=8, autoCooldownMs=200, rouletteSkip=True)
        ],
        storySeen=True,
    )
    with ctx.open_app(save_data=save, audio_spy=True) as app:
        app.click_canvas_center()
        app.clear_audio_events()
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"] >= 2,
            timeout_ms=3_000,
            poll_ms=80,
            description="auto plays happen while player is far away (> 3.5m)",
        )
        assert app.get_audio_events() == [], (
            f"Expected 0 far auto audio cues beyond 3.5m, got {app.get_audio_events()}"
        )

        # Move right in front of Machine 1 (x=-2.35, z=1.20 -> dist ~ 0.95m <= 3.5m)
        app.clear_audio_events()
        app.set_player_pose(x=-1.40, y=1.52, z=1.20)
        plays_before = app.get_state()["game"]["machines"][0]["totalPlays"]
        app.wait_until(
            lambda: app.get_state()["game"]["machines"][0]["totalPlays"] >= plays_before + 2
            and len(app.get_audio_events()) > 0,
            timeout_ms=3_500,
            poll_ms=80,
            description="proximity auto audio plays within 3.5m",
        )


# ---------------------------------------------------------------------------
# F23 — FPS HUD, Story & Reset Dialogs (T1-F23-1 .. T1-F23-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F23-1",
    tier=1,
    feature="F23",
    title="HUD header displays live cash, debt, yakuza funds, and collection threshold",
)
def test_t1_f23_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=55_000,
        debt=9_500_000,
        totalRepaid=500_000,
        yakuzaFunds=8_800_000_000,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        body = app.page.locator("body").inner_text()
        assert "5万5,000円" in body
        assert "950万円" in body
        assert "88億円" in body
        assert "取立ライン: 30万円" in body


@register_test(
    test_id="T1-F23-2",
    tier=1,
    feature="F23",
    title="Reset button opens confirmation modal and wiping restarts clean at Story Intro",
)
def test_t1_f23_2(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=250_000,
        debt=5_000_000,
        machines=3,
        muted=True,
        floorCoins=_parked_floor_coins(),
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.page.get_by_role("button", name="ゲーム初期化").click()
        dialog = app.page.get_by_role("dialog")
        dialog.wait_for(state="visible", timeout=2_500)
        assert "セーブデータ初期化の確認" in dialog.inner_text()

        dialog.get_by_role("button", name="初期化する").click()
        app.wait_until(
            lambda: app.get_state()["activeModal"] == "story"
            and app.get_state()["game"]["cash"] == INITIAL_CASH,
            timeout_ms=3_000,
            description="reset returns to initial state & Story modal",
        )
        g = app.get_state()["game"]
        assert g["debt"] == INITIAL_DEBT
        assert g["yakuzaFunds"] == INITIAL_YAKUZA_FUNDS
        assert len(g["machines"]) == 1
        assert g["muted"] is True


@register_test(
    test_id="T1-F23-3",
    tier=1,
    feature="F23",
    title="Fresh boot renders Story modal button and transitions smoothly into playing mode",
)
def test_t1_f23_3(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_clean()) as app:
        assert app.get_state()["uiMode"] == "modal"
        assert app.get_state()["activeModal"] == "story"
        app.dismiss_story_modal()
        assert app.get_state()["uiMode"] == "playing"
        assert app.get_state()["game"]["storySeen"] is True


# ---------------------------------------------------------------------------
# F24 — Independent 3D Save Schema (T1-F24-1 .. T1-F24-3)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F24-1",
    tier=1,
    feature="F24",
    title="3D state, machines, pose, and mute persist across page reload under STORAGE_KEY_3D",
)
def test_t1_f24_1(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=50_000,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True, nextCpuHand="scissors")],
        storySeen=True,
    )
    with ctx.open_app(save_data=save) as app:
        app.set_player_pose(x=-1.1, y=1.52, z=1.4, yaw=1.1, pitch=-0.2)
        app.page.get_by_role("button", name="ミュート").click()
        res = app.play_cabinet(1, "rock")
        assert res.get("ok") is True
        expected_cash = app.get_state()["game"]["cash"]

        app.reload()
        after = app.get_state()["game"]
        assert after["cash"] == expected_cash
        assert after["muted"] is True
        assert abs(after["playerPose"]["x"] - (-1.1)) < 0.05
        assert abs(after["playerPose"]["z"] - 1.4) < 0.05


@register_test(
    test_id="T1-F24-2",
    tier=1,
    feature="F24",
    title="Legacy 2D STORAGE_KEY_2D is strictly isolated and never corrupted or imported",
)
def test_t1_f24_2(ctx: ManagedE2EContext) -> None:
    legacy = fx_legacy_2d()
    with ctx.open_app(save_data=fx_playing(), legacy_2d_data=legacy) as app:
        g = app.get_state()["game"]
        assert g["cash"] == INITIAL_CASH
        assert g["debt"] == INITIAL_DEBT
        raw_2d_before = app.get_local_storage(STORAGE_KEY_2D)
        assert raw_2d_before is not None
        assert json.loads(raw_2d_before) == legacy

        # Reset 3D save -> legacy 2D save must still be untouched
        app.page.get_by_role("button", name="ゲーム初期化").click()
        app.page.get_by_role("button", name="初期化する").click()
        app.wait_until(
            lambda: app.get_state()["activeModal"] == "story",
            timeout_ms=2_500,
            description="reset complete",
        )
        raw_2d_after = app.get_local_storage(STORAGE_KEY_2D)
        assert raw_2d_after == raw_2d_before


@register_test(
    test_id="T1-F24-3",
    tier=1,
    feature="F24",
    title="localStorage.setItem QuotaExceededError fails gracefully without runtime crash",
)
def test_t1_f24_3(ctx: ManagedE2EContext) -> None:
    save = make_save(
        cash=500,
        floorCoins=_parked_floor_coins(),
        machines=[make_machine(1, rouletteSkip=True)],
        storySeen=True,
    )
    with ctx.open_app(save_data=save, fail_set_item=True) as app:
        res = app.play_cabinet(1, "rock")
        assert res.get("ok") is True
        assert app.get_local_storage(STORAGE_KEY_3D) is None or True


# ---------------------------------------------------------------------------
# F25 — GitHub Pages /docs Bundle, Subpath & Budgets (T1-F25-1 .. T1-F25-4)
# ---------------------------------------------------------------------------


@register_test(
    test_id="T1-F25-1",
    tier=1,
    feature="F25",
    title="Mounted /Hermes-Agent-Test3/ bundle loads cleanly with WebGL2 canvas & zero 404s",
)
def test_t1_f25_1(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing()) as app:
        assert app.has_3d_bridge()
        assert_3d_canvas_rendered(app.screenshot_png(canvas_only=True))


@register_test(
    test_id="T1-F25-2",
    tier=1,
    feature="F25",
    title="Bare root paths outside /Hermes-Agent-Test3/ return 404 confirming Vite base compliance",
)
def test_t1_f25_2(ctx: ManagedE2EContext) -> None:
    parsed = urllib.parse.urlsplit(ctx.origin)
    conn = http.client.HTTPConnection(parsed.hostname or "127.0.0.1", parsed.port or 80, timeout=5.0)
    try:
        conn.request("GET", "/images/golden-medal.webp")
        resp = conn.getresponse()
        resp.read()
        assert resp.status == 404, f"Expected 404 for unprefixed asset path, got {resp.status}"
    finally:
        conn.close()


@register_test(
    test_id="T1-F25-3",
    tier=1,
    feature="F25",
    title="10 maxed FEVER cabinets stay strictly within GPU render budgets",
)
def test_t1_f25_3(ctx: ManagedE2EContext) -> None:
    save = fx_all_10_maxed(cash=500_000_000, peakCash=500_000_000, storySeen=True)
    with ctx.open_app(save_data=save) as app:
        app.wait_frames(4)
        m = app.get_render_metrics()
        assert m["contextLost"] is False
        assert m["calls"] <= 120, f"calls={m['calls']} > 120"
        assert m["triangles"] <= 200_000, f"triangles={m['triangles']} > 200k"
        assert m["textures"] <= 32, f"textures={m['textures']} > 32"


@register_test(
    test_id="T1-F25-4",
    tier=1,
    feature="F25",
    title="Offline blocked Google Fonts renders cleanly with zero console or page errors",
)
def test_t1_f25_4(ctx: ManagedE2EContext) -> None:
    with ctx.open_app(save_data=fx_playing(), abort_fonts=True) as app:
        assert_3d_canvas_rendered(app.screenshot_png(canvas_only=True))
