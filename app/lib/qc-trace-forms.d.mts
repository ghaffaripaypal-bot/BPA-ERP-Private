export type TraceField={column:string;group:string;label:string;detailLabel:string;dateLabel:string};
export type TraceTemplate={sheet:string;formCode:string;source:string;sha256:string;fields:TraceField[]};
export type TraceValue={value:string;detail:string;date:string};
export const qcTraceTemplates:TraceTemplate[];
export function qcTraceTemplateForProduct(product:{code:string;name:string}|null|undefined):TraceTemplate|null;
export function validateQcTraceForm(template:TraceTemplate|null,values:unknown):Record<string,TraceValue>;
