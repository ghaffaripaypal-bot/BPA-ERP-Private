# Isolated intermediary diagnostic — prepared, not deployed

Purpose: compare direct Cloudflare public-asset downloads with browser → existing company Webramz host → Cloudflare. This is not an ERP proxy or migration. The existing company host is in Germany, not an Iranian VPS.

Run `node tools/network-probe/intermediary/build.mjs` from the repository root with the matching 0.22.13 `dist/client`. Upload only `index.html`, `proxy.php`, `Vazir.ttf` from ignored `output/network-20261015/intermediary/` to the new isolated folder. Do not upload the manifest or alter WordPress files, DNS, email or ERP routes.

The PHP endpoint accepts only eight fixed public asset IDs; no arbitrary target, redirects, cookies, credentials or API forwarding. TLS verification stays enabled, upstream is IPv4 / HTTP 1.1, bodies are capped at 2 MiB and requests at 15 seconds. A shared counter limits asset requests to 120 per ten minutes, without client identifiers. The endpoint expires on 2026-10-18 00:00 UTC. A static 1,212,416-byte control response tests the host path independently. Downloaded assets are not executed; the client compares complete lengths and SHA-256 hashes to the build artifacts.

2026-10-15 state: a new `public_html/bpa-network-check-20261015` directory was created and verified in cPanel. The upload destination was confirmed as that directory. The upload tool was blocked because the Brave ChatGPT extension lacks Allow access to file URLs. No diagnostic files were uploaded or executed. This is a browser capability blocker, not a host/PHP failure. Do not claim the intermediary works. JavaScript syntax and CSP hash checked locally; PHP runtime/lint and HTTP/browser acceptance remain open. Existing endpoint `erp.evotecmed.com/connection-probe` is a separate Cloudflare diagnostic.
