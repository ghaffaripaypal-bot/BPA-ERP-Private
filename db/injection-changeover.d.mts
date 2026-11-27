export type InjectionChangeover = {
  machineId: string;
  machineCode: string;
  machineName: string;
  machineDefinitionCode: string;
  moldId: string;
  moldCode: string;
  moldName: string;
  removeMinutes: number;
  setupMinutes: number;
  revision: number;
  updatedAt: string;
  updatedByName: string;
};

export type InjectionChangeoverDefinition = {
  id: string; category: 'machine' | 'mold'; code: string; name: string;
};

export function readInjectionChangeovers(db: D1Database): Promise<InjectionChangeover[]>;
export function readInjectionChangeoverDefinitions(db: D1Database): Promise<{
  machines: InjectionChangeoverDefinition[]; molds: InjectionChangeoverDefinition[];
}>;
export function saveInjectionChangeover(
  db: D1Database,
  input: unknown,
  actor: { id: string; displayName: string }
): Promise<InjectionChangeover>;
