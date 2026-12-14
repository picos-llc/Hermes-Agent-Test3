"""Authoritative constants, save builders, and named presets for opaque-box E2E tests."""

from __future__ import annotations

import copy
import math
from typing import Any, Mapping, Optional, Sequence

STORAGE_KEY_3D = "jankenman_yakuza_3d_save_v1"
STORAGE_KEY_2D = "jankenman_yakuza_revenge_save_v1"

INITIAL_CASH = 10
INITIAL_DEBT = 10_000_000
INITIAL_YAKUZA_FUNDS = 10_000_000_000
MAX_MACHINES = 10

# Fixed 12-wedge outer roulette values clockwise from 12 o'clock (idx=0)
ROULETTE_WEDGES: list[int] = [50, 1, 2, 7, 4, 2, 16, 1, 2, 7, 4, 2]

ROULETTE_BASE_BOOSTS: list[float] = [
    1.0,
    1.0,
    1.0,
    1.05,
    1.15,
    1.25,
    1.4,
    1.6,
    1.85,
    2.15,
    2.5,
]

ROULETTE_COSTS: list[int] = [
    0,
    25,
    180,
    1_200,
    9_000,
    75_000,
    600_000,
    4_500_000,
    30_000_000,
    180_000_000,
    1_000_000_000,
]

ROULETTE_WEIGHTS: list[list[int]] = [
    [2, 290, 82, 13, 28, 82, 8, 290, 82, 13, 28, 82],        # Lv0
    [10, 184, 93, 40, 68, 93, 34, 184, 93, 40, 68, 93],     # Lv1
    [30, 120, 85, 65, 90, 85, 80, 120, 85, 65, 90, 85],     # Lv2
    [55, 75, 70, 90, 105, 70, 125, 75, 70, 90, 105, 70],    # Lv3
    [80, 50, 58, 104, 105, 58, 170, 50, 58, 104, 105, 58],  # Lv4
    [120, 35, 48, 109, 100, 48, 200, 35, 48, 109, 100, 48], # Lv5
    [150, 25, 38, 114, 95, 38, 230, 25, 38, 114, 95, 38],   # Lv6
    [180, 20, 30, 120, 85, 30, 250, 20, 30, 120, 85, 30],   # Lv7
    [220, 15, 23, 119, 75, 23, 270, 15, 23, 119, 75, 23],   # Lv8
    [260, 10, 18, 119, 65, 18, 280, 10, 18, 119, 65, 18],   # Lv9
    [300, 8, 14, 109, 55, 14, 300, 8, 14, 109, 55, 14],     # Lv10
]

ROULETTE_SPECS: list[dict[str, Any]] = [
    {"level": idx, "cost": ROULETTE_COSTS[idx], "weights": list(ROULETTE_WEIGHTS[idx]), "baseBoost": ROULETTE_BASE_BOOSTS[idx]}
    for idx in range(len(ROULETTE_COSTS))
]

COIN_TIERS: list[int] = [1, 5, 10, 50, 100, 500]
COIN_TIER_COSTS: list[int] = [0, 120, 1_200, 25_000, 400_000, 12_000_000]
COIN_TIER_LABELS: list[str] = ["1円玉", "5円玉", "10円玉", "50円玉", "100円玉", "500円玉"]

BET_COUNTS: list[int] = [1, 2, 3, 5, 10, 20, 30, 50, 100]
BET_COUNT_COSTS: list[int] = [0, 80, 500, 3_500, 25_000, 200_000, 1_500_000, 10_000_000, 60_000_000]

AUTO_INTERVALS_MS: list[Optional[int]] = [None, 4000, 2800, 2000, 1400, 1000, 700, 500, 380]
AUTO_COSTS: list[int] = [0, 150, 1_200, 8_000, 60_000, 450_000, 3_500_000, 20_000_000, 120_000_000]

COMBO_COSTS: list[int] = [0, 500, 5_000, 50_000, 600_000, 8_000_000, 100_000_000]

SENSOR_COSTS: list[int] = [0, 150, 3_000, 60_000, 1_500_000]
SENSOR_SPECS: list[dict[str, Any]] = [
    {"accuracy": 0, "mode": None, "label": "未搭載"},
    {"accuracy": 65, "mode": "exclude", "label": "消去法 (65%)"},
    {"accuracy": 80, "mode": "predict", "label": "予測 (80%)"},
    {"accuracy": 92, "mode": "predict", "label": "先読み (92%)"},
    {"accuracy": 100, "mode": "predict", "label": "完全先読み (100%)"},
]

AUTO_SENSOR_SYNC_COST = 30_000_000
ROULETTE_SKIP_COST = 50_000

FEVER_DURATION_MS = 10_000
ALL_FEVER_DURATION_MS = 15_000
FEVER_WIN_MULTIPLIER = 2

LUCKY_EVENT_DURATION_MS = 10_000
LUCKY_INITIAL_SPAWN_MS = 40_000
LUCKY_SPAWN_MIN_MS = 45_000
LUCKY_SPAWN_MAX_MS = 85_000
LUCKY_AUTO_CATCH_COST = 15_000_000
LUCKY_AUTO_CATCH_DELAY_MS = 900

MACHINE_PURCHASE_COSTS: list[int] = [
    0,
    5_000,
    80_000,
    1_000_000,
    10_000_000,
    50_000_000,
    130_000_000,
    300_000_000,
    650_000_000,
    1_200_000_000,
]

COLLECTION_STAGES: list[dict[str, Any]] = [
    {"maxRepaid": 500_000, "threshold": 100_000, "collect": 100_000},
    {"maxRepaid": 2_000_000, "threshold": 300_000, "collect": 250_000},
    {"maxRepaid": 5_000_000, "threshold": 800_000, "collect": 650_000},
    {"maxRepaid": float("inf"), "threshold": 2_000_000, "collect": 1_500_000},
]

HANDS: tuple[str, str, str] = ("rock", "scissors", "paper")
OUTCOMES: tuple[str, str, str] = ("win", "draw", "lose")
COUNTER_HAND: dict[str, str] = {
    "rock": "paper",
    "scissors": "rock",
    "paper": "scissors",
}
LOSING_HAND: dict[str, str] = {
    "rock": "scissors",
    "scissors": "paper",
    "paper": "rock",
}
HAND_HOTKEY: dict[str, str] = {
    "rock": "Digit1",
    "scissors": "Digit2",
    "paper": "Digit3",
}

ROOM_DIMENSIONS: dict[str, float] = {
    "width": 16.0,
    "depth": 12.0,
    "height": 4.0,
}

ROOM_WALK_BOUNDS: dict[str, float] = {
    "minX": -7.45,
    "maxX": 7.45,
    "minZ": -5.45,
    "maxZ": 5.45,
    "eyeHeight": 1.52,
    "minPitch": -1.45,
    "maxPitch": 1.45,
    "playerRadius": 0.36,
}

DEFAULT_PLAYER_POSE: dict[str, float] = {
    "x": 0.0,
    "y": 1.52,
    "z": 5.2,
    "yaw": 0.0,
    "pitch": -0.06,
}

PILLAR_OBSTACLE_BOXES: list[dict[str, float]] = [
    {"minX": -5.1, "maxX": -4.5, "minZ": 2.3, "maxZ": 2.9},
    {"minX": 4.5, "maxX": 5.1, "minZ": 2.3, "maxZ": 2.9},
    {"minX": -5.1, "maxX": -4.5, "minZ": -3.5, "maxZ": -2.9},
    {"minX": 4.5, "maxX": 5.1, "minZ": -3.5, "maxZ": -2.9},
]

TERMINAL_OBSTACLE_BOX: dict[str, float] = {
    "minX": 1.55,
    "maxX": 2.7,
    "minZ": 2.25,
    "maxZ": 3.3,
}

AISLE_Z_POSITIONS: list[float] = [1.2, -0.05, -1.3, -2.55, -3.8]

CABINET_SLOTS: list[dict[str, float | int]] = [
    *[
        {
            "id": idx + 1,
            "x": -2.35,
            "y": 0.0,
            "z": z,
            "rotY": math.pi / 2.0,
            "halfX": 0.36,
            "halfZ": 0.36,
        }
        for idx, z in enumerate(AISLE_Z_POSITIONS)
    ],
    *[
        {
            "id": idx + 6,
            "x": 2.35,
            "y": 0.0,
            "z": z,
            "rotY": -math.pi / 2.0,
            "halfX": 0.36,
            "halfZ": 0.36,
        }
        for idx, z in enumerate(AISLE_Z_POSITIONS)
    ],
]

TERMINAL_POS: dict[str, float] = {
    "x": 2.1,
    "y": 0.0,
    "z": 2.75,
    "rotY": -2.04,
    "interactY": 1.18,
}

BOSS_MONITOR_POS: dict[str, float] = {
    "x": 0.0,
    "y": 2.35,
    "z": -5.82,
}

TURRET_POS: dict[str, float] = {
    "x": 0.0,
    "y": 3.72,
    "z": -1.0,
}

CABINET_BUTTON_LOCAL_OFFSETS: dict[str, dict[str, float]] = {
    "rock": {"lx": -0.04, "ly": 0.855, "lz": 0.265},
    "scissors": {"lx": 0.07, "ly": 0.855, "lz": 0.265},
    "paper": {"lx": 0.18, "ly": 0.855, "lz": 0.265},
}

FLOOR_COIN_SPAWN_ZONES: list[dict[str, Any]] = [
    {"name": "center_aisle", "minX": -1.55, "maxX": 1.55, "minZ": -4.3, "maxZ": 1.9},
    {"name": "front_lobby", "minX": -3.9, "maxX": 1.15, "minZ": 1.95, "maxZ": 4.7},
    {"name": "south_east_lobby", "minX": 1.15, "maxX": 4.1, "minZ": 3.7, "maxZ": 4.9},
    {"name": "north_gallery", "minX": -3.9, "maxX": 3.9, "minZ": -5.25, "maxZ": -4.4},
    {"name": "west_outer_aisle", "minX": -4.05, "maxX": -3.0, "minZ": -4.3, "maxZ": 1.9},
    {"name": "east_outer_aisle", "minX": 3.1, "maxX": 4.05, "minZ": -4.3, "maxZ": 3.6},
]

MAX_FLOOR_COINS = 12
INITIAL_FLOOR_COINS = 8
FLOOR_COIN_SPAWN_INTERVAL_MS = 2_500
EMERGENCY_FLOOR_COIN_INTERVAL_MS = 1_000
FLOOR_COIN_MIN_SEPARATION = 0.65
FLOOR_COIN_MAGNET_RADIUS = 1.05
RAYCAST_PICKUP_RANGE = 3.2
RAYCAST_MEDAL_RANGE = 18.0
AUDIO_PROXIMITY_MAX_METERS = 3.5

ALL_IMAGE_FILES: tuple[str, ...] = (
    "casino-bg.webp",
    "golden-medal.webp",
    "yakuza-boss.webp",
)

ALL_SOUND_FILES: tuple[str, ...] = (
    "alert.mp3",
    "bigwin.mp3",
    "button.mp3",
    "coin.mp3",
    "draw.mp3",
    "fanfare.mp3",
    "lose.mp3",
    "roulette-stop.mp3",
    "roulette-tick.mp3",
    "upgrade.mp3",
    "win.mp3",
)


def cabinet_button_world_pos(slot_id: int, hand: str) -> tuple[float, float, float]:
    """Compute world coordinates (x, y, z) of a cabinet button from layout constants."""
    if not (1 <= slot_id <= MAX_MACHINES):
        raise ValueError(f"slot_id must be 1..{MAX_MACHINES}, got {slot_id}")
    if hand not in CABINET_BUTTON_LOCAL_OFFSETS:
        raise ValueError(f"Invalid hand {hand!r}")
    slot = CABINET_SLOTS[slot_id - 1]
    off = CABINET_BUTTON_LOCAL_OFFSETS[hand]
    rot_y = float(slot["rotY"])
    cos_r = math.cos(rot_y)
    sin_r = math.sin(rot_y)
    wx = float(slot["x"]) + off["lx"] * cos_r + off["lz"] * sin_r
    wy = off["ly"]
    wz = float(slot["z"]) - off["lx"] * sin_r + off["lz"] * cos_r
    return (wx, wy, wz)


def _auto_hint_for_sensor(sensor_level: int, next_cpu_hand: str) -> Optional[dict[str, Any]]:
    if sensor_level <= 0:
        return None
    clamped = min(4, max(0, int(sensor_level)))
    spec = SENSOR_SPECS[clamped]
    if spec["mode"] == "exclude":
        excluded = next(h for h in HANDS if h != next_cpu_hand)
        return {
            "mode": "exclude",
            "hand": excluded,
            "accuracyPercent": int(spec["accuracy"]),
        }
    return {
        "mode": "predict",
        "hand": next_cpu_hand,
        "accuracyPercent": int(spec["accuracy"]),
    }


def make_play_result(
    machine_id: int = 1,
    *,
    playerHand: str = "rock",
    cpuHand: Optional[str] = None,
    outcome: str = "win",
    bet: int = 1,
    rouletteIndex: Optional[int] = None,
    rouletteWedgeValue: Optional[int] = None,
    rouletteBaseBoost: float = 1.0,
    rouletteMultiplier: Optional[float] = None,
    comboMultiplier: float = 1.0,
    feverMultiplier: int = 1,
    payout: Optional[int] = None,
    netProfit: Optional[int] = None,
    isAuto: bool = False,
    timestamp: int = 1_000,
    **overrides: Any,
) -> dict[str, Any]:
    """Build a canonical PlayResult dictionary matching storage.ts sanitizeLastResult()."""
    eff_machine_id = int(overrides.pop("machineId", machine_id))
    eff_player = str(overrides.pop("playerHand", playerHand))
    eff_outcome = str(overrides.pop("outcome", outcome))
    eff_bet = int(overrides.pop("bet", bet))
    eff_cpu_raw = overrides.pop("cpuHand", cpuHand)
    eff_idx_raw = overrides.pop("rouletteIndex", rouletteIndex)
    eff_wedge_raw = overrides.pop("rouletteWedgeValue", rouletteWedgeValue)
    eff_boost = float(overrides.pop("rouletteBaseBoost", rouletteBaseBoost))
    eff_mult_raw = overrides.pop("rouletteMultiplier", rouletteMultiplier)
    eff_combo = float(overrides.pop("comboMultiplier", comboMultiplier))
    eff_fever = float(overrides.pop("feverMultiplier", feverMultiplier))
    eff_payout_raw = overrides.pop("payout", payout)
    eff_net_raw = overrides.pop("netProfit", netProfit)
    eff_is_auto = bool(overrides.pop("isAuto", isAuto))
    eff_timestamp = int(overrides.pop("timestamp", timestamp))
    if overrides:
        raise TypeError(f"Unsupported PlayResult fields: {sorted(overrides.keys())}")

    if not (1 <= eff_machine_id <= MAX_MACHINES):
        raise ValueError(f"machineId must be 1..{MAX_MACHINES}, got {eff_machine_id}")
    if eff_player not in HANDS:
        raise ValueError(f"Invalid playerHand {eff_player!r}")
    if eff_outcome not in OUTCOMES:
        raise ValueError(f"Invalid outcome {eff_outcome!r}")
    if eff_bet < 1:
        raise ValueError(f"bet must be >= 1, got {eff_bet}")

    if eff_cpu_raw is None:
        if eff_outcome == "win":
            eff_cpu = LOSING_HAND[eff_player]
        elif eff_outcome == "draw":
            eff_cpu = eff_player
        else:
            eff_cpu = COUNTER_HAND[eff_player]
    else:
        eff_cpu = str(eff_cpu_raw)
        if eff_cpu not in HANDS:
            raise ValueError(f"Invalid cpuHand {eff_cpu!r}")

    if eff_idx_raw is None:
        eff_idx = 2 if eff_outcome == "win" else -1
    else:
        eff_idx = int(eff_idx_raw)

    if eff_outcome == "win":
        if not (0 <= eff_idx < len(ROULETTE_WEDGES)):
            raise ValueError(f"win PlayResult requires rouletteIndex in 0..11, got {eff_idx}")
    else:
        if eff_idx != -1:
            raise ValueError(f"non-win PlayResult requires rouletteIndex == -1, got {eff_idx}")

    if eff_boost < 0 or eff_combo < 0 or eff_fever < 1 or eff_timestamp < 0:
        raise ValueError("PlayResult numeric fields out of valid sanitizeLastResult() bounds")

    if eff_wedge_raw is None:
        eff_wedge = ROULETTE_WEDGES[eff_idx] if eff_outcome == "win" else 0
    else:
        eff_wedge = int(eff_wedge_raw)
        if eff_wedge < 0:
            raise ValueError(f"rouletteWedgeValue must be >= 0, got {eff_wedge}")

    if eff_mult_raw is None:
        eff_mult = round(eff_wedge * eff_boost, 2) if eff_outcome == "win" else 0
    else:
        eff_mult = float(eff_mult_raw)
        if eff_mult < 0:
            raise ValueError(f"rouletteMultiplier must be >= 0, got {eff_mult}")

    if eff_payout_raw is None:
        if eff_outcome == "win":
            eff_payout = max(1, round(eff_bet * eff_mult * eff_combo * eff_fever))
        elif eff_outcome == "draw":
            eff_payout = eff_bet
        else:
            eff_payout = 0
    else:
        eff_payout = int(eff_payout_raw)
        if eff_payout < 0:
            raise ValueError(f"payout must be >= 0, got {eff_payout}")

    eff_net = (eff_payout - eff_bet) if eff_net_raw is None else int(eff_net_raw)

    return {
        "machineId": eff_machine_id,
        "playerHand": eff_player,
        "cpuHand": eff_cpu,
        "outcome": eff_outcome,
        "bet": eff_bet,
        "rouletteIndex": eff_idx,
        "rouletteWedgeValue": eff_wedge,
        "rouletteBaseBoost": eff_boost,
        "rouletteMultiplier": eff_mult,
        "comboMultiplier": eff_combo,
        "feverMultiplier": eff_fever,
        "payout": eff_payout,
        "netProfit": eff_net,
        "isAuto": eff_is_auto,
        "timestamp": eff_timestamp,
    }


def make_machine(machine_id: int = 1, **overrides: Any) -> dict[str, Any]:
    """Build a valid canonical MachineState dictionary."""
    base: dict[str, Any] = {
        "id": machine_id,
        "name": f"{machine_id}号機",
        "coinTier": 0,
        "betCountLevel": 0,
        "rouletteLevel": 0,
        "autoLevel": 0,
        "comboLevel": 0,
        "sensorLevel": 0,
        "autoSensorSync": False,
        "rouletteSkip": False,
        "winStreak": 0,
        "feverGauge": 0,
        "feverRemainingMs": 0,
        "autoCooldownMs": 0,
        "nextCpuHand": "rock",
        "nextHint": None,
        "totalEarned": 0,
        "totalPlays": 0,
        "lastResult": None,
    }
    base.update(copy.deepcopy(overrides))
    base["id"] = int(base["id"])
    if "name" not in overrides:
        base["name"] = f"{base['id']}号機"
    if "nextHint" not in overrides and int(base["sensorLevel"]) > 0:
        base["nextHint"] = _auto_hint_for_sensor(
            int(base["sensorLevel"]), str(base["nextCpuHand"])
        )
    return base


def make_floor_coin(
    coin_id: int = 1,
    kind: str = "yen_1",
    value: int = 1,
    x: float = 0.0,
    z: float = 3.8,
    yaw: float = 0.0,
    spawned_at_ms: int = 0,
) -> dict[str, Any]:
    """Build a valid FloorCoin dictionary."""
    return {
        "id": int(coin_id),
        "kind": str(kind),
        "value": int(value),
        "x": float(x),
        "z": float(z),
        "yaw": float(yaw),
        "spawnedAtMs": int(spawned_at_ms),
    }


def default_floor_coins() -> list[dict[str, Any]]:
    """Return 8 walkable floor coins safely clear of spawn (0, 5.20) magnet radius."""
    coords = [
        (-0.8, 3.6, "yen_1", 1),
        (0.7, 3.2, "yen_1", 1),
        (-2.5, 2.8, "yen_1", 1),
        (-0.9, 1.1, "pile_5", 5),
        (0.9, 0.5, "yen_1", 1),
        (-0.6, -1.2, "yen_1", 1),
        (0.8, -2.4, "yen_1", 1),
        (0.0, -3.5, "pile_10", 10),
    ]
    return [
        make_floor_coin(
            coin_id=idx + 1,
            kind=kind,
            value=val,
            x=x,
            z=z,
            yaw=(idx * 0.7) % (2 * math.pi),
            spawned_at_ms=0,
        )
        for idx, (x, z, kind, val) in enumerate(coords)
    ]


def make_lucky_event(**overrides: Any) -> dict[str, Any]:
    """Build a valid LuckyEventState dictionary."""
    base: dict[str, Any] = {
        "id": 1,
        "kind": "jackpot_cash",
        "orbitCenterX": 0.0,
        "orbitCenterZ": 0.0,
        "orbitHeight": 2.3,
        "orbitRadius": 2.0,
        "orbitAngle": 0.0,
        "orbitSpeed": 0.9,
        "remainingMs": LUCKY_EVENT_DURATION_MS,
        "maxMs": LUCKY_EVENT_DURATION_MS,
        "autoCatchRemainingMs": None,
    }
    base.update(copy.deepcopy(overrides))
    return base


def make_save(**overrides: Any) -> dict[str, Any]:
    """Build a valid canonical PersistedGameStateV1 save dictionary.

    Supports partial `playerPose` dicts and partial `machines` entries (merged via
    `make_machine`). Automatically raises `peakCash` to at least `cash` unless
    `peakCash` is explicitly supplied in `overrides`.
    """
    raw_overrides = copy.deepcopy(overrides)

    pose = dict(DEFAULT_PLAYER_POSE)
    if "playerPose" in raw_overrides and isinstance(raw_overrides["playerPose"], Mapping):
        pose.update(raw_overrides.pop("playerPose"))

    raw_machines = raw_overrides.pop("machines", None)
    if raw_machines is None:
        machines = [make_machine(1)]
    elif isinstance(raw_machines, int):
        machines = [make_machine(i + 1) for i in range(raw_machines)]
    elif isinstance(raw_machines, Sequence):
        machines = []
        for idx, item in enumerate(raw_machines):
            if isinstance(item, Mapping):
                mid = int(item.get("id", idx + 1))
                machines.append(make_machine(mid, **dict(item)))
            else:
                raise TypeError(f"Unsupported machine entry: {item!r}")
    else:
        raise TypeError(f"Unsupported machines override: {raw_machines!r}")

    save: dict[str, Any] = {
        "saveVersion": 1,
        "cash": INITIAL_CASH,
        "peakCash": INITIAL_CASH,
        "debt": INITIAL_DEBT,
        "initialDebt": INITIAL_DEBT,
        "yakuzaFunds": INITIAL_YAKUZA_FUNDS,
        "initialYakuzaFunds": INITIAL_YAKUZA_FUNDS,
        "totalRepaid": 0,
        "totalPickedUpYen": 0,
        "collectionCount": 0,
        "selectedMachineId": 1,
        "floorCoins": [],
        "floorCoinSpawnCooldownMs": FLOOR_COIN_SPAWN_INTERVAL_MS,
        "luckyEvent": None,
        "luckySpawnCooldownMs": LUCKY_INITIAL_SPAWN_MS,
        "luckyAutoCatchLevel": 0,
        "luckyEventsClaimed": 0,
        "elapsedMs": 0,
        "storySeen": True,
        "debtClearedSeen": False,
        "endingSeen": False,
        "muted": False,
        "playerPose": pose,
        "machines": machines,
    }
    save.update(raw_overrides)

    if "cash" in overrides and "peakCash" not in overrides:
        save["peakCash"] = max(int(save["peakCash"]), int(save["cash"]))

    return save


def _preset_save(defaults: dict[str, Any], overrides: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(defaults)
    over = copy.deepcopy(overrides)
    if "cash" in over and "peakCash" not in over:
        merged["peakCash"] = max(int(merged.get("peakCash", INITIAL_CASH)), int(over["cash"]))
    merged.update(over)
    return make_save(**merged)


def fx_clean(**overrides: Any) -> dict[str, Any]:
    """Fresh run with Story Intro modal open and 8 initial floor coins."""
    return _preset_save(
        {
            "cash": INITIAL_CASH,
            "peakCash": INITIAL_CASH,
            "debt": INITIAL_DEBT,
            "yakuzaFunds": INITIAL_YAKUZA_FUNDS,
            "storySeen": False,
            "floorCoins": default_floor_coins(),
        },
        overrides,
    )


def fx_playing(**overrides: Any) -> dict[str, Any]:
    """Fresh run values with `storySeen=True` and 8 walkable floor coins."""
    return _preset_save(
        {
            "cash": INITIAL_CASH,
            "peakCash": INITIAL_CASH,
            "debt": INITIAL_DEBT,
            "yakuzaFunds": INITIAL_YAKUZA_FUNDS,
            "storySeen": True,
            "floorCoins": default_floor_coins(),
        },
        overrides,
    )


def fx_stage1_edge(**overrides: Any) -> dict[str, Any]:
    """1 yen shy of Stage 1 collection threshold (100,000 -> -100,000)."""
    return _preset_save(
        {
            "cash": 99_999,
            "peakCash": 99_999,
            "debt": 10_000_000,
            "totalRepaid": 0,
            "collectionCount": 0,
            "storySeen": True,
        },
        overrides,
    )


def fx_stage2_edge(**overrides: Any) -> dict[str, Any]:
    """1 yen shy of Stage 2 collection threshold (300,000 -> -250,000)."""
    return _preset_save(
        {
            "cash": 299_999,
            "peakCash": 300_000,
            "debt": 9_500_000,
            "totalRepaid": 500_000,
            "collectionCount": 5,
            "storySeen": True,
        },
        overrides,
    )


def fx_stage3_edge(**overrides: Any) -> dict[str, Any]:
    """1 yen shy of Stage 3 collection threshold (800,000 -> -650,000)."""
    return _preset_save(
        {
            "cash": 799_999,
            "peakCash": 800_000,
            "debt": 8_000_000,
            "totalRepaid": 2_000_000,
            "collectionCount": 11,
            "storySeen": True,
        },
        overrides,
    )


def fx_stage4_edge(**overrides: Any) -> dict[str, Any]:
    """1 yen shy of Stage 4 collection threshold (2,000,000 -> -1,500,000)."""
    return _preset_save(
        {
            "cash": 1_999_999,
            "peakCash": 2_000_000,
            "debt": 5_000_000,
            "totalRepaid": 5_000_000,
            "collectionCount": 16,
            "storySeen": True,
        },
        overrides,
    )


def fx_debt_final(**overrides: Any) -> dict[str, Any]:
    """Final 40,000 debt remaining, 1 yen shy of Stage 4 collection threshold (2,000,000 -> -1,500,000)."""
    return _preset_save(
        {
            "cash": 1_999_999,
            "peakCash": 2_000_000,
            "debt": 40_000,
            "totalRepaid": 9_960_000,
            "yakuzaFunds": 5_000_000_000,
            "collectionCount": 20,
            "storySeen": True,
            "debtClearedSeen": False,
        },
        overrides,
    )


def fx_debt_cleared(**overrides: Any) -> dict[str, Any]:
    """Debt already cleared (0) with 10億円 yakuza funds remaining."""
    return _preset_save(
        {
            "cash": 500_000,
            "peakCash": 2_000_000,
            "debt": 0,
            "totalRepaid": 10_000_000,
            "debtClearedSeen": True,
            "yakuzaFunds": 1_000_000_000,
            "collectionCount": 21,
            "storySeen": True,
        },
        overrides,
    )


def fx_near_victory(**overrides: Any) -> dict[str, Any]:
    """Debt cleared and only 500 yen left in yakuzaFunds (1 win clears)."""
    return _preset_save(
        {
            "cash": 50_000_000,
            "peakCash": 50_000_000,
            "debt": 0,
            "totalRepaid": 10_000_000,
            "debtClearedSeen": True,
            "endingSeen": False,
            "yakuzaFunds": 500,
            "storySeen": True,
            "machines": [
                make_machine(
                    1,
                    coinTier=5,
                    betCountLevel=8,
                    rouletteLevel=10,
                    rouletteSkip=True,
                    nextCpuHand="rock",
                )
            ],
        },
        overrides,
    )


def fx_all_10_maxed(**overrides: Any) -> dict[str, Any]:
    """All 10 cabinets owned and maxed out, plus global luckyAutoCatchLevel=1."""
    machines = [
        make_machine(
            i + 1,
            coinTier=5,
            betCountLevel=8,
            rouletteLevel=10,
            autoLevel=8,
            comboLevel=6,
            sensorLevel=4,
            autoSensorSync=True,
            rouletteSkip=True,
        )
        for i in range(MAX_MACHINES)
    ]
    return _preset_save(
        {
            "cash": 2_000_000_000,
            "peakCash": 2_000_000_000,
            "luckyAutoCatchLevel": 1,
            "storySeen": True,
            "machines": machines,
        },
        overrides,
    )


def fx_lucky_manual(**overrides: Any) -> dict[str, Any]:
    """Active airborne Golden Medal with luckyAutoCatchLevel=0."""
    return _preset_save(
        {
            "luckyAutoCatchLevel": 0,
            "storySeen": True,
            "luckyEvent": make_lucky_event(
                id=1,
                kind="jackpot_cash",
                orbitCenterX=0.0,
                orbitCenterZ=0.0,
                orbitHeight=2.3,
                orbitRadius=2.0,
                orbitAngle=0.0,
                orbitSpeed=0.9,
                remainingMs=LUCKY_EVENT_DURATION_MS,
                maxMs=LUCKY_EVENT_DURATION_MS,
                autoCatchRemainingMs=None,
            ),
        },
        overrides,
    )


def fx_lucky_autocatch(**overrides: Any) -> dict[str, Any]:
    """luckyAutoCatchLevel=1 ready to spawn/lock-on Golden Medal via ceiling laser."""
    return _preset_save(
        {
            "luckyAutoCatchLevel": 1,
            "luckySpawnCooldownMs": 300,
            "luckyEvent": None,
            "storySeen": True,
        },
        overrides,
    )


def fx_legacy_2d(**overrides: Any) -> dict[str, Any]:
    """Legacy 2D save payload written under STORAGE_KEY_2D (not STORAGE_KEY_3D)."""
    payload: dict[str, Any] = {
        "cash": 999_999,
        "peakCash": 999_999,
        "debt": 5_000_000,
        "yakuzaFunds": 9_000_000_000,
        "totalRepaid": 5_000_000,
        "storySeen": True,
        "machines": [{"id": 1, "coinTier": 2}],
        "legacy": True,
    }
    payload.update(copy.deepcopy(overrides))
    return payload
