"""Test catalog, @register_test decorator, and safe dynamic tier discovery."""

from __future__ import annotations

import importlib
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable, Optional, Sequence

VALID_TIERS: tuple[int, ...] = (1, 2, 3, 4)
VALID_FEATURES: tuple[str, ...] = tuple(f"F{i:02d}" for i in range(1, 26))
_TIER_FILE_RE = re.compile(r"^tier([1-4])_[A-Za-z0-9_]+\.py$")


@dataclass(frozen=True)
class TestCaseSpec:
    """Metadata and callable for a single registered opaque-box E2E test."""

    test_id: str
    tier: int
    feature: str
    covered_features: tuple[str, ...]
    title: str
    fn: Callable[[Any], None]
    module_name: str


def normalize_feature_code(raw: str) -> str:
    """Normalize user feature input such as '9', 'f9', or 'F09' into 'F09'."""
    text = raw.strip().upper()
    if text.startswith("F"):
        num_part = text[1:]
    else:
        num_part = text
    if not num_part.isdigit():
        raise ValueError(f"Invalid feature code: {raw!r} (expected F01..F25)")
    num = int(num_part)
    if not (1 <= num <= 25):
        raise ValueError(f"Feature number out of range 1..25: {raw!r}")
    return f"F{num:02d}"


def _validate_tier(tier: Any, context: str = "") -> int:
    if isinstance(tier, bool) or not isinstance(tier, int) or tier not in VALID_TIERS:
        prefix = f"{context}: " if context else ""
        raise ValueError(
            f"{prefix}Invalid tier {tier!r}; expected an int in {VALID_TIERS}"
        )
    return tier


class TestRegistry:
    """In-memory catalog enforcing unique test IDs and valid tier/feature metadata."""

    def __init__(self) -> None:
        self._tests: list[TestCaseSpec] = []
        self._by_id: dict[str, TestCaseSpec] = {}

    def clear(self) -> None:
        self._tests.clear()
        self._by_id.clear()

    def register(
        self,
        *,
        test_id: str,
        tier: int,
        feature: Optional[str] = None,
        covered_features: Sequence[str] = (),
        title: str = "",
        fn: Callable[[Any], None],
    ) -> TestCaseSpec:
        tid = test_id.strip()
        if not tid:
            raise ValueError("test_id must be a non-empty string")
        if tid in self._by_id:
            existing = self._by_id[tid]
            raise ValueError(
                f"Duplicate test_id {tid!r} (already registered in {existing.module_name})"
            )
        tier = _validate_tier(tier, f"for {tid}")

        normalized_covered: list[str] = []
        for f in covered_features:
            nf = normalize_feature_code(f)
            if nf not in normalized_covered:
                normalized_covered.append(nf)

        if feature is not None and feature.strip() != "":
            upper = feature.strip().upper()
            if upper in ("MULTI", "ALL"):
                primary_feature = upper
            else:
                primary_feature = normalize_feature_code(upper)
                if primary_feature not in normalized_covered:
                    normalized_covered.insert(0, primary_feature)
        else:
            if not normalized_covered:
                raise ValueError(
                    f"Test {tid!r} must declare either `feature` or non-empty `covered_features`"
                )
            primary_feature = normalized_covered[0]

        if tier in (1, 2) and primary_feature not in VALID_FEATURES:
            raise ValueError(
                f"Tier {tier} test {tid!r} must specify single feature F01..F25, got {primary_feature!r}"
            )
        if not normalized_covered:
            raise ValueError(
                f"Test {tid!r} must cover at least one valid feature F01..F25"
            )

        clean_title = title.strip() or (fn.__doc__ or fn.__name__).strip().splitlines()[0]
        spec = TestCaseSpec(
            test_id=tid,
            tier=tier,
            feature=primary_feature,
            covered_features=tuple(normalized_covered),
            title=clean_title,
            fn=fn,
            module_name=getattr(fn, "__module__", ""),
        )
        self._tests.append(spec)
        self._by_id[tid] = spec
        return spec

    def all_tests(self) -> list[TestCaseSpec]:
        return list(self._tests)

    def get(self, test_id: str) -> Optional[TestCaseSpec]:
        return self._by_id.get(test_id)


REGISTRY = TestRegistry()


def register_test(
    test_id: str,
    tier: int,
    feature: Optional[str] = None,
    covered_features: Sequence[str] = (),
    title: str = "",
) -> Callable[[Callable[[Any], None]], Callable[[Any], None]]:
    """Decorator registering an E2E test function in the global catalog."""
    validated_tier = _validate_tier(tier, f"register_test({test_id!r})")

    def decorator(fn: Callable[[Any], None]) -> Callable[[Any], None]:
        spec = REGISTRY.register(
            test_id=test_id,
            tier=validated_tier,
            feature=feature,
            covered_features=covered_features,
            title=title,
            fn=fn,
        )
        setattr(fn, "__e2e_spec__", spec)
        return fn

    return decorator


def discover_tests(
    package_dir: Optional[Path] = None,
    package_name: str = "tests.e2e",
) -> list[TestCaseSpec]:
    """Discover and import existing `tier1_*.py`..`tier4_*.py` modules safely.

    Missing tier files are skipped gracefully (e.g., before higher tiers are implemented),
    while syntax or import errors inside existing tier modules still raise loudly.
    """
    target_dir = package_dir or Path(__file__).resolve().parent
    tier_files: list[tuple[int, str]] = []
    for entry in sorted(target_dir.iterdir(), key=lambda p: p.name):
        if not entry.is_file():
            continue
        match = _TIER_FILE_RE.match(entry.name)
        if match:
            tier_num = int(match.group(1))
            tier_files.append((tier_num, entry.stem))

    # Deterministic order: Tier 1 -> Tier 2 -> Tier 3 -> Tier 4, then module name
    tier_files.sort(key=lambda item: (item[0], item[1]))
    for _, stem in tier_files:
        importlib.import_module(f"{package_name}.{stem}")

    return REGISTRY.all_tests()


def filter_tests(
    specs: Iterable[TestCaseSpec],
    *,
    tier: Optional[int] = None,
    features: Optional[Sequence[str]] = None,
    test_ids: Optional[Sequence[str]] = None,
) -> list[TestCaseSpec]:
    """Filter test specs by tier, feature(s) (F01..F25), and/or explicit test IDs."""
    validated_tier: Optional[int] = None
    if tier is not None:
        validated_tier = _validate_tier(tier, "filter_tests")

    normalized_features: Optional[set[str]] = None
    if features:
        normalized_features = {normalize_feature_code(f) for f in features}

    wanted_ids: Optional[set[str]] = None
    if test_ids:
        wanted_ids = {tid.strip() for tid in test_ids if tid.strip()}

    matched: list[TestCaseSpec] = []
    for spec in specs:
        if validated_tier is not None and spec.tier != validated_tier:
            continue
        if normalized_features is not None:
            if not (
                spec.feature in normalized_features
                or any(cf in normalized_features for cf in spec.covered_features)
            ):
                continue
        if wanted_ids is not None and spec.test_id not in wanted_ids:
            continue
        matched.append(spec)
    return matched
