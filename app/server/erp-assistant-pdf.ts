import { resolve } from 'node:path';
import { createElement as element } from 'react';
import { displayDigits } from '../lib/display-format.mjs';
import { formatReportInstant, reportInstantIso } from '../lib/report-time.mjs';
import type { AssistantReport } from '../lib/erp-assistant-report';

const family = 'BPAReportVazirmatn';
const quantity = new Intl.NumberFormat('fa-IR', { maximumSignificantDigits: 21 });
let rendering = false;

export class AssistantPdfBusyError extends Error {
  readonly code = 'PDF_RENDER_BUSY';
  readonly status = 429;
  readonly retryAfter = 3;

  constructor() { super('PDF_RENDER_BUSY'); }
}

export function assertAssistantPdfIdle() {
  if (rendering) throw new AssistantPdfBusyError();
}

export async function renderAssistantReportPdf(report: AssistantReport): Promise<Blob> {
  const instant = reportInstantIso(report.readAt);
  const sections=[report,...(report.additionalSections??[])];
  if (!instant || sections.some(section=>!reportInstantIso(section.readAt) || !section.columns.length || section.rows.length>500)) {
    throw new Error('INVALID_ASSISTANT_PDF_REPORT');
  }
  assertAssistantPdfIdle();

  rendering = true;
  try {
    return await renderPdf(report, instant);
  } finally {
    rendering = false;
  }
}

async function renderPdf(report: AssistantReport, instant: string): Promise<Blob> {
  const { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } = await import('@react-pdf/renderer');
  if (!Font.getRegisteredFontFamilies().includes(family)) {
    Font.register({ family, src: resolve('public/fonts/Vazirmatn-Regular.ttf') });
  }

  const styles = StyleSheet.create({
    page: { fontFamily: family, fontSize: 10, color: '#102d36', padding: 30, paddingBottom: 45 },
    header: { marginBottom: 7 },
    title: { fontSize: 19, textAlign: 'right', direction: 'rtl', marginBottom: 3 },
    source: { textAlign: 'right', direction: 'rtl' },
    readAt: { textAlign: 'right', direction: 'ltr', marginBottom: 10 },
    row: { flexDirection: 'row-reverse', borderBottomWidth: 0.5, borderBottomColor: '#c8d9df' },
    heading: { backgroundColor: '#deedf0' },
    cell: { padding: 6, textAlign: 'right' },
    footer: { position: 'absolute', left: 30, right: 30, bottom: 20, textAlign: 'center', direction: 'ltr', color: '#345a67' },
  });

  function sectionPage(report: AssistantReport) {
    const weights = report.columns.map(column => column.type === 'text' ? 1.3 : 1);
    const totalWeight = weights.reduce((total, weight) => total + weight, 0);
    const row = (rowValues?: AssistantReport['rows'][number], index = -1) => element(
      View,
      { key: index, wrap: false, style: rowValues ? styles.row : [styles.row, styles.heading] },
      report.columns.map((column, position) => {
        const value = rowValues?.[column.key];
        const text = !rowValues ? column.label
          : value === null || value === undefined ? '—'
          : typeof value === 'number' ? quantity.format(value)
          : column.type === 'date' ? displayDigits(value)
          : value;
        const leftToRight = rowValues && (column.type !== 'text' || /^[\x20-\x7e]+$/.test(text));
        return element(Text, {
          key: column.key,
          style: [styles.cell, { width: 100 * weights[position] / totalWeight + '%', direction: leftToRight ? 'ltr' : 'rtl' }],
        }, text);
      }),
    );

    return element(Page, {
      key:report.title,
      size: 'A4', orientation: report.columns.length > 5 ? 'landscape' : 'portrait', style: styles.page,
    },
      element(View, { fixed: true, style: styles.header },
        element(Text, { style: styles.title }, report.title),
        element(Text, { style: styles.source }, 'منبع گزارش · ' + report.sourceLabel),
        element(Text, { style: styles.source }, 'زمان خواندن به وقت تهران'),
        element(Text, { style: styles.readAt }, formatReportInstant(new Date(report.readAt))),
        row(),
      ),
      report.rows.map(row),
      !report.rows.length && element(Text, { style: styles.source }, 'ردیفی در دامنهٔ این گزارش پیدا نشد.'),
      element(Text, { fixed: true, style: styles.footer, render: ({ pageNumber, totalPages }) =>
        displayDigits(pageNumber + ' / ' + totalPages) }),
    );
  }
  const readAt = new Date(instant);
  const pdf = element(Document, {
    title: report.title, author:'BPA ERP', language:'fa', creationDate:readAt, modificationDate:readAt,
  }, [report,...(report.additionalSections??[])].map(sectionPage));

  return new Blob([new Uint8Array(await renderToBuffer(pdf))], { type: 'application/pdf' });
}
