import { hasRolePermission, type AuthUser } from '../../db/auth';
import { tehranPaymentsExportScope } from '../lib/access-operations.mjs';
import type { AssistantFileFormat, AssistantSource } from '../lib/erp-assistant-protocol';
import { assistantSavedReport } from './erp-assistant-artifacts';
import { operationalReportCapabilities, operationalReportTool, readOperationalReport } from './erp-operational-report';
import { OperationalReportError } from './erp-operational-registry';
import { AssistantSensitiveReadError, parseAssistantSensitiveQuery, readAssistantSensitiveDataset } from './erp-assistant-sensitive-read';
import { readWorkspaceReport, workspaceReportCapabilities, workspaceReportTool } from './erp-assistant-workspace-report';
import { WorkspaceReportError } from './erp-assistant-workspace-data';

export const sensitiveReportTool = 'sensitive_report';
export type AdditionalReportTool = typeof workspaceReportTool | typeof sensitiveReportTool | typeof operationalReportTool;
export type AdditionalReportDefinition = { name: AdditionalReportTool; description: string; parameters: Record<string, unknown> };

export async function additionalReportDefinitions(user: AuthUser): Promise<AdditionalReportDefinition[]> {
  const [workspaces, finance, tehran, payroll, leave, payrollRecord, chat] = await Promise.all([
    workspaceReportCapabilities(user), hasRolePermission(user,'finance','view'), hasRolePermission(user,tehranPaymentsExportScope,'export'),
    hasRolePermission(user,'payroll','view'), hasRolePermission(user,'leave','view'), hasRolePermission(user,'payroll','record'),
    hasRolePermission(user,'chat','view'),
  ]);
  const definitions: AdditionalReportDefinition[] = [];
  const operational = operationalReportCapabilities(user);
  if (operational.length) {
    const availableFilters = [...new Set(operational.flatMap(({filters}) => filters))];
    const filterFields = Object.fromEntries(availableFilters.map(key =>
      [key, {type: ['revision', 'targetCount'].includes(key) ? 'integer' : 'string'}]));
    definitions.push({
      name: operationalReportTool,
      description: 'گزارش عملیاتی همان حساب با موضوع و فیلترهای مجاز. فقط از کدهای واقعی در پرسش استفاده کن. ' +
        operational.map(({resource, label, filters}) => resource + ' (' + label + '): ' + filters.join(', ')).join(' | '),
      parameters: {type: 'object', properties: {
        resource: {type: 'string', enum: operational.map(({resource}) => resource)},
        filters: {type: 'object', properties: filterFields, additionalProperties: false},
      }, required: ['resource'], additionalProperties: false},
    });
  }
  if (workspaces.length) definitions.push({
    name:workspaceReportTool,
    description:'گزارش مجاز وظایف، پروژه‌ها، کار روزانه، چارت سازمانی منتشرشده، بستن ماه، اعلان‌ها یا وضعیت سامانه. ' +
      'برای گزارش کار یک نفر از daily-reports و author استفاده کن. برای خلاصهٔ محتوای گزارش‌ها includeBody را فعال کن.',
    parameters:{type:'object',properties:{
      resource:{type:'string',enum:workspaces},
      filters:{type:'object',properties:{
        scope:{type:'string',enum:['mine','accessible']},status:{type:'string',enum:['todo','doing','waiting','done']},
        mode:{type:'string',enum:['mine','inbox'],description:'گزارش‌های خودم یا صندوق گزارش‌های مجاز. پیش‌فرض با author صندوق گزارش‌هاست.'},
        author:{type:'string',description:'نام یا نام خانوادگی نویسنده، همان‌طور که کاربر گفته است.'},
        from:{type:'string',description:'ابتدای بازه، شمسی YYYY/MM/DD یا میلادی YYYY-MM-DD.'},
        to:{type:'string',description:'پایان بازه، شمسی YYYY/MM/DD یا میلادی YYYY-MM-DD.'},
        days:{type:'integer',minimum:1,maximum:31,description:'تعداد روزهای اخیر با احتساب امروز تهران. به‌جای from و to.'},
        includeBody:{type:'boolean',description:'برای خلاصه یا تحلیل گزارش روزانه، شرح ثبت‌شده را هم بخوان.'},month:{type:'string'},
        unread:{type:'boolean'},includeArchived:{type:'boolean'},
      },additionalProperties:false},
    },required:['resource'],additionalProperties:false},
  });
  const datasets = [
    ...(finance?['finance_ledger']:[]),...(tehran?['tehran_payments']:[]),...(payroll?['payroll_period','attendance_window']:[]),
    ...(payroll||leave||payrollRecord?['leave_window']:[]),...(chat?['organization_chat']:[]),
  ];
  if (datasets.length) definitions.push({
    name:sensitiveReportTool,
    description:'گزارش مجاز بخش‌های مالی، پرداخت از تهران، حقوق، حضور و غیاب، مرخصی یا متن گفت‌وگوی سازمانی عضو. شناسهٔ موضوع و تاریخ را از کاربر بگیر و حدس نزن.',
    parameters:{type:'object',properties:{
      dataset:{type:'string',enum:datasets},accountId:{type:'string'},personnelId:{type:'string'},conversationId:{type:'string'},
      from:{type:'string',description:'ابتدای بازه با تاریخ شمسی YYYY/MM/DD. برای گفت‌وگوی سازمانی زمان کامل ISO با منطقهٔ زمانی.'},
      to:{type:'string',description:'پایان بازه با تاریخ شمسی YYYY/MM/DD. برای گفت‌وگوی سازمانی زمان کامل ISO با منطقهٔ زمانی.'},
      period:{type:'string',description:'دورهٔ حقوق به صورت YYYY/MM شمسی.'},category:{type:'string'},
    },required:['dataset'],additionalProperties:false},
  });
  return definitions;
}

export async function readAdditionalReportTool(request: Request, name: AdditionalReportTool, input: unknown, formats: AssistantFileFormat[]) {
  if (name === workspaceReportTool) {
    const { preview, source, accessSpec, canExport, canPrint, filename } = await readWorkspaceReport(request,input);
    const report = assistantSavedReport({
      kind:accessSpec.kind, access:accessSpec, fileBase:filename.slice(0,-5),
      formats:formats.filter(format=>format==='xlsx'?canExport:canPrint),
    });
    if (!report) throw new WorkspaceReportError('REPORT_UNAVAILABLE',503);
    const citation: AssistantSource = { label:source.label,href:source.href,readAt:source.readAt };
    return { output:{tool:name,data:preview}, source:citation, report };
  }
  if (name === operationalReportTool) {
    const { preview, source, accessSpec, canExport, canPrint, filename } = await readOperationalReport(request, input);
    const report = assistantSavedReport({
      kind: accessSpec.kind, access: accessSpec, fileBase: filename.slice(0, -5),
      formats: formats.filter(format => format === 'xlsx' ? canExport : canPrint),
    });
    if (!report) throw new OperationalReportError('REPORT_UNAVAILABLE', 503);
    const citation: AssistantSource = { label: source.label, href: source.href, readAt: source.readAt };
    return { output: { tool: name, data: preview }, source: citation, report };
  }
  const query = parseAssistantSensitiveQuery(input);
  if (!query || 'cursor' in query) throw new AssistantSensitiveReadError('INVALID_ARGUMENTS',400);
  const result = await readAssistantSensitiveDataset(request,query);
  const report = assistantSavedReport({
    kind:result.spec.kind, access:result.spec, fileBase:'گزارش-'+query.dataset.replaceAll('_','-'),
    formats:formats.filter(format=>format==='xlsx'?result.canExport:result.canPrint),
  });
  if (!report) throw new AssistantSensitiveReadError('DATA_CHANGED',409);
  return { output:{tool:name,data:{...result.preview,more:Boolean(result.nextCursor)}},source:result.source,report };
}
