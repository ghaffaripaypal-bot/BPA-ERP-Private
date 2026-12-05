import type { ReportPresentation } from './erp-assistant-dialogue';
import type { AssistantReport } from '../lib/erp-assistant-report';
import { assistantEvidenceText } from './erp-assistant-evidence';
import type { AuthUser } from '../../db/auth';
import type { AssistantFileFormat, AssistantSource } from '../lib/erp-assistant-protocol';
import { assistantSavedReport } from './erp-assistant-artifacts';
import { operationalReportCapabilities, operationalReportTool, readOperationalReport } from './erp-operational-report';
import { OperationalReportError } from './erp-operational-registry';
import { AssistantSensitiveReadError, parseAssistantSensitiveQuery, readAssistantSensitiveDataset, sensitiveReportCapabilities } from './erp-assistant-sensitive-read';
import { readWorkspaceReport, workspaceReportCapabilities, workspaceReportTool } from './erp-assistant-workspace-report';
import { WorkspaceReportError } from './erp-assistant-workspace-data';
import { assistantGlobalDefinitions, type AssistantGlobalTool } from './erp-assistant-global-read';

export const sensitiveReportTool = 'sensitive_report';
export type AdditionalReportTool = typeof workspaceReportTool | typeof sensitiveReportTool | typeof operationalReportTool;
export type AdditionalReportDefinition = { name: AdditionalReportTool | AssistantGlobalTool; description: string; parameters: Record<string, unknown> };

export async function additionalReportDefinitions(user: AuthUser): Promise<AdditionalReportDefinition[]> {
  const [workspaces, datasets, global] = await Promise.all([
    workspaceReportCapabilities(user), sensitiveReportCapabilities(user), assistantGlobalDefinitions(user),
  ]);
  const definitions: AdditionalReportDefinition[] = [...global];
  const operational = operationalReportCapabilities(user);
  if (operational.length) {
    const availableFilters = [...new Set(operational.flatMap(({filters}) => filters))];
    const filterFields = Object.fromEntries(availableFilters.map(key =>
      [key, {type: ['revision', 'targetCount'].includes(key) ? 'integer' : 'string'}]));
    definitions.push({
      name: operationalReportTool,
      description: 'گزارش عملیاتی همان حساب با موضوع و فیلترهای مجاز. از کد ثبت‌شده در جست‌وجو یا کد دقیق در پرسش استفاده کن. ' +
        (operational.some(report => report.resource === 'reports/production')
          ? 'برای آمار تولید از reports/production استفاده کن. ماه شمسی را در month با نام فارسی ماه بفرست. سال حذف‌شده سال جاری تهران است. از from و to برای بازه یا روز مشخص استفاده کن. ' : '') +
        operational.map(({resource, label, filters}) => resource + ' (' + label + '): ' + filters.join(', ')).join(' | '),
      parameters: {type: 'object', properties: {
        resource: {type: 'string', enum: operational.map(({resource}) => resource)},
        filters: {type: 'object', properties: filterFields, additionalProperties: false},
      }, required: ['resource'], additionalProperties: false},
    });
  }
  if (workspaces.length) definitions.push({
    name:workspaceReportTool,
    description:'برای فهرست و وضعیت درخواست کالا از goods-requests استفاده کن؛ scope=mine فقط درخواست‌های خود کاربر است. ' +
      'گزارش مجاز وظایف، پروژه‌ها، کار روزانه، چارت سازمانی منتشرشده، بستن ماه، اعلان‌ها یا وضعیت سامانه. ' +
      'برای خلاصهٔ کاردکس مصرف و ضایعات ماهانهٔ تهران از tehran-monthly-cardex با ماه YYYY/MM شمسی استفاده کن. ' +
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
  if (datasets.length) definitions.push({
    name:sensitiveReportTool,
    description:'گزارش مجاز دفتر مالی، پرداخت از تهران، حقوق، حضور و غیاب، مرخصی یا متن گفت‌وگوی سازمانی عضو. ' +
      'سوابق مرخصی: leave_window با بازهٔ شمسی. ماندهٔ فعلی مرخصی: leave_balance بدون تاریخ. ' +
      'برای مرخصی خودم از self استفاده کن. نام یا کد شخص دیگر را در فهرست leave-people پیدا کن و شناسهٔ دقیق را بفرست. ' +
      'شناسه، نام دستهٔ مالی یا گفت‌وگو را از جست‌وجوی مجاز بگیر و تاریخ یا دوره را از پرسش تعیین کن. شناسه را حدس نزن.',
    parameters:{type:'object',properties:{
      dataset:{type:'string',enum:datasets.map(({dataset})=>dataset)},accountId:{type:'string'},personnelId:{type:'string'},conversationId:{type:'string'},
      from:{type:'string',description:'ابتدای بازه با تاریخ شمسی YYYY/MM/DD. برای گفت‌وگوی سازمانی زمان کامل ISO با منطقهٔ زمانی.'},
      to:{type:'string',description:'پایان بازه با تاریخ شمسی YYYY/MM/DD. برای گفت‌وگوی سازمانی زمان کامل ISO با منطقهٔ زمانی.'},
      period:{type:'string',description:'دورهٔ حقوق به صورت YYYY/MM شمسی.'},category:{type:'string'},
    },required:['dataset'],additionalProperties:false},
  });
  return definitions;
}

const productionStages = [['production','تولید کلین‌روم'],['injection','تزریق'],['qc','کنترل کیفیت']] as const;

function leaveBalanceSummary(report:AssistantReport) {
  const {availableMinutes,dayMinutes}=report.rows[0];
  if (typeof availableMinutes!=='number' || typeof dayMinutes!=='number') return report.title+'\nمبنای مانده ثبت نشده است.';
  const absolute=Math.abs(availableMinutes);
  const fa=new Intl.NumberFormat('fa-IR');
  const time=[Math.floor(absolute/60),absolute%60].flatMap((value,index)=>value?[fa.format(value)+(index===0?' ساعت':' دقیقه')]:[]);
  const signed=availableMinutes<0?'−':'';
  const days=absolute>0 && absolute%dayMinutes===0 ? ' ('+signed+fa.format(absolute/dayMinutes)+' روز)' : '';
  return report.title+'\nماندهٔ قابل استفاده: '+signed+(time.join(' و ')||'۰ دقیقه')+days;
}

function metricSummary(report:AssistantReport, presentation:ReportPresentation, production:boolean) {
  const render = (data:AssistantReport) => assistantEvidenceText([{tool:operationalReportTool, data, presentation}]);
  if (production && presentation.operation !== 'countRows') {
    // The same metric means good components, declared products or accepted QC
    // samples depending on the stage. Aggregate only comparable observations.
    const groups = productionStages.map(([id, title]) => ({...report, title, rows:report.rows.filter(row => row.formType === id)}))
      .filter(group => group.rows.length);
    if (groups.length > 1) return groups.map(render).join('\n');
  }
  return render(report);
}

export async function readAdditionalReportTool(request: Request, name: AdditionalReportTool, input: unknown, formats: AssistantFileFormat[], presentation?:ReportPresentation) {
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
    const production = (input as {resource?:unknown}|null)?.resource === 'reports/production';
    const usePresentation = presentation && !(production && presentation.operation === 'summary');
    const { preview, summary, metrics, source, accessSpec, canExport, canPrint, filename } = await readOperationalReport(request, input,
      usePresentation ? report => metricSummary(report, presentation, production) : undefined);
    const report = assistantSavedReport({
      kind: accessSpec.kind, access: accessSpec, fileBase: filename.slice(0, -5),
      formats: formats.filter(format => format === 'xlsx' ? canExport : canPrint),
    });
    if (!report) throw new OperationalReportError('REPORT_UNAVAILABLE', 503);
    const citation: AssistantSource = { label: source.label, href: source.href, readAt: source.readAt };
    return { output: { tool: name, data: preview }, source: citation, report, summary, metrics };
  }
  const query = parseAssistantSensitiveQuery(input);
  if (!query || 'cursor' in query) throw new AssistantSensitiveReadError('INVALID_ARGUMENTS',400);
  const result = await readAssistantSensitiveDataset(request,query);
  const report = assistantSavedReport({
    kind:result.spec.kind, access:result.spec, fileBase:'گزارش-'+query.dataset.replaceAll('_','-'),
    formats:formats.filter(format=>format==='xlsx'?result.canExport:result.canPrint),
  });
  if (!report) throw new AssistantSensitiveReadError('DATA_CHANGED',409);
  return { output:{tool:name,data:{...result.preview,more:Boolean(result.nextCursor)}},source:result.source,report,
    ...(query.dataset==='leave_balance' && {summary:leaveBalanceSummary(result.preview)}) };
}
