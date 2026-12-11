<script lang="ts">
  import type { Hand } from "../game/types";

  interface Props {
    hand: Hand | undefined;
    mode?: "idle" | "win" | "lose" | "draw";
    sizeClass?: string;
  }

  let { hand, mode = "idle", sizeClass = "w-44 h-44" }: Props = $props();

  // 17x17 LEDドットマトリクス（'#' = 点灯、'.' = 消灯ガラス球）
  // 視認性重視で指と手のひらをくっきり塗りつぶし＋非対称シルエット
  const PATTERNS: Record<Hand | "idle", readonly string[]> = {
    paper: [
      "......##.........",
      "...##.##.##......",
      "...##.##.##.##...",
      "...##.##.##.##...",
      "...##.##.##.##...",
      ".#.##.##.##.##...",
      "##.###########...",
      "##.############..",
      ".##############..",
      "..############...",
      "..###########....",
      "...#########.....",
      "...#########.....",
      "....#######......",
      "....#######......",
      ".................",
      ".................",
    ],
    rock: [
      ".................",
      "....#########....",
      "...###########...",
      "..#############..",
      "..##.##.##.##.#..",
      "..#############..",
      "..#############..",
      "..#############..",
      "...###########...",
      "...###########...",
      "....#########....",
      "....#########....",
      ".....#######.....",
      ".................",
      ".................",
      ".................",
      ".................",
    ],
    scissors: [
      "...###....###....",
      "...###....###....",
      "....###..###.....",
      "....###..###.....",
      ".....##..##......",
      ".....######......",
      "...##########....",
      "..############...",
      "..############...",
      "..############...",
      "...##########....",
      "...##########....",
      "....########.....",
      "....########.....",
      ".................",
      ".................",
      ".................",
    ],
    idle: [
      ".................",
      ".....#######.....",
      "...##.......##...",
      "..#...........#..",
      "..#...........#..",
      "...........##.#..",
      ".........##..#...",
      ".......##........",
      ".......#.........",
      ".......#.........",
      ".................",
      ".......#.........",
      ".......#.........",
      ".................",
      ".................",
      ".................",
      ".................",
    ],
  };

  const grid = $derived(PATTERNS[hand ?? "idle"]);
  const isAmber = $derived(hand === undefined || mode === "draw");
  const uid = Math.random().toString(36).slice(2, 8);
</script>

<svg
  viewBox="0 0 170 170"
  class={sizeClass}
  role="img"
  aria-label={hand ?? "待機中"}
>
  <defs>
    <!-- 消灯状態の立体ガラスLED球 -->
    <radialGradient id="led-off-{uid}" cx="35%" cy="30%" r="65%">
      <stop offset="0%" stop-color="#454c59" />
      <stop offset="45%" stop-color="#1b1f27" />
      <stop offset="100%" stop-color="#090b0f" />
    </radialGradient>

    <!-- 点灯(赤)の立体LED球 -->
    <radialGradient id="led-red-{uid}" cx="35%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="28%" stop-color="#ff6b6b" />
      <stop offset="68%" stop-color="#ef1c1c" />
      <stop offset="100%" stop-color="#7f0000" />
    </radialGradient>

    <!-- 点灯(アンバー)の立体LED球 -->
    <radialGradient id="led-amber-{uid}" cx="35%" cy="32%" r="68%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="30%" stop-color="#fde047" />
      <stop offset="70%" stop-color="#f59e0b" />
      <stop offset="100%" stop-color="#92400e" />
    </radialGradient>

    <!-- LED発光グロー -->
    <filter id="led-glow-{uid}" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="2.2" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>

  <!-- 暗いスモークアクリル背景 -->
  <circle cx="85" cy="85" r="84" fill="#07080b" />

  {#each grid as row, y}
    {#each row.split("") as cell, x}
      {@const cx = 10 * x + 5}
      {@const cy = 10 * y + 5}
      {@const dx = cx - 85}
      {@const dy = cy - 85}
      {#if dx * dx + dy * dy <= 79 * 79}
        {@const lit = cell === "#"}
        <!-- ソケットの暗いフチ -->
        <circle cx={cx} cy={cy} r="4.1" fill="#030406" />
        <!-- 立体LED球本体 -->
        <circle
          cx={cx}
          cy={cy}
          r={lit ? 3.8 : 3.4}
          fill={lit
            ? isAmber
              ? `url(#led-amber-${uid})`
              : `url(#led-red-${uid})`
            : `url(#led-off-${uid})`}
          filter={lit ? `url(#led-glow-${uid})` : undefined}
        />
        <!-- ガラスレンズの小さなスペキュラ反射 -->
        <circle
          cx={cx - 1.1}
          cy={cy - 1.1}
          r={lit ? 0.9 : 0.65}
          fill="#ffffff"
          fill-opacity={lit ? 0.75 : 0.22}
        />
      {/if}
    {/each}
  {/each}
</svg>
