import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  base: "/Hermes-Agent-Test3/",
  plugins: [svelte(), tailwindcss()],
  build: {
    outDir: "docs",
    emptyOutDir: true,
  },
});
