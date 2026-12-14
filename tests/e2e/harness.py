"""Playwright WebGL 2.0 browser lifecycle, traps, FPS controls, PNG pixel metrics & __JANKEN_3D__ helpers."""

from __future__ import annotations

import io
import json
import math
import re
import struct
import time
import zlib
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, Callable, Iterator, Literal, Optional, Sequence, TypeVar

from playwright.sync_api import (
    Browser,
    BrowserContext,
    ConsoleMessage,
    Page,
    Playwright,
    Request,
    Response,
    Route,
    sync_playwright,
)

try:
    from PIL import Image as PILImage  # type: ignore[import-untyped]
    from PIL import ImageChops as PILImageChops  # type: ignore[import-untyped]
    from PIL import ImageStat as PILImageStat  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover - fallback tested explicitly
    PILImage = None  # type: ignore[assignment]
    PILImageChops = None  # type: ignore[assignment]
    PILImageStat = None  # type: ignore[assignment]

from tests.e2e.fixtures import STORAGE_KEY_2D, STORAGE_KEY_3D

T = TypeVar("T")

CHROMIUM_WEBGL_ARGS: list[str] = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
]

DEFAULT_VIEWPORT: dict[str, int] = {"width": 1280, "height": 720}
DEFAULT_CENTER_3D_REGION: tuple[float, float, float, float] = (0.18, 0.18, 0.82, 0.82)

_FONT_URL_RE = re.compile(r"^https://fonts\.(googleapis|gstatic)\.com/")
_SOUND_URL_RE = re.compile(r"/sounds/[^/]+\.mp3(\?.*)?$")
_LOCAL_ORIGIN_RE = re.compile(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?/")

THREEJS_DEPRECATION_TOKENS: tuple[str, ...] = (
    "PCFSoftShadowMap",
    "getObject()",
    "RGBELoader",
    "CubeUVReflectionMapping",
    "iridescenceThicknessRange",
    "examples/jsm",
    "WebGL: INVALID_",
    "Shader Error",
    "gl.getProgramInfoLog",
)

_WEBGL_TRAP_INIT_JS = r"""
(() => {
  if (window.__E2E_WEBGL_TRAP_INSTALLED__) return;
  window.__E2E_WEBGL_TRAP_INSTALLED__ = true;
  window.__E2E_WEBGL_LOST_EVENTS__ = [];
  const hooked = new WeakSet();
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    const ctx = origGetContext.apply(this, arguments);
    if (ctx && typeof type === "string" && type.toLowerCase().includes("webgl") && !hooked.has(this)) {
      hooked.add(this);
      this.addEventListener("webglcontextlost", (ev) => {
        window.__E2E_WEBGL_LOST_EVENTS__.push({
          timestamp: performance.now(),
          statusMessage: ev && ev.statusMessage ? String(ev.statusMessage) : "",
        });
      });
    }
    return ctx;
  };
})();
"""

_AUDIO_SPY_INIT_JS = r"""
(() => {
  if (window.__E2E_AUDIO_SPY_INSTALLED__) return;
  window.__E2E_AUDIO_SPY_INSTALLED__ = true;
  window.__E2E_AUDIO_EVENTS__ = [];
  const freqParamToRec = new WeakMap();
  const pushEvent = (ev) => {
    try {
      window.__E2E_AUDIO_EVENTS__.push(ev);
    } catch (_) {}
  };

  const OrigAudio = window.Audio;
  if (typeof OrigAudio === "function") {
    const WrappedAudio = function(src) {
      const el = arguments.length > 0 ? new OrigAudio(src) : new OrigAudio();
      pushEvent({
        kind: "audio_new",
        src: el.src || (src ? String(src) : ""),
        timestamp: performance.now(),
      });
      return el;
    };
    WrappedAudio.prototype = OrigAudio.prototype;
    window.Audio = WrappedAudio;
  }

  const origMediaPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function() {
    pushEvent({
      kind: "media_play",
      src: this.currentSrc || this.src || "",
      volume: typeof this.volume === "number" ? this.volume : 1,
      muted: Boolean(this.muted),
      timestamp: performance.now(),
    });
    return origMediaPlay.apply(this, arguments);
  };

  if (
    typeof window.AudioParam === "function" &&
    window.AudioParam.prototype &&
    typeof window.AudioParam.prototype.setValueAtTime === "function"
  ) {
    const origSetValueAtTime = window.AudioParam.prototype.setValueAtTime;
    window.AudioParam.prototype.setValueAtTime = function(value, startTime) {
      const rec = freqParamToRec.get(this);
      if (rec) {
        const numVal = Number(value);
        if (Number.isFinite(numVal)) {
          rec.frequency = numVal;
          rec.scheduledFrequencies.push({
            value: numVal,
            startTime: Number(startTime),
          });
          pushEvent({
            kind: "webaudio_set_frequency",
            frequency: numVal,
            startTime: Number(startTime),
            timestamp: performance.now(),
          });
        }
      }
      return origSetValueAtTime.apply(this, arguments);
    };
  }

  const wrapAudioCtx = (CtorName) => {
    const OrigCtx = window[CtorName];
    if (typeof OrigCtx !== "function") return;
    const origCreateOsc = OrigCtx.prototype.createOscillator;
    if (typeof origCreateOsc === "function") {
      OrigCtx.prototype.createOscillator = function() {
        const osc = origCreateOsc.apply(this, arguments);
        const rec = {
          kind: "webaudio_oscillator",
          type: osc.type || "sine",
          frequency: osc.frequency ? osc.frequency.value : null,
          scheduledFrequencies: [],
          started: false,
          timestamp: performance.now(),
        };
        if (osc.frequency) {
          freqParamToRec.set(osc.frequency, rec);
        }
        pushEvent(rec);
        const origStart = osc.start.bind(osc);
        osc.start = function() {
          rec.started = true;
          rec.type = osc.type || rec.type;
          if (rec.scheduledFrequencies.length > 0) {
            rec.frequency = rec.scheduledFrequencies[rec.scheduledFrequencies.length - 1].value;
          } else if (osc.frequency) {
            rec.frequency = osc.frequency.value;
          }
          rec.startTimestamp = performance.now();
          pushEvent({
            kind: "webaudio_start",
            type: rec.type,
            frequency: rec.frequency,
            scheduledFrequencies: rec.scheduledFrequencies.slice(),
            timestamp: rec.startTimestamp,
          });
          return origStart.apply(this, arguments);
        };
        return osc;
      };
    }
  };
  wrapAudioCtx("AudioContext");
  wrapAudioCtx("webkitAudioContext");
})();
"""

_FAIL_SET_ITEM_INIT_JS = r"""
(() => {
  if (window.__E2E_FAIL_SET_ITEM__) return;
  window.__E2E_FAIL_SET_ITEM__ = true;
  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    if (this === window.localStorage) {
      throw new DOMException("QuotaExceededError (E2E simulated)", "QuotaExceededError");
    }
    return origSetItem.call(this, key, value);
  };
})();
"""


def _build_seed_init_js(
    *,
    save_data: Optional[dict[str, Any]] = None,
    raw_storage: Optional[dict[str, str]] = None,
    legacy_2d_data: Optional[dict[str, Any] | str] = None,
) -> str:
    parts: list[str] = []
    if save_data is not None:
        encoded = json.dumps(json.dumps(save_data, ensure_ascii=False))
        parts.append(
            f"""
            if (!window.sessionStorage.getItem("__e2e_seeded_3d__")) {{
              window.localStorage.setItem({json.dumps(STORAGE_KEY_3D)}, {encoded});
              window.sessionStorage.setItem("__e2e_seeded_3d__", "1");
            }}
            """
        )
    if raw_storage is not None:
        raw_json = json.dumps({str(k): str(v) for k, v in raw_storage.items()}, ensure_ascii=False)
        parts.append(
            f"""
            if (!window.sessionStorage.getItem("__e2e_seeded_raw__")) {{
              const entries = {raw_json};
              for (const [k, v] of Object.entries(entries)) {{
                window.localStorage.setItem(k, v);
              }}
              window.sessionStorage.setItem("__e2e_seeded_raw__", "1");
            }}
            """
        )
    if legacy_2d_data is not None:
        legacy_str = (
            legacy_2d_data
            if isinstance(legacy_2d_data, str)
            else json.dumps(legacy_2d_data, ensure_ascii=False)
        )
        parts.append(
            f"""
            if (!window.sessionStorage.getItem("__e2e_seeded_2d__")) {{
              window.localStorage.setItem({json.dumps(STORAGE_KEY_2D)}, {json.dumps(legacy_str, ensure_ascii=False)});
              window.sessionStorage.setItem("__e2e_seeded_2d__", "1");
            }}
            """
        )
    if not parts:
        return ""
    return "(() => { try {\n" + "\n".join(parts) + "\n} catch (_) {} })();"


def compute_aim_angles(
    px: float,
    py: float,
    pz: float,
    tx: float,
    ty: float,
    tz: float,
    *,
    min_pitch: float = -1.25,
    max_pitch: float = 1.25,
) -> tuple[float, float]:
    """Compute Three.js YXZ Euler `(yaw, pitch)` looking from `(px,py,pz)` to `(tx,ty,tz)`."""
    dx = tx - px
    dy = ty - py
    dz = tz - pz
    horiz = math.hypot(dx, dz)
    yaw = math.atan2(-dx, -dz)
    pitch = math.atan2(dy, horiz) if horiz > 1e-9 or abs(dy) > 1e-9 else 0.0
    pitch = max(min_pitch, min(max_pitch, pitch))
    return (yaw, pitch)


# ---------------------------------------------------------------------------
# PNG decoding (Pillow primary + pure-Python zlib+struct fallback) & metrics
# ---------------------------------------------------------------------------


def _paeth_predictor(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _decode_png_rgb_pure(png_bytes: bytes) -> tuple[int, int, bytes]:
    """Pure-Python 8-bit PNG decoder (IHDR + IDAT, filter modes 0..4)."""
    if len(png_bytes) < 8 or png_bytes[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG signature")

    pos = 8
    width = height = bit_depth = color_type = compression = filter_method = interlace = -1
    idat_chunks: list[bytes] = []

    while pos + 8 <= len(png_bytes):
        (chunk_len,) = struct.unpack(">I", png_bytes[pos : pos + 4])
        chunk_type = png_bytes[pos + 4 : pos + 8]
        data_start = pos + 8
        data_end = data_start + chunk_len
        if data_end + 4 > len(png_bytes):
            raise ValueError("Truncated PNG chunk")
        chunk_data = png_bytes[data_start:data_end]
        pos = data_end + 4

        if chunk_type == b"IHDR":
            if len(chunk_data) != 13:
                raise ValueError("Invalid IHDR chunk length")
            (
                width,
                height,
                bit_depth,
                color_type,
                compression,
                filter_method,
                interlace,
            ) = struct.unpack(">IIBBBBB", chunk_data)
        elif chunk_type == b"IDAT":
            idat_chunks.append(chunk_data)
        elif chunk_type == b"IEND":
            break

    if width <= 0 or height <= 0:
        raise ValueError("Missing or invalid IHDR")
    if bit_depth != 8 or compression != 0 or filter_method != 0 or interlace != 0:
        raise ValueError(
            f"Unsupported PNG format: depth={bit_depth}, color={color_type}, interlace={interlace}"
        )

    bpp_map = {0: 1, 2: 3, 4: 2, 6: 4}
    if color_type not in bpp_map:
        raise ValueError(f"Unsupported PNG color_type={color_type}")
    bpp = bpp_map[color_type]

    raw = zlib.decompress(b"".join(idat_chunks))
    stride = width * bpp
    expected_len = height * (1 + stride)
    if len(raw) != expected_len:
        raise ValueError(f"Decompressed IDAT size mismatch: {len(raw)} != {expected_len}")

    prev_row = bytearray(stride)
    rgb_out = bytearray(width * height * 3)
    out_offset = 0
    raw_offset = 0

    for _ in range(height):
        filt = raw[raw_offset]
        raw_offset += 1
        scan = raw[raw_offset : raw_offset + stride]
        raw_offset += stride
        recon = bytearray(stride)

        if filt == 0:
            recon[:] = scan
        elif filt == 1:
            for i in range(stride):
                a = recon[i - bpp] if i >= bpp else 0
                recon[i] = (scan[i] + a) & 0xFF
        elif filt == 2:
            for i in range(stride):
                recon[i] = (scan[i] + prev_row[i]) & 0xFF
        elif filt == 3:
            for i in range(stride):
                a = recon[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                recon[i] = (scan[i] + ((a + b) >> 1)) & 0xFF
        elif filt == 4:
            for i in range(stride):
                a = recon[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                c = prev_row[i - bpp] if i >= bpp else 0
                recon[i] = (scan[i] + _paeth_predictor(a, b, c)) & 0xFF
        else:
            raise ValueError(f"Unsupported PNG scanline filter {filt}")

        prev_row = recon

        if color_type == 2:
            rgb_out[out_offset : out_offset + stride] = recon
            out_offset += stride
        elif color_type == 6:
            for x in range(width):
                s = x * 4
                rgb_out[out_offset] = recon[s]
                rgb_out[out_offset + 1] = recon[s + 1]
                rgb_out[out_offset + 2] = recon[s + 2]
                out_offset += 3
        elif color_type == 0:
            for x in range(width):
                g = recon[x]
                rgb_out[out_offset] = g
                rgb_out[out_offset + 1] = g
                rgb_out[out_offset + 2] = g
                out_offset += 3
        elif color_type == 4:
            for x in range(width):
                g = recon[x * 2]
                rgb_out[out_offset] = g
                rgb_out[out_offset + 1] = g
                rgb_out[out_offset + 2] = g
                out_offset += 3

    return (width, height, bytes(rgb_out))


def decode_png_rgb(
    png_bytes: bytes,
    *,
    force_pure: bool = False,
) -> tuple[int, int, bytes]:
    """Decode PNG bytes to `(width, height, rgb_bytes)` using Pillow with pure-Python fallback."""
    if not force_pure and PILImage is not None:
        with PILImage.open(io.BytesIO(png_bytes)) as img:
            rgb_img = img.convert("RGB")
            w, h = rgb_img.size
            return (int(w), int(h), rgb_img.tobytes())
    return _decode_png_rgb_pure(png_bytes)


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _encode_png_rgb_pure(width: int, height: int, rgb: bytes) -> bytes:
    """Pure-Python 8-bit RGB PNG encoder (filter mode 0)."""
    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid PNG dimensions: {(width, height)}")
    expected = width * height * 3
    if len(rgb) != expected:
        raise ValueError(f"RGB buffer size mismatch: {len(rgb)} != {expected}")
    row_bytes = width * 3
    raw = bytearray(height * (1 + row_bytes))
    src = 0
    dst = 0
    for _ in range(height):
        raw[dst] = 0
        raw[dst + 1 : dst + 1 + row_bytes] = rgb[src : src + row_bytes]
        src += row_bytes
        dst += 1 + row_bytes
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def _crop_png_rgb(
    width: int,
    height: int,
    rgb: bytes,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    *,
    force_pure: bool = False,
) -> bytes:
    if not force_pure and PILImage is not None:
        img = PILImage.frombytes("RGB", (width, height), rgb).crop((x0, y0, x1, y1))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return buf.getvalue()

    cw = x1 - x0
    ch = y1 - y0
    cropped = bytearray(cw * ch * 3)
    dst = 0
    row_bytes = cw * 3
    for y in range(y0, y1):
        src_start = (y * width + x0) * 3
        cropped[dst : dst + row_bytes] = rgb[src_start : src_start + row_bytes]
        dst += row_bytes
    return _encode_png_rgb_pure(cw, ch, bytes(cropped))


def _iter_region_indices(
    width: int,
    height: int,
    region: Optional[tuple[float, float, float, float]] = None,
) -> tuple[int, int, int, int]:
    if region is None:
        return (0, 0, width, height)
    if len(region) != 4:
        raise ValueError(f"Region must be a 4-tuple, got {region!r}")
    rx0, ry0, rx1, ry1 = (float(region[0]), float(region[1]), float(region[2]), float(region[3]))
    if all(coord <= 1.0 for coord in (rx0, ry0, rx1, ry1)):
        if not (0.0 <= rx0 < rx1 <= 1.0 and 0.0 <= ry0 < ry1 <= 1.0):
            raise ValueError(f"Invalid fractional region {region!r}; expected 0 <= x0 < x1 <= 1, 0 <= y0 < y1 <= 1")
        x0 = max(0, min(width - 1, int(round(rx0 * width))))
        y0 = max(0, min(height - 1, int(round(ry0 * height))))
        x1 = max(x0 + 1, min(width, int(round(rx1 * width))))
        y1 = max(y0 + 1, min(height, int(round(ry1 * height))))
        return (x0, y0, x1, y1)

    if not (0.0 <= rx0 < rx1 and 0.0 <= ry0 < ry1 and rx0 < width and ry0 < height):
        raise ValueError(f"Invalid pixel region {region!r} for image {(width, height)}")
    x0 = max(0, min(width - 1, int(round(rx0))))
    y0 = max(0, min(height - 1, int(round(ry0))))
    x1 = max(x0 + 1, min(width, int(round(rx1))))
    y1 = max(y0 + 1, min(height, int(round(ry1))))
    return (x0, y0, x1, y1)


def image_stats(
    width: int,
    height: int,
    rgb: bytes,
    *,
    bg_threshold: int = 24,
    region: Optional[tuple[float, float, float, float]] = None,
    force_pure: bool = False,
) -> dict[str, Any]:
    """Compute RGB channel ranges, mean luminance, luma std-dev, and non-background pixel ratio."""
    x0, y0, x1, y1 = _iter_region_indices(width, height, region)
    count = (x1 - x0) * (y1 - y0)
    if count <= 0:
        raise ValueError("Empty image region for image_stats")

    if (
        not force_pure
        and PILImage is not None
        and PILImageChops is not None
        and PILImageStat is not None
    ):
        img = PILImage.frombytes("RGB", (width, height), rgb)
        if region is not None:
            img = img.crop((x0, y0, x1, y1))
        st = PILImageStat.Stat(img)
        rb, gb, bb = img.split()
        max_rgb = PILImageChops.lighter(PILImageChops.lighter(rb, gb), bb)
        non_bg = int(sum(max_rgb.histogram()[bg_threshold + 1 :]))
        luma_img = img.convert("L", matrix=(0.2126, 0.7152, 0.0722, 0.0))
        lst = PILImageStat.Stat(luma_img)
        (r_min, r_max), (g_min, g_max), (b_min, b_max) = st.extrema
        return {
            "width": width,
            "height": height,
            "region": (x0, y0, x1, y1),
            "pixel_count": count,
            "r_mean": float(st.mean[0]),
            "g_mean": float(st.mean[1]),
            "b_mean": float(st.mean[2]),
            "r_min": int(r_min),
            "r_max": int(r_max),
            "g_min": int(g_min),
            "g_max": int(g_max),
            "b_min": int(b_min),
            "b_max": int(b_max),
            "luma_mean": float(lst.mean[0]),
            "luma_std": float(lst.stddev[0]),
            "non_bg_count": non_bg,
            "non_bg_ratio": non_bg / count,
        }

    r_sum = g_sum = b_sum = 0
    r_min = g_min = b_min = 255
    r_max = g_max = b_max = 0
    luma_sum = 0.0
    luma_sq_sum = 0.0
    non_bg = 0

    for y in range(y0, y1):
        row_base = y * width * 3
        for x in range(x0, x1):
            idx = row_base + x * 3
            r = rgb[idx]
            g = rgb[idx + 1]
            b = rgb[idx + 2]
            r_sum += r
            g_sum += g
            b_sum += b
            if r < r_min:
                r_min = r
            if r > r_max:
                r_max = r
            if g < g_min:
                g_min = g
            if g > g_max:
                g_max = g
            if b < b_min:
                b_min = b
            if b > b_max:
                b_max = b
            if r > bg_threshold or g > bg_threshold or b > bg_threshold:
                non_bg += 1
            luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
            luma_sum += luma
            luma_sq_sum += luma * luma

    luma_mean = luma_sum / count
    luma_var = max(0.0, (luma_sq_sum / count) - (luma_mean * luma_mean))
    return {
        "width": width,
        "height": height,
        "region": (x0, y0, x1, y1),
        "pixel_count": count,
        "r_mean": r_sum / count,
        "g_mean": g_sum / count,
        "b_mean": b_sum / count,
        "r_min": r_min,
        "r_max": r_max,
        "g_min": g_min,
        "g_max": g_max,
        "b_min": b_min,
        "b_max": b_max,
        "luma_mean": luma_mean,
        "luma_std": math.sqrt(luma_var),
        "non_bg_count": non_bg,
        "non_bg_ratio": non_bg / count,
    }


def _as_rgb_tuple(
    img: bytes | tuple[int, int, bytes],
    *,
    force_pure: bool = False,
) -> tuple[int, int, bytes]:
    if isinstance(img, (bytes, bytearray, memoryview)):
        return decode_png_rgb(bytes(img), force_pure=force_pure)
    return img


def images_diff(
    img_a: bytes | tuple[int, int, bytes],
    img_b: bytes | tuple[int, int, bytes],
    *,
    pixel_threshold: int = 12,
    region: Optional[tuple[float, float, float, float]] = None,
    force_pure: bool = False,
) -> dict[str, Any]:
    """Compare two PNGs or `(width, height, rgb)` buffers."""
    wa, ha, ra = _as_rgb_tuple(img_a, force_pure=force_pure)
    wb, hb, rb = _as_rgb_tuple(img_b, force_pure=force_pure)
    if (wa, ha) != (wb, hb):
        raise ValueError(f"Image size mismatch: {(wa, ha)} != {(wb, hb)}")

    x0, y0, x1, y1 = _iter_region_indices(wa, ha, region)
    count = (x1 - x0) * (y1 - y0)
    if count <= 0:
        raise ValueError("Empty region for images_diff")

    if (
        not force_pure
        and PILImage is not None
        and PILImageChops is not None
        and PILImageStat is not None
    ):
        ia = PILImage.frombytes("RGB", (wa, ha), ra)
        ib = PILImage.frombytes("RGB", (wb, hb), rb)
        if region is not None:
            ia = ia.crop((x0, y0, x1, y1))
            ib = ib.crop((x0, y0, x1, y1))
        sa = PILImageStat.Stat(ia)
        sb = PILImageStat.Stat(ib)
        diff_img = PILImageChops.difference(ia, ib)
        dst = PILImageStat.Stat(diff_img)
        dr, dg, db = diff_img.split()
        max_d = PILImageChops.lighter(PILImageChops.lighter(dr, dg), db)
        changed = int(sum(max_d.histogram()[pixel_threshold + 1 :]))
        max_chan = max(int(hi) for _, hi in dst.extrema)
        return {
            "width": wa,
            "height": ha,
            "region": (x0, y0, x1, y1),
            "pixel_count": count,
            "mean_abs_diff": float(sum(dst.sum)) / (count * 3.0),
            "max_channel_diff": max_chan,
            "changed_pixels": changed,
            "changed_ratio": changed / count,
            "delta_r_mean": float(sb.mean[0] - sa.mean[0]),
            "delta_g_mean": float(sb.mean[1] - sa.mean[1]),
            "delta_b_mean": float(sb.mean[2] - sa.mean[2]),
        }

    abs_diff_sum = 0
    max_channel_diff = 0
    changed_pixels = 0
    dr_signed_sum = 0
    dg_signed_sum = 0
    db_signed_sum = 0

    for y in range(y0, y1):
        row_base = y * wa * 3
        for x in range(x0, x1):
            idx = row_base + x * 3
            dr = rb[idx] - ra[idx]
            dg = rb[idx + 1] - ra[idx + 1]
            db = rb[idx + 2] - ra[idx + 2]
            dr_signed_sum += dr
            dg_signed_sum += dg
            db_signed_sum += db
            adr = abs(dr)
            adg = abs(dg)
            adb = abs(db)
            abs_diff_sum += adr + adg + adb
            pix_max = max(adr, adg, adb)
            if pix_max > max_channel_diff:
                max_channel_diff = pix_max
            if pix_max > pixel_threshold:
                changed_pixels += 1

    return {
        "width": wa,
        "height": ha,
        "region": (x0, y0, x1, y1),
        "pixel_count": count,
        "mean_abs_diff": abs_diff_sum / (count * 3.0),
        "max_channel_diff": max_channel_diff,
        "changed_pixels": changed_pixels,
        "changed_ratio": changed_pixels / count,
        "delta_r_mean": dr_signed_sum / count,
        "delta_g_mean": dg_signed_sum / count,
        "delta_b_mean": db_signed_sum / count,
    }


def assert_non_blank_render(
    png_bytes: bytes,
    *,
    min_luma_std: float = 5.0,
    min_non_bg_ratio: float = 0.02,
    bg_threshold: int = 24,
    region: Optional[tuple[float, float, float, float]] = None,
    center_3d: bool = True,
    center_region: tuple[float, float, float, float] = DEFAULT_CENTER_3D_REGION,
    force_pure: bool = False,
) -> dict[str, Any]:
    """Decode compositor screenshot and assert rendered image (and center 3D viewport) is non-blank."""
    w, h, rgb = decode_png_rgb(png_bytes, force_pure=force_pure)
    stats = image_stats(
        w,
        h,
        rgb,
        bg_threshold=bg_threshold,
        region=region,
        force_pure=force_pure,
    )
    if stats["luma_std"] < min_luma_std:
        raise AssertionError(
            f"Rendered frame looks blank/flat: luma_std={stats['luma_std']:.2f} < {min_luma_std} "
            f"(luma_mean={stats['luma_mean']:.2f}, non_bg_ratio={stats['non_bg_ratio']:.4f})"
        )
    if stats["non_bg_ratio"] < min_non_bg_ratio:
        raise AssertionError(
            f"Rendered frame has too few lit pixels: non_bg_ratio={stats['non_bg_ratio']:.4f} < {min_non_bg_ratio} "
            f"(luma_std={stats['luma_std']:.2f})"
        )
    if center_3d and region is None:
        center_stats = image_stats(
            w,
            h,
            rgb,
            bg_threshold=bg_threshold,
            region=center_region,
            force_pure=force_pure,
        )
        if center_stats["luma_std"] < min_luma_std:
            raise AssertionError(
                f"Center 3D viewport looks blank/flat (possible dead <canvas> behind DOM HUD): "
                f"luma_std={center_stats['luma_std']:.2f} < {min_luma_std} "
                f"(center_region={center_region}, luma_mean={center_stats['luma_mean']:.2f}, "
                f"non_bg_ratio={center_stats['non_bg_ratio']:.4f})"
            )
        if center_stats["non_bg_ratio"] < min_non_bg_ratio:
            raise AssertionError(
                f"Center 3D viewport has too few lit pixels (possible dead <canvas> behind DOM HUD): "
                f"non_bg_ratio={center_stats['non_bg_ratio']:.4f} < {min_non_bg_ratio} "
                f"(center_region={center_region}, luma_std={center_stats['luma_std']:.2f})"
            )
        stats["center_region_stats"] = center_stats
    return stats


def assert_3d_canvas_rendered(
    png_bytes: bytes,
    *,
    center_region: tuple[float, float, float, float] = DEFAULT_CENTER_3D_REGION,
    min_luma_std: float = 5.0,
    min_non_bg_ratio: float = 0.02,
    bg_threshold: int = 24,
    force_pure: bool = False,
) -> dict[str, Any]:
    """Assert the HUD-excluded center 3D viewport contains genuinely rendered 3D pixels."""
    return assert_non_blank_render(
        png_bytes,
        min_luma_std=min_luma_std,
        min_non_bg_ratio=min_non_bg_ratio,
        bg_threshold=bg_threshold,
        region=center_region,
        center_3d=False,
        force_pure=force_pure,
    )


def assert_frames_differ(
    png_a: bytes,
    png_b: bytes,
    *,
    min_mean_abs_diff: Optional[float] = None,
    min_changed_ratio: Optional[float] = None,
    pixel_threshold: int = 12,
    region: Optional[tuple[float, float, float, float]] = None,
    force_pure: bool = False,
) -> dict[str, Any]:
    """Assert two rendered frames differ measurably."""
    diff = images_diff(
        png_a,
        png_b,
        pixel_threshold=pixel_threshold,
        region=region,
        force_pure=force_pure,
    )
    if min_mean_abs_diff is not None or min_changed_ratio is not None:
        if min_mean_abs_diff is not None and diff["mean_abs_diff"] < min_mean_abs_diff:
            raise AssertionError(
                f"Frames do not differ sufficiently: mean_abs_diff={diff['mean_abs_diff']:.3f} < {min_mean_abs_diff} "
                f"(changed_ratio={diff['changed_ratio']:.4f}, max_channel_diff={diff['max_channel_diff']})"
            )
        if min_changed_ratio is not None and diff["changed_ratio"] < min_changed_ratio:
            raise AssertionError(
                f"Changed pixel ratio too low: changed_ratio={diff['changed_ratio']:.4f} < {min_changed_ratio} "
                f"(mean_abs_diff={diff['mean_abs_diff']:.3f})"
            )
        return diff

    area_ratio = diff["pixel_count"] / max(1, diff["width"] * diff["height"])
    if region is not None and area_ratio <= 0.25:
        eff_mean = 1.0
        eff_ratio = 0.005
    else:
        eff_mean = 0.25
        eff_ratio = 0.001

    if diff["mean_abs_diff"] < eff_mean and diff["changed_ratio"] < eff_ratio:
        raise AssertionError(
            f"Frames do not differ sufficiently: mean_abs_diff={diff['mean_abs_diff']:.3f} (< {eff_mean}) "
            f"and changed_ratio={diff['changed_ratio']:.4f} (< {eff_ratio}); "
            f"max_channel_diff={diff['max_channel_diff']}"
        )
    return diff


# ---------------------------------------------------------------------------
# Per-page runtime guards (errors, console, local HTTP, WebGL context lost)
# ---------------------------------------------------------------------------


@dataclass
class PageGuard:
    """Attaches listeners to a Playwright Page before navigation to enforce global invariants."""

    local_origin: str
    abort_fonts: bool = False
    abort_sounds: bool = False
    page_errors: list[str] = field(default_factory=list)
    console_errors: list[dict[str, str]] = field(default_factory=list)
    console_warnings: list[dict[str, str]] = field(default_factory=list)
    ignored_console_errors: list[dict[str, str]] = field(default_factory=list)
    bad_local_responses: list[dict[str, Any]] = field(default_factory=list)
    local_responses: list[dict[str, Any]] = field(default_factory=list)
    local_request_failures: list[dict[str, str]] = field(default_factory=list)
    aborted_media_requests: list[dict[str, str]] = field(default_factory=list)
    _attached: bool = False

    def attach(self, page: Page) -> None:
        if self._attached:
            return
        self._attached = True
        page.on("pageerror", self._on_pageerror)
        page.on("console", self._on_console)
        page.on("response", self._on_response)
        page.on("requestfailed", self._on_request_failed)

    def _is_expected_abort_url(self, url: str) -> bool:
        if self.abort_fonts and _FONT_URL_RE.match(url):
            return True
        if self.abort_sounds and _SOUND_URL_RE.search(url):
            return True
        return False

    def _is_local_url(self, url: str) -> bool:
        if url.startswith(self.local_origin):
            return True
        return bool(_LOCAL_ORIGIN_RE.match(url))

    def _on_pageerror(self, err: Any) -> None:
        self.page_errors.append(str(err))

    def _on_console(self, msg: ConsoleMessage) -> None:
        loc = ""
        try:
            loc = str(msg.location.get("url", "")) if msg.location else ""
        except Exception:
            loc = ""
        entry = {"type": msg.type, "text": msg.text, "url": loc}
        if msg.type == "error":
            if (
                (self.abort_fonts or self.abort_sounds)
                and "Failed to load resource" in msg.text
                and (loc == "" or self._is_expected_abort_url(loc))
            ):
                # Note: When route.abort() blocks external fonts or intentionally aborted
                # audio files, Chromium may emit `Failed to load resource: net::ERR_FAILED`.
                # Only suppress when the test explicitly enabled abort_fonts / abort_sounds
                # and the location is empty or matches the aborted URL pattern.
                if loc == "" and "net::ERR_FAILED" in msg.text:
                    self.ignored_console_errors.append(entry)
                    return
                if loc != "" and self._is_expected_abort_url(loc):
                    self.ignored_console_errors.append(entry)
                    return
            self.console_errors.append(entry)
        elif msg.type == "warning":
            self.console_warnings.append(entry)

    def _on_response(self, response: Response) -> None:
        url = response.url
        if not self._is_local_url(url):
            return
        status = response.status
        content_type = response.headers.get("content-type", "")
        rec = {"url": url, "status": status, "content_type": content_type}
        self.local_responses.append(rec)
        if status >= 400 and not (self.abort_sounds and _SOUND_URL_RE.search(url)):
            self.bad_local_responses.append(rec)

    def _on_request_failed(self, request: Request) -> None:
        url = request.url
        if not self._is_local_url(url):
            return
        if self.abort_sounds and _SOUND_URL_RE.search(url):
            return
        failure = str(request.failure or "unknown")
        if failure == "net::ERR_ABORTED" and (
            request.resource_type == "media" or _SOUND_URL_RE.search(url)
        ):
            self.aborted_media_requests.append({"url": url, "failure": failure})
            return
        self.local_request_failures.append({"url": url, "failure": failure})

    def get_deprecation_issues(self) -> list[str]:
        issues: list[str] = []
        for entry in self.console_errors + self.console_warnings:
            text = entry["text"]
            for tok in THREEJS_DEPRECATION_TOKENS:
                if tok in text:
                    issues.append(f"[{entry['type']}] {text}")
                    break
        return issues


# ---------------------------------------------------------------------------
# Per-test isolated BrowserContext + Page + __JANKEN_3D__ + FPS helpers
# ---------------------------------------------------------------------------


class AppHandle:
    """Isolated per-test browser context, page, guard, and 3D/DOM interaction helpers."""

    def __init__(
        self,
        *,
        browser: Browser,
        base_url: str,
        local_origin: str,
        viewport: Optional[dict[str, int]] = None,
        save_data: Optional[dict[str, Any]] = None,
        raw_storage: Optional[dict[str, str]] = None,
        legacy_2d_data: Optional[dict[str, Any] | str] = None,
        abort_fonts: bool = False,
        allow_font_abort: Optional[bool] = None,
        abort_sounds: bool = False,
        fail_set_item: bool = False,
        audio_spy: bool = False,
        auto_assert_clean: bool = True,
        require_3d_bridge: bool = True,
    ) -> None:
        self.browser = browser
        self.base_url = base_url
        self.local_origin = local_origin
        self.viewport = dict(viewport or DEFAULT_VIEWPORT)
        self.abort_fonts = bool(abort_fonts)
        self.allow_font_abort = (
            self.abort_fonts if allow_font_abort is None else bool(allow_font_abort)
        )
        self.abort_sounds = bool(abort_sounds)
        self.audio_spy = bool(audio_spy)
        self._auto_assert_clean = bool(auto_assert_clean)
        self._require_3d_bridge = bool(require_3d_bridge)

        self.context: BrowserContext = self.browser.new_context(viewport=self.viewport)
        self._install_routes()

        self.context.add_init_script(_WEBGL_TRAP_INIT_JS)
        if audio_spy:
            self.context.add_init_script(_AUDIO_SPY_INIT_JS)

        seed_js = _build_seed_init_js(
            save_data=save_data,
            raw_storage=raw_storage,
            legacy_2d_data=legacy_2d_data,
        )
        if seed_js:
            self.context.add_init_script(seed_js)

        if fail_set_item:
            self.context.add_init_script(_FAIL_SET_ITEM_INIT_JS)

        self.page: Page = self.context.new_page()
        self.guard = PageGuard(
            local_origin=self.local_origin,
            abort_fonts=self.allow_font_abort,
            abort_sounds=self.abort_sounds,
        )
        self.guard.attach(self.page)
        self._closed = False

    def _install_routes(self) -> None:
        def _handle_font_route(route: Route) -> None:
            if self.abort_fonts:
                route.abort()
            else:
                route.fulfill(status=200, content_type="text/css; charset=utf-8", body="")

        self.context.route(_FONT_URL_RE, _handle_font_route)

        if self.abort_sounds:
            self.context.route(_SOUND_URL_RE, lambda route: route.abort())

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            try:
                self.context.close()
            except Exception:
                pass

    def __enter__(self) -> "AppHandle":
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        clean_error: Optional[BaseException] = None
        try:
            if exc_type is None and self._auto_assert_clean and not self._closed:
                self.assert_clean(check_3d_bridge=self._require_3d_bridge)
        except BaseException as exc_clean:
            clean_error = exc_clean
        finally:
            self.close()
        if clean_error is not None:
            raise clean_error

    # ---- Navigation & readiness ----

    def goto_app(
        self,
        *,
        url: Optional[str] = None,
        wait_ready: bool = True,
        require_3d_bridge: bool = True,
        timeout_ms: int = 40_000,
    ) -> None:
        self._require_3d_bridge = bool(require_3d_bridge)
        target = url or self.base_url
        self.page.goto(target, wait_until="domcontentloaded", timeout=timeout_ms)
        if not wait_ready:
            return

        if require_3d_bridge:
            self.wait_for_3d_ready(timeout_ms=timeout_ms)
        else:
            self.page.wait_for_function(
                "() => { const el = document.querySelector('#root, #app'); return Boolean(el && el.innerHTML.trim().length > 0); }",
                timeout=timeout_ms,
            )

    def wait_for_3d_ready(self, *, timeout_ms: int = 40_000) -> None:
        self.page.wait_for_function(
            "() => { const r = document.querySelector('#root'); return Boolean(r && r.innerHTML.trim().length > 0); }",
            timeout=timeout_ms,
        )
        has_bridge = self.has_3d_bridge()
        if not has_bridge:
            try:
                self.page.wait_for_function(
                    "() => Boolean(window.__JANKEN_3D__ && document.querySelector('canvas'))",
                    timeout=min(timeout_ms, 25_000),
                )
            except Exception as exc:
                raise AssertionError(
                    "window.__JANKEN_3D__ bridge or <canvas> is missing after loading docs/. "
                    "Strict E2E tests require the 3D build with window.__JANKEN_3D__ exposed."
                ) from exc

        self.page.wait_for_function(
            """() => {
              if (!window.__JANKEN_3D__) return false;
              const m = window.__JANKEN_3D__.getRenderMetrics();
              return Boolean(
                m &&
                m.width > 0 &&
                m.height > 0 &&
                !m.contextLost &&
                (m.calls > 0 || m.updatedAtMs > 0)
              );
            }""",
            timeout=timeout_ms,
        )
        self.wait_frames(2)

    def reload(
        self,
        *,
        wait_ready: bool = True,
        require_3d_bridge: bool = True,
        timeout_ms: int = 40_000,
    ) -> None:
        self._require_3d_bridge = bool(require_3d_bridge)
        self.page.reload(wait_until="domcontentloaded", timeout=timeout_ms)
        if not wait_ready:
            return
        if require_3d_bridge:
            self.wait_for_3d_ready(timeout_ms=timeout_ms)
        else:
            self.page.wait_for_function(
                "() => { const el = document.querySelector('#root, #app'); return Boolean(el && el.innerHTML.trim().length > 0); }",
                timeout=timeout_ms,
            )

    def dismiss_story_modal(self, *, timeout_ms: int = 5_000) -> None:
        """Dismiss the Story Intro modal by clicking its real DOM action button."""
        btn = self.page.get_by_role("button", name="反撃開始！")
        btn.wait_for(state="visible", timeout=timeout_ms)
        btn.click()
        self.wait_until(
            lambda: self.get_state()["uiMode"] == "playing"
            and self.get_state().get("activeModal", "none") == "none",
            timeout_ms=timeout_ms,
            description="story modal dismissal into playing mode",
        )

    # ---- window.__JANKEN_3D__ wrappers ----

    def has_3d_bridge(self) -> bool:
        return bool(self.page.evaluate("() => Boolean(window.__JANKEN_3D__)"))

    def _require_bridge(self) -> None:
        if not self.has_3d_bridge():
            raise AssertionError("window.__JANKEN_3D__ is not mounted on window")

    def get_state(self) -> dict[str, Any]:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.getState()")

    def set_player_pose(
        self,
        x: Optional[float] = None,
        y: Optional[float] = None,
        z: Optional[float] = None,
        yaw: Optional[float] = None,
        pitch: Optional[float] = None,
        *,
        pose: Optional[dict[str, float]] = None,
        wait_frames_count: int = 2,
    ) -> dict[str, Any]:
        self._require_bridge()
        payload: dict[str, float] = {}
        if pose is not None:
            payload.update({k: float(v) for k, v in pose.items()})
        if x is not None:
            payload["x"] = float(x)
        if y is not None:
            payload["y"] = float(y)
        if z is not None:
            payload["z"] = float(z)
        if yaw is not None:
            payload["yaw"] = float(yaw)
        if pitch is not None:
            payload["pitch"] = float(pitch)
        result = self.page.evaluate(
            "(p) => window.__JANKEN_3D__.setPlayerPose(p)",
            payload,
        )
        if wait_frames_count > 0:
            self.wait_frames(wait_frames_count)
        return result

    def get_interactables(self) -> dict[str, Any]:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.getInteractables()")

    def interact(self, target_id: Optional[str] = None) -> Any:
        self._require_bridge()
        if target_id is None:
            return self.page.evaluate("() => window.__JANKEN_3D__.interact()")
        return self.page.evaluate("(id) => window.__JANKEN_3D__.interact(id)", target_id)

    def play_cabinet(self, machine_id: int, hand: str) -> Any:
        self._require_bridge()
        return self.page.evaluate(
            "([id, h]) => window.__JANKEN_3D__.playCabinet(id, h)",
            [int(machine_id), str(hand)],
        )

    def collect_floor_coin(self, coin_id: int) -> Any:
        self._require_bridge()
        return self.page.evaluate(
            "(id) => window.__JANKEN_3D__.collectFloorCoin(id)",
            int(coin_id),
        )

    def claim_lucky(self) -> Any:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.claimLucky()")

    def open_terminal(self) -> Any:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.openTerminal()")

    def close_terminal(self) -> Any:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.closeTerminal()")

    def get_render_metrics(self) -> dict[str, Any]:
        self._require_bridge()
        return self.page.evaluate("() => window.__JANKEN_3D__.getRenderMetrics()")

    def aim_at(
        self,
        tx: float,
        ty: float,
        tz: float,
        *,
        px: Optional[float] = None,
        py: Optional[float] = None,
        pz: Optional[float] = None,
        wait_frames_count: int = 2,
    ) -> dict[str, Any]:
        """Point the player camera directly at `(tx, ty, tz)` using exact YXZ Euler math."""
        if px is None or py is None or pz is None:
            pose_now = self.get_state()["game"]["playerPose"]
            px = float(pose_now["x"]) if px is None else float(px)
            py = float(pose_now["y"]) if py is None else float(py)
            pz = float(pose_now["z"]) if pz is None else float(pz)
        yaw, pitch = compute_aim_angles(px, py, pz, float(tx), float(ty), float(tz))
        return self.set_player_pose(
            x=px,
            y=py,
            z=pz,
            yaw=yaw,
            pitch=pitch,
            wait_frames_count=wait_frames_count,
        )

    # ---- Keyboard, mouse, timing & storage helpers ----

    def wait_frames(self, count: int = 2) -> None:
        self.page.evaluate(
            """(n) => new Promise((resolve) => {
              let remaining = Math.max(1, Number(n) || 1);
              const step = () => {
                remaining -= 1;
                if (remaining <= 0) resolve();
                else requestAnimationFrame(step);
              };
              requestAnimationFrame(step);
            })""",
            int(count),
        )

    def hold_key(
        self,
        key: str,
        duration_ms: int = 300,
        *,
        min_frames: int = 0,
    ) -> None:
        self.page.keyboard.down(key)
        try:
            if duration_ms > 0:
                self.page.wait_for_timeout(duration_ms)
            if min_frames > 0:
                self.wait_frames(min_frames)
        finally:
            self.page.keyboard.up(key)
        self.wait_frames(2)

    def hold_keys(
        self,
        keys: Sequence[str],
        duration_ms: int = 300,
        *,
        min_frames: int = 0,
    ) -> None:
        pressed: list[str] = []
        try:
            for k in keys:
                self.page.keyboard.down(k)
                pressed.append(k)
            if duration_ms > 0:
                self.page.wait_for_timeout(duration_ms)
            if min_frames > 0:
                self.wait_frames(min_frames)
        finally:
            for k in reversed(pressed):
                self.page.keyboard.up(k)
        self.wait_frames(2)

    def press_key(self, key: str, settle_ms: int = 80) -> None:
        self.page.keyboard.press(key)
        if settle_ms > 0:
            self.page.wait_for_timeout(settle_ms)
        self.wait_frames(1)

    def _canvas_center(self) -> tuple[float, float]:
        canvas = self.page.locator("canvas").first
        box = canvas.bounding_box()
        if not box or box["width"] <= 0 or box["height"] <= 0:
            vp = self.page.viewport_size or self.viewport
            return (vp["width"] / 2.0, vp["height"] / 2.0)
        return (box["x"] + box["width"] / 2.0, box["y"] + box["height"] / 2.0)

    def click_canvas_center(self, *, button: str = "left", settle_ms: int = 100) -> None:
        if self.is_pointer_locked():
            self.page.mouse.down(button=button)  # type: ignore[arg-type]
            self.page.mouse.up(button=button)  # type: ignore[arg-type]
        else:
            cx, cy = self._canvas_center()
            self.page.mouse.click(cx, cy, button=button)  # type: ignore[arg-type]
        if settle_ms > 0:
            self.page.wait_for_timeout(settle_ms)
        self.wait_frames(1)

    def drag_canvas(
        self,
        dx: float,
        dy: float,
        *,
        steps: int = 10,
        start_x: Optional[float] = None,
        start_y: Optional[float] = None,
        settle_ms: int = 80,
    ) -> None:
        cx, cy = self._canvas_center()
        sx = cx if start_x is None else float(start_x)
        sy = cy if start_y is None else float(start_y)
        self.page.mouse.move(sx, sy)
        self.page.mouse.down()
        try:
            self.page.mouse.move(sx + dx, sy + dy, steps=max(2, int(steps)))
        finally:
            self.page.mouse.up()
        if settle_ms > 0:
            self.page.wait_for_timeout(settle_ms)
        self.wait_frames(2)

    def wait_until(
        self,
        predicate: Callable[[], T],
        *,
        timeout_ms: int = 5_000,
        poll_ms: int = 80,
        description: str = "condition",
    ) -> T:
        deadline = time.monotonic() + (timeout_ms / 1000.0)
        last_exc: Optional[Exception] = None
        while True:
            try:
                value = predicate()
                if value:
                    return value
                last_exc = None
            except Exception as exc:
                last_exc = exc
            if time.monotonic() >= deadline:
                detail = f" (last exception: {last_exc})" if last_exc else ""
                raise AssertionError(f"Timed out after {timeout_ms}ms waiting for {description}{detail}")
            self.page.wait_for_timeout(poll_ms)

    @contextmanager
    def hide_dom_overlays(self) -> Iterator[None]:
        """Hide DOM overlays (HUD, vignette, popups, toasts, dialogs) while keeping layout & <canvas> intact."""
        style_id = "__e2e_hide_dom_overlays"
        css_rules = """
          body > *:not(#root):not(canvas):not(:has(canvas)):not(style):not(script),
          body > *:not(#root):not(canvas):not(:has(canvas)):not(style):not(script) *,
          #root > *:not(canvas):not(:has(canvas)):not(style):not(script),
          #root > *:not(canvas):not(:has(canvas)):not(style):not(script) *,
          #root > * > *:not(canvas):not(:has(canvas)):not(style):not(script),
          #root > * > *:not(canvas):not(:has(canvas)):not(style):not(script) *,
          #root > * > * > *:not(canvas):not(:has(canvas)):not(style):not(script),
          #root > * > * > *:not(canvas):not(:has(canvas)):not(style):not(script) *,
          #root > * > * > * > *:not(canvas):not(:has(canvas)):not(style):not(script),
          #root > * > * > * > *:not(canvas):not(:has(canvas)):not(style):not(script) *,
          [data-e2e-hide-overlay="1"],
          [data-e2e-hide-overlay="1"] * {
            visibility: hidden !important;
          }
        """
        try:
            check = self.page.evaluate(
                """([styleId, cssText]) => {
                  let styleEl = document.getElementById(styleId);
                  if (!styleEl) {
                    styleEl = document.createElement('style');
                    styleEl.id = styleId;
                    (document.head || document.documentElement).appendChild(styleEl);
                  }
                  styleEl.textContent = cssText;

                  const canvas = document.querySelector('canvas');
                  if (!canvas) {
                    return { ok: false, reason: 'missing_canvas' };
                  }
                  const canvasRect = canvas.getBoundingClientRect();
                  const canvasStyle = window.getComputedStyle(canvas);
                  if (
                    canvasRect.width <= 0 ||
                    canvasRect.height <= 0 ||
                    canvasStyle.display === 'none' ||
                    canvasStyle.visibility !== 'visible'
                  ) {
                    return {
                      ok: false,
                      reason: 'canvas_not_visible',
                      visibility: canvasStyle.visibility,
                      display: canvasStyle.display,
                      width: canvasRect.width,
                      height: canvasRect.height,
                    };
                  }

                  // Tag any still-visible non-canvas sibling subtree along the canvas ancestor chain
                  const ancestorSet = new Set();
                  let cur = canvas;
                  while (cur) {
                    ancestorSet.add(cur);
                    cur = cur.parentElement;
                  }
                  const tagged = [];
                  cur = canvas;
                  while (cur && cur !== document.documentElement) {
                    const parent = cur.parentElement;
                    if (parent) {
                      for (const sib of Array.from(parent.children)) {
                        if (
                          sib === cur ||
                          ancestorSet.has(sib) ||
                          sib.tagName === 'STYLE' ||
                          sib.tagName === 'SCRIPT' ||
                          sib.querySelector('canvas')
                        ) {
                          continue;
                        }
                        const sibSt = window.getComputedStyle(sib);
                        if (sibSt.visibility !== 'hidden' && sibSt.display !== 'none') {
                          sib.setAttribute('data-e2e-hide-overlay', '1');
                          tagged.push(sib.tagName);
                        }
                      }
                    }
                    cur = parent;
                  }

                  const finalCanvasVis = window.getComputedStyle(canvas).visibility;
                  const visibleOverlays = [];
                  for (const sel of ['header', 'footer', '[role="status"]', '[role="dialog"]']) {
                    for (const el of document.querySelectorAll(sel)) {
                      if (el.contains(canvas)) continue;
                      const st = window.getComputedStyle(el);
                      if (st.display !== 'none' && st.visibility !== 'hidden') {
                        visibleOverlays.push(sel);
                      }
                    }
                  }
                  return {
                    ok: finalCanvasVis === 'visible' && visibleOverlays.length === 0,
                    finalCanvasVis,
                    visibleOverlays,
                    tagged,
                  };
                }""",
                [style_id, css_rules],
            )
            if not check or not check.get("ok"):
                raise AssertionError(
                    f"hide_dom_overlays() failed DOM visibility invariant: {check}"
                )
            self.wait_frames(2)
            yield
        finally:
            try:
                if not self._closed:
                    self.page.evaluate(
                        """(styleId) => {
                          const el = document.getElementById(styleId);
                          if (el && el.parentNode) el.parentNode.removeChild(el);
                          for (const marked of document.querySelectorAll('[data-e2e-hide-overlay]')) {
                            marked.removeAttribute('data-e2e-hide-overlay');
                          }
                        }""",
                        style_id,
                    )
                    self.wait_frames(1)
            except Exception:
                pass

    def screenshot_png(
        self,
        *,
        canvas_only: bool = False,
        animations: Literal["allow", "disabled"] = "disabled",
        timeout_ms: int = 60_000,
        force_pure: bool = False,
    ) -> bytes:
        canvas_locator = self.page.locator("canvas")
        if canvas_only and canvas_locator.count() == 0:
            raise AssertionError(
                "Cannot capture canvas_only screenshot: <canvas> element is missing from DOM"
            )

        png_bytes = self.page.screenshot(
            type="png",
            animations=animations,
            timeout=timeout_ms,
        )
        if not canvas_only:
            return png_bytes

        if canvas_locator.count() == 0:
            raise AssertionError(
                "Cannot capture canvas_only screenshot: <canvas> element is missing from DOM"
            )
        canvas = canvas_locator.first
        box = canvas.bounding_box(timeout=5_000)
        if not box or box["width"] <= 0 or box["height"] <= 0:
            raise AssertionError(
                "Cannot capture canvas_only screenshot: <canvas> bounding box is missing or empty"
            )

        w, h, rgb = decode_png_rgb(png_bytes, force_pure=force_pure)
        vp = self.page.viewport_size or self.viewport
        vp_w = max(1, int(vp.get("width", w)))
        vp_h = max(1, int(vp.get("height", h)))
        scale_x = w / vp_w
        scale_y = h / vp_h

        x0 = max(0, min(w - 1, int(round(box["x"] * scale_x))))
        y0 = max(0, min(h - 1, int(round(box["y"] * scale_y))))
        x1 = max(x0 + 1, min(w, int(round((box["x"] + box["width"]) * scale_x))))
        y1 = max(y0 + 1, min(h, int(round((box["y"] + box["height"]) * scale_y))))

        if x0 == 0 and y0 == 0 and x1 == w and y1 == h:
            return png_bytes
        return _crop_png_rgb(w, h, rgb, x0, y0, x1, y1, force_pure=force_pure)

    def get_local_storage(self, key: str = STORAGE_KEY_3D) -> Optional[str]:
        return self.page.evaluate("(k) => window.localStorage.getItem(k)", key)

    def get_audio_events(self) -> list[dict[str, Any]]:
        return self.page.evaluate("() => (window.__E2E_AUDIO_EVENTS__ || []).slice()")

    def clear_audio_events(self) -> None:
        self.page.evaluate("() => { if (window.__E2E_AUDIO_EVENTS__) window.__E2E_AUDIO_EVENTS__.length = 0; }")

    def get_webgl_lost_events(self) -> list[dict[str, Any]]:
        return self.page.evaluate("() => (window.__E2E_WEBGL_LOST_EVENTS__ || []).slice()")

    def is_pointer_locked(self) -> bool:
        return bool(self.page.evaluate("() => document.pointerLockElement !== null"))

    # ---- Global per-test invariants ----

    def assert_clean(
        self,
        *,
        check_3d_bridge: bool = True,
        check_deprecations: bool = True,
    ) -> None:
        failures: list[str] = []
        if self.guard.page_errors:
            failures.append(f"pageerror({len(self.guard.page_errors)}): {self.guard.page_errors}")
        if self.guard.console_errors:
            failures.append(
                f"console.error({len(self.guard.console_errors)}): {self.guard.console_errors}"
            )
        if self.guard.bad_local_responses:
            failures.append(
                f"bad_local_responses({len(self.guard.bad_local_responses)}): {self.guard.bad_local_responses}"
            )
        if self.guard.local_request_failures:
            failures.append(
                f"local_request_failures({len(self.guard.local_request_failures)}): {self.guard.local_request_failures}"
            )

        try:
            dom_lost = self.get_webgl_lost_events()
        except Exception:
            dom_lost = []
        if dom_lost:
            failures.append(f"webglcontextlost DOM events: {dom_lost}")

        if check_3d_bridge and self.has_3d_bridge():
            metrics = self.get_render_metrics()
            if metrics.get("contextLost"):
                failures.append(f"getRenderMetrics().contextLost === true ({metrics})")

        if check_deprecations:
            dep_issues = self.guard.get_deprecation_issues()
            if dep_issues:
                failures.append(f"Three.js/React19 deprecation/error logs: {dep_issues}")

        if failures:
            raise AssertionError("Global page invariants violated:\n  - " + "\n  - ".join(failures))


# ---------------------------------------------------------------------------
# Persistent BrowserSession (1 Chromium process, relaunch every 100 tests)
# ---------------------------------------------------------------------------


class BrowserSession:
    """Persistent headless Chromium WebGL 2.0 session with periodic anti-RSS relaunch."""

    def __init__(
        self,
        *,
        headed: bool = False,
        relaunch_every: int = 100,
        launch_args: Optional[Sequence[str]] = None,
        channel: Optional[str] = "chromium",
    ) -> None:
        self.headed = headed
        self.relaunch_every = max(1, int(relaunch_every))
        self.launch_args = list(launch_args or CHROMIUM_WEBGL_ARGS)
        self.channel = channel
        self.active_channel: Optional[str] = None
        self._pw: Optional[Playwright] = None
        self._browser: Optional[Browser] = None
        self.tests_run = 0
        self.launches = 0

    def start(self) -> "BrowserSession":
        if self._pw is None:
            self._pw = sync_playwright().start()
        if self._browser is None or not self._browser.is_connected():
            if self.channel:
                try:
                    self._browser = self._pw.chromium.launch(
                        channel=self.channel,
                        headless=not self.headed,
                        args=self.launch_args,
                    )
                    self.active_channel = self.channel
                except Exception:
                    self._browser = self._pw.chromium.launch(
                        headless=not self.headed,
                        args=self.launch_args,
                    )
                    self.active_channel = None
            else:
                self._browser = self._pw.chromium.launch(
                    headless=not self.headed,
                    args=self.launch_args,
                )
                self.active_channel = None
            self.launches += 1
        return self

    def relaunch(self) -> None:
        if self._browser is not None:
            try:
                self._browser.close()
            except Exception:
                pass
            self._browser = None
        self.start()

    def ensure_ready(self) -> Browser:
        if self._pw is None or self._browser is None or not self._browser.is_connected():
            self.start()
        elif self.tests_run > 0 and (self.tests_run % self.relaunch_every) == 0:
            self.relaunch()
        assert self._browser is not None
        return self._browser

    def new_handle(
        self,
        *,
        base_url: str,
        local_origin: str,
        viewport: Optional[dict[str, int]] = None,
        save_data: Optional[dict[str, Any]] = None,
        raw_storage: Optional[dict[str, str]] = None,
        legacy_2d_data: Optional[dict[str, Any] | str] = None,
        abort_fonts: bool = False,
        allow_font_abort: Optional[bool] = None,
        abort_sounds: bool = False,
        fail_set_item: bool = False,
        audio_spy: bool = False,
        auto_assert_clean: bool = True,
        require_3d_bridge: bool = True,
    ) -> AppHandle:
        browser = self.ensure_ready()
        self.tests_run += 1
        return AppHandle(
            browser=browser,
            base_url=base_url,
            local_origin=local_origin,
            viewport=viewport,
            save_data=save_data,
            raw_storage=raw_storage,
            legacy_2d_data=legacy_2d_data,
            abort_fonts=abort_fonts,
            allow_font_abort=allow_font_abort,
            abort_sounds=abort_sounds,
            fail_set_item=fail_set_item,
            audio_spy=audio_spy,
            auto_assert_clean=auto_assert_clean,
            require_3d_bridge=require_3d_bridge,
        )

    def open_app(
        self,
        *,
        base_url: str,
        local_origin: str,
        viewport: Optional[dict[str, int]] = None,
        save_data: Optional[dict[str, Any]] = None,
        raw_storage: Optional[dict[str, str]] = None,
        legacy_2d_data: Optional[dict[str, Any] | str] = None,
        abort_fonts: bool = False,
        allow_font_abort: Optional[bool] = None,
        abort_sounds: bool = False,
        fail_set_item: bool = False,
        audio_spy: bool = False,
        auto_assert_clean: bool = True,
        auto_goto: bool = True,
        require_3d_bridge: bool = True,
        timeout_ms: int = 40_000,
    ) -> AppHandle:
        handle = self.new_handle(
            base_url=base_url,
            local_origin=local_origin,
            viewport=viewport,
            save_data=save_data,
            raw_storage=raw_storage,
            legacy_2d_data=legacy_2d_data,
            abort_fonts=abort_fonts,
            allow_font_abort=allow_font_abort,
            abort_sounds=abort_sounds,
            fail_set_item=fail_set_item,
            audio_spy=audio_spy,
            auto_assert_clean=auto_assert_clean,
            require_3d_bridge=require_3d_bridge,
        )
        if auto_goto:
            try:
                handle.goto_app(
                    require_3d_bridge=require_3d_bridge,
                    timeout_ms=timeout_ms,
                )
            except Exception:
                handle.close()
                raise
        return handle

    def close(self) -> None:
        if self._browser is not None:
            try:
                self._browser.close()
            except Exception:
                pass
            self._browser = None
        if self._pw is not None:
            try:
                self._pw.stop()
            except Exception:
                pass
            self._pw = None

    def __enter__(self) -> "BrowserSession":
        return self.start()

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.close()


@dataclass
class E2EContext:
    """Context object passed into each registered `@register_test` function."""

    session: BrowserSession
    base_url: str
    origin: str

    def open_app(
        self,
        *,
        save_data: Optional[dict[str, Any]] = None,
        raw_storage: Optional[dict[str, str]] = None,
        legacy_2d_data: Optional[dict[str, Any] | str] = None,
        viewport: Optional[dict[str, int]] = None,
        abort_fonts: bool = False,
        allow_font_abort: Optional[bool] = None,
        abort_sounds: bool = False,
        fail_set_item: bool = False,
        audio_spy: bool = False,
        auto_assert_clean: bool = True,
        auto_goto: bool = True,
        require_3d_bridge: bool = True,
        timeout_ms: int = 40_000,
    ) -> AppHandle:
        return self.session.open_app(
            base_url=self.base_url,
            local_origin=self.origin,
            viewport=viewport,
            save_data=save_data,
            raw_storage=raw_storage,
            legacy_2d_data=legacy_2d_data,
            abort_fonts=abort_fonts,
            allow_font_abort=allow_font_abort,
            abort_sounds=abort_sounds,
            fail_set_item=fail_set_item,
            audio_spy=audio_spy,
            auto_assert_clean=auto_assert_clean,
            auto_goto=auto_goto,
            require_3d_bridge=require_3d_bridge,
            timeout_ms=timeout_ms,
        )
