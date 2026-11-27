import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const tokens = readFileSync(new URL('../app/theme-tokens.css', import.meta.url), 'utf8');
const globals = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const appearance = readFileSync(new URL('../app/appearance.css', import.meta.url), 'utf8');
const dark = tokens.slice(tokens.indexOf('html[data-bpa-theme=dark]'));

test('both themes define a soft surface in the same family as the main surface', () => {
  assert.match(tokens.slice(0, tokens.indexOf('html[data-bpa-theme=dark]')), /--surface-soft:#f4f7fb;/);
  assert.match(dark, /--surface-soft:#2a3850;/);
  assert.match(dark, /--ink:#f5f7fb;/);
});

test('dark theme repaints light dialog and notification shells with theme paper and ink', () => {
  assert.match(appearance, /html\[data-bpa-theme=dark\].*\.action-dialog-head/);
  assert.match(appearance, /html\[data-bpa-theme=dark\].*\.notification-head/);
  assert.match(globals, /\.action-dialog \{[^}]*background: var\(--surface\);[^}]*color: var\(--ink\);/s);
  assert.match(globals, /\.notification-head \{ flex-shrink:0; background:var\(--paper\); color:var\(--ink\);/);
  assert.doesNotMatch(globals, /\.action-dialog-head \{[^}]*background:\s*#fbfdfc/s);
  assert.doesNotMatch(globals, /\.notification-head \{[^}]*background:\s*white/s);
});
