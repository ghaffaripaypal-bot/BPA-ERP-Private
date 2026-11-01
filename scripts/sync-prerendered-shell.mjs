import { readFileSync, writeFileSync, existsSync } from "node:fs";
import {deferShellStyles,prioritizeShellBootstrap,preloadRequestedWorkspaceCode,preserveShellStyleOrder} from '../build/prerendered-shell.mjs';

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

const manifest=JSON.parse(readFileSync(new URL('../dist/client/.vite/manifest.json',import.meta.url),'utf8'));
const cssOwnership=JSON.parse(readFileSync(new URL('../dist/shell-css-ownership.json',import.meta.url),'utf8'));
writeFileSync(target, preloadRequestedWorkspaceCode(prioritizeShellBootstrap(deferShellStyles(preserveShellStyleOrder(readFileSync(source,'utf8'),manifest,cssOwnership))),manifest));
