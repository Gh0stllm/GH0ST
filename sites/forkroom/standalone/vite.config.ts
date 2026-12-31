import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("./"),
  base: "/forkroom/",
  publicDir: here("../public/"),
  resolve: { alias: { "@": here("../") } },
  plugins: [react()],
  build: {
    outDir: here("../dist-forkroom/"),
    emptyOutDir: true,
    rolldownOptions: { output: { hashCharacters: "hex" } },
  },
});
