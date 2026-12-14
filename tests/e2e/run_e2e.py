"""CLI runner and live infrastructure smoke suite for tests/e2e."""

from __future__ import annotations

import argparse
import http.client
import json
import sys
import time
import traceback
import urllib.parse
from collections import Counter
from pathlib import Path
from typing import Any, Optional

# Ensure repository root is importable regardless of current working directory.
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tests.e2e.fixtures import (  # noqa: E402
    ALL_IMAGE_FILES,
    ALL_SOUND_FILES,
    CABINET_SLOTS,
    ROULETTE_BASE_BOOSTS,
    ROULETTE_SPECS,
    ROULETTE_WEDGES,
    STORAGE_KEY_2D,
    STORAGE_KEY_3D,
    cabinet_button_world_pos,
    fx_all_10_maxed,
    fx_debt_cleared,
    fx_debt_final,
    fx_legacy_2d,
    fx_lucky_autocatch,
    fx_lucky_manual,
    fx_near_victory,
    fx_playing,
    fx_stage1_edge,
    fx_stage2_edge,
    fx_stage3_edge,
    fx_stage4_edge,
    make_play_result,
)
from tests.e2e.harness import (  # noqa: E402
    AppHandle,
    BrowserSession,
    E2EContext,
    assert_non_blank_render,
    decode_png_rgb,
    image_stats,
)
from tests.e2e.registry import (  # noqa: E402
    VALID_FEATURES,
    TestCaseSpec,
    discover_tests,
    filter_tests,
    normalize_feature_code,
)
from tests.e2e.server import MOUNT_BARE, MOUNT_PREFIX, MountedDocsServer  # noqa: E402


class ManagedE2EContext(E2EContext):
    """E2EContext tracking opened handles so every test enforces clean teardown."""

    def __init__(self, session: BrowserSession, base_url: str, origin: str) -> None:
        super().__init__(session=session, base_url=base_url, origin=origin)
        self._handles: list[AppHandle] = []

    def open_app(self, **kwargs: Any) -> AppHandle:
        handle = super().open_app(**kwargs)
        self._handles.append(handle)
        return handle

    def close_all(self, *, assert_clean: bool = True) -> None:
        clean_failure: Optional[BaseException] = None
        while self._handles:
            h = self._handles.pop()
            try:
                if assert_clean and not h._closed and h._auto_assert_clean:
                    h.assert_clean(check_3d_bridge=h._require_3d_bridge)
            except BaseException as exc:
                if clean_failure is None:
                    clean_failure = exc
            finally:
                h.close()
        if clean_failure is not None:
            raise clean_failure

    def __enter__(self) -> "ManagedE2EContext":
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.close_all(assert_clean=(exc_type is None))


def _http_get_raw(host: str, port: int, path: str) -> tuple[int, dict[str, str], bytes]:
    conn = http.client.HTTPConnection(host, port, timeout=5.0)
    try:
        conn.request("GET", path)
        resp = conn.getresponse()
        body = resp.read()
        headers = {k.lower(): v for k, v in resp.getheaders()}
        return (resp.status, headers, body)
    finally:
        conn.close()


def _verify_fixtures_smoke() -> dict[str, Any]:
    assert len(ROULETTE_WEDGES) == 12, f"Expected 12 wedges, got {len(ROULETTE_WEDGES)}"
    assert len(ROULETTE_SPECS) == 11, f"Expected 11 roulette specs, got {len(ROULETTE_SPECS)}"
    assert len(ROULETTE_BASE_BOOSTS) == 11
    for spec in ROULETTE_SPECS:
        w = spec["weights"]
        assert len(w) == 12, f"Lv{spec['level']} weights length != 12"
        assert sum(w) == 1000, f"Lv{spec['level']} weights sum={sum(w)} != 1000"
    assert len(CABINET_SLOTS) == 10
    for slot_id in range(1, 11):
        for hand in ("rock", "scissors", "paper"):
            wx, wy, wz = cabinet_button_world_pos(slot_id, hand)
            assert all(isinstance(v, float) for v in (wx, wy, wz))

    presets = {
        "fx_playing": fx_playing(),
        "fx_stage1_edge": fx_stage1_edge(),
        "fx_stage2_edge": fx_stage2_edge(),
        "fx_stage3_edge": fx_stage3_edge(),
        "fx_stage4_edge": fx_stage4_edge(),
        "fx_debt_final": fx_debt_final(),
        "fx_debt_cleared": fx_debt_cleared(),
        "fx_near_victory": fx_near_victory(),
        "fx_all_10_maxed": fx_all_10_maxed(),
        "fx_lucky_manual": fx_lucky_manual(),
        "fx_lucky_autocatch": fx_lucky_autocatch(),
        "fx_legacy_2d": fx_legacy_2d(),
    }
    assert len(presets["fx_playing"]["floorCoins"]) == 8
    assert len(presets["fx_all_10_maxed"]["machines"]) == 10
    assert presets["fx_debt_final"]["cash"] == 1_999_999
    assert presets["fx_debt_final"]["peakCash"] == 2_000_000
    assert presets["fx_debt_final"]["totalRepaid"] == 9_960_000
    assert presets["fx_lucky_manual"]["luckyEvent"] is not None
    assert presets["fx_lucky_autocatch"]["luckyAutoCatchLevel"] == 1
    assert presets["fx_legacy_2d"]["legacy"] is True
    for out in ("win", "draw", "lose"):
        pr = make_play_result(outcome=out)
        assert pr["outcome"] == out
        assert (pr["rouletteIndex"] >= 0) if out == "win" else (pr["rouletteIndex"] == -1)
    return {"presets_verified": len(presets), "roulette_levels_verified": len(ROULETTE_SPECS)}


def _verify_server_smoke(server: MountedDocsServer) -> dict[str, Any]:
    parsed = urllib.parse.urlsplit(server.base_url)
    host = parsed.hostname or "127.0.0.1"
    port = server.port

    # 1. Mounted root -> 200 text/html
    status, headers, body = _http_get_raw(host, port, MOUNT_PREFIX)
    assert status == 200, f"GET {MOUNT_PREFIX} expected 200, got {status}"
    assert "text/html" in headers.get("content-type", ""), f"Unexpected HTML mime: {headers}"
    assert len(body) > 100, "docs/index.html body unexpectedly small"

    # 2. Bare /Hermes-Agent-Test3 -> 301 redirect to /Hermes-Agent-Test3/
    status, headers, _ = _http_get_raw(host, port, MOUNT_BARE)
    assert status == 301, f"GET {MOUNT_BARE} expected 301, got {status}"
    assert headers.get("location") == MOUNT_PREFIX, f"Unexpected Location: {headers.get('location')}"

    # 3. Paths outside mount prefix & traversal attempts -> 404
    for bad_path in (
        "/",
        "/index.html",
        "/images/yakuza-boss.webp",
        "/assets/index.js",
        "/sounds/coin.mp3",
        f"{MOUNT_PREFIX}../package.json",
        f"{MOUNT_PREFIX}%2e%2e/package.json",
        f"{MOUNT_PREFIX}..%2fREADME.md",
    ):
        st, _, _ = _http_get_raw(host, port, bad_path)
        assert st == 404, f"Expected 404 for {bad_path!r}, got {st}"

    # 4. Verify static images and sounds MIME types under MOUNT_PREFIX
    for img in ALL_IMAGE_FILES:
        st, hdrs, data = _http_get_raw(host, port, f"{MOUNT_PREFIX}images/{img}")
        assert st == 200, f"Missing image {img}: HTTP {st}"
        assert hdrs.get("content-type", "").startswith("image/webp"), f"Bad mime for {img}: {hdrs}"
        assert len(data) > 500
    for snd in ALL_SOUND_FILES:
        st, hdrs, data = _http_get_raw(host, port, f"{MOUNT_PREFIX}sounds/{snd}")
        assert st == 200, f"Missing sound {snd}: HTTP {st}"
        assert hdrs.get("content-type", "").startswith("audio/mpeg"), f"Bad mime for {snd}: {hdrs}"
        assert len(data) > 500

    return {
        "mount_prefix": server.mount_prefix,
        "images_checked": len(ALL_IMAGE_FILES),
        "sounds_checked": len(ALL_SOUND_FILES),
    }


def run_smoke(docs_dir: Path, *, headed: bool = False) -> dict[str, Any]:
    """Run live end-to-end infrastructure smoke checks against served docs/."""
    t0 = time.monotonic()
    results: dict[str, Any] = {"mode": "smoke", "docs_dir": str(docs_dir), "checks": {}}

    results["checks"]["fixtures"] = _verify_fixtures_smoke()

    with MountedDocsServer(docs_dir) as server:
        results["checks"]["http_server"] = _verify_server_smoke(server)

        with BrowserSession(headed=headed, relaunch_every=100) as session:
            # Check 1: Live load + WebGL2 SwiftShader + PNG Pillow-vs-pure parity
            with session.open_app(
                base_url=server.base_url,
                local_origin=server.origin,
                require_3d_bridge=False,
            ) as app:
                app.assert_clean(check_3d_bridge=False)

                webgl_info = app.page.evaluate(
                    """() => {
                      const c = document.createElement('canvas');
                      c.width = 64;
                      c.height = 64;
                      const gl = c.getContext('webgl2');
                      if (!gl) return { ok: false };
                      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
                      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
                      const version = gl.getParameter(gl.VERSION);
                      gl.clearColor(0.2, 0.4, 0.6, 1.0);
                      gl.clear(gl.COLOR_BUFFER_BIT);
                      return { ok: true, version, renderer, lost: gl.isContextLost() };
                    }"""
                )
                assert webgl_info.get("ok") is True, f"WebGL2 unavailable: {webgl_info}"
                assert webgl_info.get("lost") is False, f"WebGL2 context lost: {webgl_info}"

                has_bridge = app.has_3d_bridge()
                if has_bridge:
                    app.wait_for_3d_ready()
                png_bytes = app.screenshot_png()
                pil_decoded = decode_png_rgb(png_bytes, force_pure=False)
                pure_decoded = decode_png_rgb(png_bytes, force_pure=True)
                assert pil_decoded == pure_decoded, (
                    "Pure-Python PNG decoder output does not match Pillow byte-for-byte!"
                )
                stats = assert_non_blank_render(png_bytes, center_3d=has_bridge)
                img_stats = image_stats(*pil_decoded)
                assert img_stats["pixel_count"] == stats["pixel_count"]

                bridge_summary: dict[str, Any] = {"present": has_bridge}
                if has_bridge:
                    state = app.get_state()
                    metrics = app.get_render_metrics()
                    interactables = app.get_interactables()
                    assert metrics["contextLost"] is False
                    assert metrics["calls"] > 0 and metrics["triangles"] > 0
                    assert state["uiMode"] == "modal", f"Expected Story modal on fresh boot, got {state['uiMode']!r}"
                    assert state.get("activeModal") == "story", f"Expected activeModal='story', got {state.get('activeModal')!r}"

                    # Verify openTerminal() cannot bypass an active Story modal
                    app.open_terminal()
                    assert app.get_state()["uiMode"] == "modal", (
                        "openTerminal() unexpectedly bypassed an open Story modal!"
                    )

                    # Dismiss Story modal via real DOM button click -> enter playing mode
                    app.dismiss_story_modal()
                    playing_state = app.get_state()
                    assert playing_state["uiMode"] == "playing"
                    assert playing_state["game"]["storySeen"] is True

                    app.set_player_pose(x=0.0, y=1.52, z=4.5, yaw=0.0, pitch=-0.05)
                    app.open_terminal()
                    assert app.get_state()["uiMode"] == "terminal", "openTerminal failed"
                    app.close_terminal()
                    assert app.get_state()["uiMode"] == "playing", "closeTerminal failed"

                    canvas_png = app.screenshot_png(canvas_only=True)
                    assert_non_blank_render(canvas_png)
                    app.assert_clean(check_3d_bridge=True, check_deprecations=True)
                    bridge_summary.update(
                        {
                            "initial_uiMode": state.get("uiMode"),
                            "uiMode": app.get_state().get("uiMode"),
                            "metrics": metrics,
                            "cabinet_count": len(interactables.get("cabinets", [])),
                        }
                    )
                else:
                    dom_root_id = app.page.evaluate(
                        "() => document.querySelector('#root') ? 'root' : (document.querySelector('#app') ? 'app' : 'none')"
                    )
                    bridge_summary["dom_mount"] = dom_root_id
                    bridge_summary["note"] = (
                        "docs/ is pre-M4 2D bundle (window.__JANKEN_3D__ absent); "
                        "server, WebGL2 SwiftShader, PNG parity, reload guard, and audio spy verified."
                    )

                results["checks"]["browser_webgl2_and_png"] = {
                    "webgl2": webgl_info,
                    "png_size": [pil_decoded[0], pil_decoded[1]],
                    "png_pillow_pure_parity": True,
                    "luma_std": round(stats["luma_std"], 3),
                    "non_bg_ratio": round(stats["non_bg_ratio"], 4),
                    "bridge": bridge_summary,
                }

            # Check 2: sessionStorage-guarded seeding & reload preservation + Terminal + AudioSpy
            seeded_fx = fx_playing(cash=12_345, storySeen=True)
            legacy_fx = fx_legacy_2d(cash=888_888)
            with session.open_app(
                base_url=server.base_url,
                local_origin=server.origin,
                save_data=seeded_fx,
                legacy_2d_data=legacy_fx,
                audio_spy=True,
                require_3d_bridge=False,
            ) as seeded_app:
                raw_3d = seeded_app.get_local_storage(STORAGE_KEY_3D)
                raw_2d = seeded_app.get_local_storage(STORAGE_KEY_2D)
                assert raw_3d is not None and json.loads(raw_3d)["cash"] == 12_345
                assert raw_2d is not None and json.loads(raw_2d)["cash"] == 888_888

                if seeded_app.has_3d_bridge():
                    seeded_app.wait_for_3d_ready()
                    assert seeded_app.get_state()["uiMode"] == "playing"
                    assert seeded_app.get_state()["game"]["cash"] == 12_345
                    seeded_app.open_terminal()
                    assert seeded_app.get_state()["uiMode"] == "terminal", "openTerminal failed in fx_playing"
                    seeded_app.close_terminal()
                    assert seeded_app.get_state()["uiMode"] == "playing", "closeTerminal failed in fx_playing"
                    res = seeded_app.collect_floor_coin(1)
                    assert res.get("ok") is True, f"collectFloorCoin(1) failed: {res}"
                    seeded_app.reload(require_3d_bridge=True)
                    assert seeded_app.get_state()["game"]["cash"] == 12_346, (
                        "sessionStorage guard failed or state lost across reload!"
                    )
                    raw_3d_after = seeded_app.get_local_storage(STORAGE_KEY_3D)
                    assert raw_3d_after is not None and json.loads(raw_3d_after)["cash"] == 12_346
                else:
                    seeded_app.page.evaluate(
                        """(key) => {
                          const d = JSON.parse(window.localStorage.getItem(key));
                          d.cash = 77777;
                          window.localStorage.setItem(key, JSON.stringify(d));
                        }""",
                        STORAGE_KEY_3D,
                    )
                    seeded_app.reload(require_3d_bridge=False)
                    raw_3d_after = seeded_app.get_local_storage(STORAGE_KEY_3D)
                    assert raw_3d_after is not None and json.loads(raw_3d_after)["cash"] == 77_777, (
                        "sessionStorage guard failed: reload overwrote mutated localStorage!"
                    )

                raw_2d_after = seeded_app.get_local_storage(STORAGE_KEY_2D)
                assert raw_2d_after is not None and json.loads(raw_2d_after)["cash"] == 888_888

                # Exercise audio spy init script against real Audio + AudioContext + setValueAtTime
                seeded_app.page.evaluate(
                    """(soundUrl) => {
                      const a = new Audio(soundUrl);
                      const clone = a.cloneNode(true);
                      Promise.resolve(clone.play()).catch(() => {});
                      const Ctx = window.AudioContext || window.webkitAudioContext;
                      if (Ctx) {
                        const ctx = new Ctx();
                        const osc = ctx.createOscillator();
                        osc.frequency.setValueAtTime(880, ctx.currentTime);
                        osc.start();
                        osc.stop();
                        ctx.close().catch(() => {});
                      }
                    }""",
                    f"{server.base_url}sounds/coin.mp3",
                )
                seeded_app.page.wait_for_timeout(150)
                audio_events = seeded_app.get_audio_events()
                kinds = {ev["kind"] for ev in audio_events}
                assert "audio_new" in kinds and "media_play" in kinds, f"Audio spy missed media play: {audio_events}"
                assert "webaudio_oscillator" in kinds and "webaudio_start" in kinds, (
                    f"Audio spy missed Web Audio oscillator: {audio_events}"
                )
                assert "webaudio_set_frequency" in kinds, (
                    f"Audio spy missed AudioParam.setValueAtTime frequency: {audio_events}"
                )
                start_freqs = [ev.get("frequency") for ev in audio_events if ev["kind"] == "webaudio_start"]
                assert 880 in start_freqs, f"Expected scheduled 880Hz in webaudio_start, got {start_freqs}"
                seeded_app.assert_clean(check_3d_bridge=seeded_app.has_3d_bridge(), check_deprecations=True)

            # Check 3: Fresh context isolation (no leftover localStorage) + abort_fonts
            with session.open_app(
                base_url=server.base_url,
                local_origin=server.origin,
                abort_fonts=True,
                auto_goto=False,
                require_3d_bridge=False,
            ) as clean_app:
                clean_app.context.add_init_script(
                    f"""(() => {{
                      window.__E2E_INITIAL_LS__ = {{
                        k3d: window.localStorage.getItem({json.dumps(STORAGE_KEY_3D)}),
                        k2d: window.localStorage.getItem({json.dumps(STORAGE_KEY_2D)}),
                      }};
                    }})();"""
                )
                clean_app.goto_app(require_3d_bridge=False)
                init_ls = clean_app.page.evaluate("() => window.__E2E_INITIAL_LS__")
                assert init_ls["k3d"] is None and init_ls["k2d"] is None, (
                    f"Fresh BrowserContext leaked localStorage before app boot: {init_ls}"
                )
                assert clean_app.get_local_storage(STORAGE_KEY_2D) is None, (
                    "Fresh BrowserContext leaked STORAGE_KEY_2D!"
                )
                if clean_app.has_3d_bridge():
                    clean_state = clean_app.get_state()
                    assert clean_state["game"]["cash"] == 10, (
                        f"Expected fresh initial cash=10, got {clean_state['game']['cash']}"
                    )
                    assert clean_state["game"]["storySeen"] is False
                clean_app.assert_clean(check_3d_bridge=False, check_deprecations=True)

            results["checks"]["session_guard_and_audio_spy"] = {
                "reload_mutation_preserved": True,
                "context_isolated": True,
                "audio_spy_verified": True,
                "abort_fonts_clean": True,
                "browser_launches": session.launches,
                "chromium_channel": session.active_channel or "default",
            }

    results["elapsed_ms"] = round((time.monotonic() - t0) * 1000.0, 2)
    results["status"] = "passed"
    return results


def _print_list(specs: list[TestCaseSpec]) -> None:
    print(f"Discovered E2E tests: {len(specs)}")
    if not specs:
        print("  (No tier1_*.py .. tier4_*.py test modules registered yet.)")
        return

    by_tier = Counter(s.tier for s in specs)
    print("Per-tier counts:")
    for t in (1, 2, 3, 4):
        print(f"  Tier {t}: {by_tier.get(t, 0)}")

    by_feature: dict[str, int] = {f: 0 for f in VALID_FEATURES}
    for s in specs:
        for cf in s.covered_features:
            if cf in by_feature:
                by_feature[cf] += 1
    print("Per-feature coverage (direct + cross-feature):")
    print("  " + " ".join(f"{f}:{by_feature[f]}" for f in VALID_FEATURES))
    print("-" * 88)
    for s in specs:
        cov = ",".join(s.covered_features)
        print(f"  {s.test_id:10s}  T{s.tier}  {s.feature:5s} [{cov}]  {s.title}  ({s.module_name})")


def run_suite(
    specs: list[TestCaseSpec],
    *,
    docs_dir: Path,
    headed: bool = False,
) -> dict[str, Any]:
    t0 = time.monotonic()
    records: list[dict[str, Any]] = []
    passed = 0
    failed = 0

    with MountedDocsServer(docs_dir) as server:
        with BrowserSession(headed=headed, relaunch_every=100) as session:
            total = len(specs)
            for idx, spec in enumerate(specs, start=1):
                ctx = ManagedE2EContext(
                    session=session,
                    base_url=server.base_url,
                    origin=server.origin,
                )
                test_t0 = time.monotonic()
                status = "passed"
                err_msg: Optional[str] = None
                tb_str: Optional[str] = None
                try:
                    spec.fn(ctx)
                    ctx.close_all(assert_clean=True)
                    passed += 1
                except BaseException as exc:
                    if isinstance(exc, KeyboardInterrupt):
                        raise
                    status = "failed"
                    failed += 1
                    err_msg = f"{type(exc).__name__}: {exc}"
                    tb_str = traceback.format_exc()
                finally:
                    ctx.close_all(assert_clean=False)

                dur_ms = round((time.monotonic() - test_t0) * 1000.0, 2)
                records.append(
                    {
                        "test_id": spec.test_id,
                        "tier": spec.tier,
                        "feature": spec.feature,
                        "covered_features": list(spec.covered_features),
                        "title": spec.title,
                        "module": spec.module_name,
                        "status": status,
                        "duration_ms": dur_ms,
                        "error": err_msg,
                        "traceback": tb_str,
                    }
                )
                marker = "PASS" if status == "passed" else "FAIL"
                print(f"[{idx}/{total}] {marker} {spec.test_id} ({dur_ms:.1f}ms) - {spec.title}")
                if err_msg:
                    print(f"    -> {err_msg}")

    total_ms = round((time.monotonic() - t0) * 1000.0, 2)
    return {
        "mode": "suite",
        "docs_dir": str(docs_dir),
        "total": len(specs),
        "passed": passed,
        "failed": failed,
        "elapsed_ms": total_ms,
        "status": "passed" if failed == 0 else "failed",
        "tests": records,
    }


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Opaque-box Playwright WebGL 2.0 E2E runner for ジャンケンマン 闇金逆襲エディション 3D",
    )
    parser.add_argument("--list", action="store_true", help="List discovered E2E tests and counts")
    parser.add_argument("--smoke", action="store_true", help="Run live E2E infrastructure smoke checks")
    parser.add_argument(
        "--tier",
        choices=("1", "2", "3", "4", "all"),
        default=None,
        help="Run tests for a specific tier (1..4) or all tiers",
    )
    parser.add_argument(
        "--feature",
        nargs="+",
        default=None,
        help="Filter tests by feature code(s) F01..F25",
    )
    parser.add_argument(
        "--test-id",
        nargs="+",
        default=None,
        help="Filter tests by exact test ID(s)",
    )
    parser.add_argument("--headed", action="store_true", help="Run Chromium in headed mode")
    parser.add_argument(
        "--json-report",
        type=Path,
        default=None,
        help="Write structured JSON execution report to path",
    )
    parser.add_argument(
        "--docs-dir",
        type=Path,
        default=REPO_ROOT / "docs",
        help="Path to built static docs directory (default: <repo>/docs)",
    )
    return parser


def _write_json_report(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)

    # Validate feature filter early if provided
    normalized_features: Optional[list[str]] = None
    if args.feature:
        normalized_features = [normalize_feature_code(f) for f in args.feature]

    all_specs = discover_tests()
    tier_int: Optional[int] = None
    if args.tier is not None and args.tier != "all":
        tier_int = int(args.tier)

    filtered_specs = filter_tests(
        all_specs,
        tier=tier_int,
        features=normalized_features,
        test_ids=args.test_id,
    )

    if args.list:
        _print_list(filtered_specs)
        if args.json_report is not None:
            _write_json_report(
                args.json_report,
                {
                    "mode": "list",
                    "total": len(filtered_specs),
                    "tests": [
                        {
                            "test_id": s.test_id,
                            "tier": s.tier,
                            "feature": s.feature,
                            "covered_features": list(s.covered_features),
                            "title": s.title,
                            "module": s.module_name,
                        }
                        for s in filtered_specs
                    ],
                },
            )
        return 0

    if args.smoke:
        report = run_smoke(args.docs_dir.resolve(), headed=args.headed)
        print(json.dumps(report, indent=2, ensure_ascii=False))
        if args.json_report is not None:
            _write_json_report(args.json_report, report)
        return 0

    if args.tier is None and not args.feature and not args.test_id:
        parser.print_help()
        return 2

    if not filtered_specs:
        print(
            "ERROR: 0 E2E tests matched the requested selection "
            f"(tier={args.tier}, feature={normalized_features}, test_id={args.test_id}).",
            file=sys.stderr,
        )
        return 1

    report = run_suite(
        filtered_specs,
        docs_dir=args.docs_dir.resolve(),
        headed=args.headed,
    )
    print(
        f"\nSummary: {report['passed']}/{report['total']} passed, "
        f"{report['failed']} failed in {report['elapsed_ms']:.1f}ms"
    )
    if args.json_report is not None:
        _write_json_report(args.json_report, report)
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
