import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/postcss';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.resolve('@tailwindcss/postcss'));
const postcss = require('postcss');
const input = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');

test('Tailwind ignores Beads metadata while retaining application utilities and RTL styles', async () => {
  const output = path.join(root, 'output');
  fs.mkdirSync(output, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(output, 'tailwind-source-'));
  try {
    // Give the scanner an independent repository root, unaffected by output/ in the parent's .gitignore.
    for (const directory of ['.git', '.beads', 'app']) fs.mkdirSync(path.join(fixture, directory));
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(fixture, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    fs.writeFileSync(path.join(fixture, '.gitignore'), 'node_modules/\n');
    fs.writeFileSync(path.join(fixture, 'app/page.tsx'), '<div className="flex md:grid w-[37px] time-field" />');
    // Construct the token so this test source cannot itself become a malformed utility candidate.
    const metadataToken = ['[deleted:', '[deleted:fixture.49].1]'].join('');
    fs.writeFileSync(path.join(fixture, '.beads/issues.jsonl'), JSON.stringify({ description: metadataToken }));

    // A unique from path also prevents Tailwind's candidate cache from crossing fixtures.
    const result = await postcss([tailwind({ base: fixture, optimize: false })]).process(input, {
      from: path.join(fixture, 'app/globals.css'),
    });
    const css = postcss.parse(result.css);
    const selectors = new Set();
    const declarations = new Set();
    css.walkRules(rule => selectors.add(rule.selector));
    css.walkDecls(declaration => declarations.add(`${declaration.prop}:${declaration.value}`));
    for (const selector of ['.flex', '.md\\:grid', '.w-\\[37px\\]', '.time-field']) assert.ok(selectors.has(selector), `Missing application selector ${selector}`);
    assert.ok(declarations.has('display:flex'));
    assert.ok(declarations.has('display:grid'));
    assert.ok(declarations.has('width:37px'));
    assert.ok(declarations.has('direction:rtl'));
    assert.ok([...declarations].some(declaration => declaration.startsWith('font-family:') && declaration.includes('BPA-Vazir')));
    assert.equal([...declarations].some(declaration => declaration.startsWith('deleted:')), false);
  } finally {
    const relative = path.relative(output, fixture);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Fixture must stay within output/');
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('the real application stylesheet compiles and parses with production optimization', async () => {
  const result = await postcss([tailwind({ base: root, optimize: true })]).process(input, {
    from: path.join(root, 'app/globals.css'),
  });
  assert.doesNotThrow(() => postcss.parse(result.css));
  assert.ok(result.css.includes('.time-field'));
  assert.ok(result.css.includes('direction:rtl'));
  assert.ok(result.css.includes('BPA-Vazir'));
});
