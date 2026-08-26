import { copyFileSync, existsSync } from "node:fs";

const source = new URL(
  "../dist/server/prerendered-routes/index.html",
  import.meta.url,
);
const target = new URL("../dist/client/index.html", import.meta.url);

if (!existsSync(source)) {
  throw new Error(
    "Pre-rendered ERP shell is missing; refusing to build an SSR-only production release.",
  );
}

copyFileSync(source, target);
