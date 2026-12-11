<script lang="ts">
  import type { Hand } from "../game/types";

  interface Props {
    hand: Hand | undefined;
    sizeClass?: string;
  }

  let { hand, sizeClass = "h-10 w-10" }: Props = $props();
</script>

{#if hand === "rock"}
  <!-- グー (Rock) -->
  <svg viewBox="0 0 64 64" class={sizeClass} fill="none" aria-label="グー">
    <rect x="14" y="22" width="36" height="28" rx="12" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3.5" />
    <path d="M18 28V20a4 4 0 0 1 8 0v6M26 26V18a4 4 0 0 1 8 0v8M34 26V19a4 4 0 0 1 8 0v7M42 28v-5a4 4 0 0 1 8 0v9" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
    <path d="M14 34h14a5 5 0 0 1 5 5v2a5 5 0 0 1-5 5H18" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
  </svg>
{:else if hand === "scissors"}
  <!-- チョキ (Scissors) -->
  <svg viewBox="0 0 64 64" class={sizeClass} fill="none" aria-label="チョキ">
    <path d="M22 32V12a4.5 4.5 0 0 1 9 0v18M33 30V10a4.5 4.5 0 0 1 9 0v22" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
    <path d="M16 32h30a6 6 0 0 1 6 6v6a12 12 0 0 1-12 12H26a12 12 0 0 1-12-12V36a4 4 0 0 1 4-4Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3.5" />
    <path d="M14 40h14a4 4 0 0 1 0 8H18" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
  </svg>
{:else if hand === "paper"}
  <!-- パー (Paper) -->
  <svg viewBox="0 0 64 64" class={sizeClass} fill="none" aria-label="パー">
    <path d="M16 33V16a3.5 3.5 0 0 1 7 0v14M23 30V10a3.5 3.5 0 0 1 7 0v20M30 30V9a3.5 3.5 0 0 1 7 0v21M37 31V14a3.5 3.5 0 0 1 7 0v19M44 36l6-7a3.5 3.5 0 0 1 5.5 4.3L48 45" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M16 33v9a14 14 0 0 0 28 4l4-5H22" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
{:else}
  <!-- 未選択 (?) -->
  <svg viewBox="0 0 64 64" class={sizeClass} fill="none" aria-label="未定">
    <circle cx="32" cy="32" r="22" stroke="currentColor" stroke-width="3.5" stroke-dasharray="6 4" />
    <path d="M25 25a7 7 0 0 1 13.5 2.5c0 4.5-6.5 5.5-6.5 10" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
    <circle cx="32" cy="45" r="2.2" fill="currentColor" />
  </svg>
{/if}
