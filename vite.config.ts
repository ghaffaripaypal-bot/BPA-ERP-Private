import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { sites } from "./build/sites-vite-plugin";
import { fileURLToPath } from "node:url";
import { clientSupportChunks } from "./build/client-support-chunks.mjs";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  // The local Miniflare binary bundled with the current dependency lock only
  // understands compatibility dates through 2026-05-22. Keep production on
  // wrangler.jsonc's newer date and cap only the Windows/local preview.
  compatibility_date: "2026-05-22",
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      // The ERP shell is entirely client-driven. Pre-render it once at build
      // time so document navigations are served by Cloudflare Assets instead
      // of spending Worker CPU on an identical SSR shell for every view.
      vinext({ prerender: { routes: "*" } }),
      sites(),
      clientSupportChunks({root:fileURLToPath(new URL('.',import.meta.url)),proofPath:process.env.BPA_CLIENT_CHUNK_PROOF}),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        // Placeholder resources are only needed by the local preview. Merging
        // them into a production build duplicates DB/BPA_FILES from
        // wrangler.jsonc and makes Wrangler reject the deployment.
        ...(command === "serve" ? { config: localBindingConfig } : {}),
      }),
    ],
  };
});
