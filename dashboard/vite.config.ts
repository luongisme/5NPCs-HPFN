import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const server = process.env.HPFN_SERVER ?? "http://127.0.0.1:8090"
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: {
    "/api/final": server, "/healthz": server,
    "/api/ai": process.env.NPC_BOT_URL ?? "http://127.0.0.1:8096",
  } },
})
