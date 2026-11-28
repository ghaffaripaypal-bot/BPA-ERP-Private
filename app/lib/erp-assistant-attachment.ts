import type { AssistantImageType } from './erp-assistant-image-type';

const attachmentMimes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv', tsv: 'text/tsv', iif: 'text/x-iif',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain', md: 'text/markdown', log: 'text/plain',
  json: 'application/json', xml: 'text/xml', html: 'text/html', htm: 'text/html',
  js: 'application/javascript', mjs: 'application/javascript', css: 'text/css',
  py: 'text/x-python', sql: 'text/x-sql',
} as const;

export const assistantAttachmentLimit = 4 * 1024 * 1024;
export const assistantAttachmentAccept = Object.keys(attachmentMimes).map(extension => '.' + extension).join(',');
export type AssistantAttachmentMime = (typeof attachmentMimes)[keyof typeof attachmentMimes];

export function assistantAttachmentMime(filename: string): AssistantAttachmentMime | null {
  const extension = /\.([a-z0-9]+)$/i.exec(filename)?.[1].toLowerCase();
  return extension && Object.hasOwn(attachmentMimes, extension)
    ? attachmentMimes[extension as keyof typeof attachmentMimes] : null;
}

export function isAssistantImageMime(value: string): value is AssistantImageType {
  return value === 'image/png' || value === 'image/jpeg' || value === 'image/webp';
}
