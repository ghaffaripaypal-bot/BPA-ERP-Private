import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {workspaceElements} from './helpers/workspace-selection.mjs';

function renderPicker(matchingRevisions) {
  const [picker] = workspaceElements('ProductionOrdersView', 'select', 'name="bomRevisionId"', {
    React, matchingRevisions, selectedBomRevision: undefined,
    setSelectedBomRevisionId() {}, formatNumber: String,
  });
  return renderToStaticMarkup(picker);
}

test('consumption BOM options distinguish real descriptions while keeping revision IDs', () => {
  const html = renderPicker([
    {id: 'SYN-R1', bomName: 'BOM1', revisionNo: 7, notes: '  شرح ترکیب نخست آزمایشی  '},
    {id: 'SYN-R2', bomName: 'BOM1', revisionNo: 8, notes: 'شرح ترکیب دوم آزمایشی'},
  ]);
  assert.ok(html.includes('<option value="SYN-R1">BOM1 · شرح ترکیب نخست آزمایشی</option>'));
  assert.ok(html.includes('<option value="SYN-R2">BOM1 · شرح ترکیب دوم آزمایشی</option>'));
  assert.doesNotMatch(html, /نسخه|value="7"|value="8"/);
});

test('missing descriptions are explicit and source filenames never stand in for descriptions', () => {
  const html = renderPicker([
    {id: 'SYN-EMPTY', bomName: 'BOM2', revisionNo: 9, notes: ' \n ', sourceName: 'PRIVATE-SOURCE.pdf SHA256=TEST'},
    {id: 'SYN-MISSING', bomName: '', revisionNo: 10},
  ]);
  assert.ok(html.includes('<option value="SYN-EMPTY">BOM2 · توضیحات ثبت نشده</option>'));
  assert.ok(html.includes('<option value="SYN-MISSING">BOM · توضیحات ثبت نشده</option>'));
  assert.doesNotMatch(html, /PRIVATE-SOURCE|نسخه|undefined/);
});
