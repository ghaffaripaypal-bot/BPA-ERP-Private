import { defineConfig } from "vite";

export default defineConfig({
  root: new URL("../../", import.meta.url).pathname,
  appType: "spa",
  logLevel: "error",
  plugins: [{
    name: "expose-production-harness-components",
    enforce: "pre",
    transform(source, id) {
      if (!id.replaceAll("\\", "/").endsWith("/app/page.tsx")) return null;
      return ["Login", "FormsView"].reduce(
        (result, name) => result.replace(`function ${name}(`, `export function ${name}(`),
        source,
      );
    },
  }],
});
