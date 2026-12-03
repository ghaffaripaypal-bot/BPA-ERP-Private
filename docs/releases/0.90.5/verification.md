# Version 0.90.5 release verification

The first gate stopped in the cleanroom preparation, purchase audit and purchase focus browser tests on the Linux runner. All three started Chrome from an absolute Windows path before checking the page. These tests now open the same local fixtures through the release runner’s configured Playwright browser. Their role, focus, form and viewport assertions are preserved. Resume the failed gate from `f5447e54078ccaca68e483e259e382aefd7e665f` to recheck the affected files.

On this Linux host pnpm forwards an extra literal `--` to the verifier. The initial resume stopped before testing with `EXACT_ARGUMENTS_REQUIRED`. Pass `--resume-from` directly to the package script.
