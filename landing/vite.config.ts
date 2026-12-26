import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

// Built next to the dashboard (web/), so build the dashboard first: its build empties web/.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../web/gioi-thieu", emptyOutDir: true },
})
