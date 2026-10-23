export type ModuleOption = { label: string; title: string; parts: string[]; group?:string };
export type ModuleLine = { section: string; itemName: string };
export type ReturnDetail = { part: string; count: number; reason: string; detail: string };
export function normalizeModuleText(value?: string): string;
export function belongsToModule(section: string, moduleName: string): boolean;
export function buildModuleContext(sourceModules: ModuleOption[], productLines: ModuleLine[]): ModuleOption[];
export function previousModuleSources(moduleName: string, modules: ModuleOption[], productLines: ModuleLine[]): ModuleOption[];
export function parseReturnDetails(value: unknown): ReturnDetail[];
export function updateDetailRow<T>(rows: T[], index: number, field: keyof T, value: T[keyof T]): T[];
export function qualityYield(healthy: number, total: number): number | null;
export function decodeModuleDetails(value: unknown): { returns: ReturnDetail[]; waste: ReturnDetail[] };
export function encodeModuleDetails(returns: ReturnDetail[], waste: ReturnDetail[]): string;
export function validateDetailRows(rows: unknown): rows is ReturnDetail[];

export function moduleReturnParts(moduleName: string, modules: ModuleOption[], productLines: ModuleLine[]): string[];
export function moduleWasteParts(productName: string, moduleName: string, modules: ModuleOption[]): string[];
export function modulePartLabel(part: string, productName: string): string;
