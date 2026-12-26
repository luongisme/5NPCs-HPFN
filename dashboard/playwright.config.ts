import { defineConfig } from "@playwright/test"

// Dùng Chrome có sẵn trên máy. Các bài cần kết quả thật đòi hpfn-web chạy ở cổng 8090.
export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e-results",
  timeout: 120_000,
  workers: 2,
  use: { baseURL: "http://localhost:5174", channel: "chrome", actionTimeout: 10_000, screenshot: "only-on-failure" },
  webServer: { command: "npx vite --port 5174 --strictPort", url: "http://localhost:5174", reuseExistingServer: true },
})
