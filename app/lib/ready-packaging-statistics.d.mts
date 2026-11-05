import type {ModuleOption} from './module-context.mjs';
export const READY_PACKAGING_STATISTICS_MODULE:'بسته‌بندی';
export function isReadyPackagingStatisticsManager(user:{id?:string}|null|undefined):boolean;
export function managerReadyPackagingStatistics(user:{id?:string}|null|undefined,product:{code?:string;isActive?:boolean|number;is_active?:boolean|number}|null|undefined):boolean;
export function readyPackagingStatisticsContext(product:{code?:string;isActive?:boolean|number;is_active?:boolean|number}|null|undefined,recordMode?:string):{active:true;routes:ModuleOption[]}|null;
