import { existsSync } from "node:fs"
import { createServer, defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const server = process.env.HPFN_SERVER ?? "http://127.0.0.1:8090"
const bot = process.env.NPC_BOT_URL ?? "http://127.0.0.1:8096"

/** The dev server also serves ../landing at /gioi-thieu/, the address it has in web/. */
const landing: Plugin = {
  name: "landing",
  async configureServer({ httpServer, middlewares, config }) {
    if (!httpServer) return // vitest
    const root = `${import.meta.dirname}/../landing`
    if (!existsSync(`${root}/node_modules`)) return config.logger.warn("Landing page is off: run npm install in landing/")
    const site = await createServer({
      root,
      configFile: `${root}/vite.config.ts`,
      base: "/gioi-thieu/",
      server: { middlewareMode: true, hmr: { server: httpServer } },
    })
    httpServer.on("close", () => site.close())
    middlewares.use((req, res, next) => (req.url!.startsWith("/gioi-thieu/") ? site.middlewares(req, res, next) : next()))
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), landing],
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 0 },
  server: { proxy: { "/api/final": server, "/healthz": server, "/api/ai": bot } },
})
