import assert from 'node:assert/strict';
import test from 'node:test';
import {renderAssistantReportPdf} from '../app/server/erp-assistant-pdf.ts';

const report = {
  title: 'موجودی ساختگی تروکار BPD-10',
  readAt: '2026-11-28T16:58:32.000Z',
  sourceLabel: 'انبار محصول نهایی',
  columns: [
    {key: 'warehouse', label: 'انبار', type: 'text'},
    {key: 'itemCode', label: 'کد کالا', type: 'text'},
    {key: 'lot', label: 'لات', type: 'text'},
    {key: 'quantity', label: 'موجودی فیزیکی', type: 'number'},
    {key: 'unit', label: 'واحد', type: 'text'},
    {key: 'productionDate', label: 'تاریخ تولید', type: 'date'},
    {key: 'dateStatus', label: 'وضعیت تاریخ', type: 'text'},
  ],
  rows: Array.from({length: 49}, (_, index) => ({
    warehouse: 'انبار ساختگی محصول نهایی',
    itemCode: 'BPD-10',
    lot: 'LOT-A12-' + String(index + 1).padStart(2, '0'),
    quantity: index + 1,
    unit: 'عدد',
    productionDate: index ? '1405/09/08' : null,
    dateStatus: index ? 'مستند' : 'نامشخص',
  })),
};

test('the assistant generates a multi-page, vector PDF with its regular Persian font embedded', async () => {
  const blob=await renderAssistantReportPdf(report);
  assert.equal(blob.type,'application/pdf');
  const body=Buffer.from(await blob.arrayBuffer()).toString('latin1');
  assert.match(body.slice(0,8),/^%PDF-1\.[0-9]/);
  const size=body.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(size);
  assert.deepEqual(size.slice(1).map(point=>Number(point).toFixed(2)),['841.89','595.28']);
  const pages=body.match(/\/Type \/Pages\s+\/Count (\d+)/);
  assert.ok(pages && Number(pages[1])>1,'expected more than one page');
  assert.ok(/\/BaseFont \/[A-Z]+\+Vazirmatn-Regular\b/.test(body),'expected the regular Vazirmatn subset');
  assert.ok(/\/FontFile2\b/.test(body),'expected an embedded TrueType font');
  assert.ok(/\/ToUnicode\b/.test(body),'expected searchable text');
  assert.ok(!/\/Subtype \/Image\b/.test(body),'expected a vector table');
});

test('invalid source time and reports over the accepted row limit fail without generating bytes', async () => {
  await assert.rejects(renderAssistantReportPdf({...report,readAt:'invalid'}),/INVALID_ASSISTANT_PDF_REPORT/);
  await assert.rejects(renderAssistantReportPdf({...report,rows:Array(501).fill(report.rows[0])}),/INVALID_ASSISTANT_PDF_REPORT/);
});

test('a concurrent PDF gets a retryable busy error and normal completion releases the renderer',async () => {
  const small={...report,rows:report.rows.slice(0,1)};
  const active=renderAssistantReportPdf(small);
  try {
    await assert.rejects(renderAssistantReportPdf(small),error=>
      error instanceof Error && error.code==='PDF_RENDER_BUSY' && error.status===429 && error.retryAfter===3);
  } finally {
    assert.equal((await active).type,'application/pdf');
  }
  assert.equal((await renderAssistantReportPdf(small)).type,'application/pdf');
});

test('an internal rendering failure also releases the renderer',async () => {
  const failing={...report,rows:report.rows.slice(0,1),get title(){throw Error('FIXTURE_PDF_RENDER_FAILED');}};
  await assert.rejects(renderAssistantReportPdf(failing),/FIXTURE_PDF_RENDER_FAILED/);
  assert.equal((await renderAssistantReportPdf({...report,rows:report.rows.slice(0,1)})).type,'application/pdf');
});
