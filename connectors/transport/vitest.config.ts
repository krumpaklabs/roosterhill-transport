import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { workerTests } from "../../scripts/worker-tests";

// Tests run inside the Workers runtime (Miniflare), with this Connector's own wrangler config.
export default defineConfig({
  test: workerTests,
  plugins: [cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } })],
});
