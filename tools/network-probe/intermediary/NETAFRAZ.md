# Netafraz comparison — 2026-10-15

The owner explicitly authorized this new host test after retiring the Persian Arsa probe. Workstream: Avan Platform / Hosting, with BPA public-asset diagnostic source here. No production ERP deployment or company/store configuration change was authorized by this small test.

- Host control panel: existing DirectAdmin session for avancosmetics.com. Panel IP 93.95.27.63, nameservers irns1/irns2.netafraz.com. RIPE RDAP registers 93.95.27.0/24 to country IR; registration and naming alone are not independent physical-location proof.
- Isolated directory: `/domains/avancosmetics.com/public_html/bpa-network-check-20261015/`.
- Build with `node tools/network-probe/intermediary/build.mjs netafraz`. Upload generated HTML, PHP, font and the eight public artifacts in `files/`. The source build manifest stays local. Uploaded mirror ZIP contained only eight `files/<basename>` entries, no traversal paths or application configs.
- Public test: `https://avancosmetics.com/bpa-network-check-20261015/index.html`.
- Two modes: live PHP fetch of the eight fixed Cloudflare assets, or direct local static mirror. Both consume ArrayBuffers and compare complete size/SHA-256; downloaded JS is never executed. Cookie/credential forwarding and ERP API requests are absent.
- PHP expires at 2026-10-18 00:00 UTC. **HTML, ZIP and static mirror do not automatically expire** and must be removed after owner comparison; do not call the whole directory automatically retired.

With owner-confirmed VPN off, first two Brave live-proxy runs passed all eight files (371–862 ms, then 596–5,709 ms). A later visible run passed seven but returned 502 for index-BROvNwz7.js after 15,155 ms. The captured error lacked a specific cURL cause code, so do not invent one. The direct Cloudflare comparison passed all eight in both explicit comparison rounds; the proxy has not proved superior or stable.

The local static mirror then passed all eight artifacts with correct hashes in Brave, 115–184 ms, at 2026-10-15T08:05:49.551Z, with VPN still owner-confirmed off. This isolates browser-to-Netafraz download from Netafraz-to-Cloudflare fetching. It is not execution of the real ERP shell, authenticated API acceptance, browser CORS/module execution, or long-term stability.

HTTP checks: control body hash correct, invalid ID and extra target argument 400, POST 405. Generated client syntax and CSP hash passed. Avan root was 200 before and after with 458,616 bytes in those checks. WordPress, PHP configuration, database, DNS, email, security plugins, checkout and production ERP routes were unchanged.

Private evidence: ignored `output/network-20261015/netafraz-*.json`, build outputs and `netafraz-static-browser-vpn-off.jpg`. Owner phone comparison and cleanup remain open. Do not forward private ERP sessions or API traffic through this host without an explicitly reviewed scope.
