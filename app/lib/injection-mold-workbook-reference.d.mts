export type InjectionWorkbookReference={
 readonly partCode:string;
 readonly moldCode:string;
 readonly sourceRow:number;
 readonly gramsPerPiece:number|null;
 readonly runnerPerCavityGrams:number|null;
 readonly cavities:number|null;
 readonly runnerGramsPerShot:number|null;
 readonly gramsPerShot:number|null;
 readonly runnerConflict?:boolean;
};
export const injectionWorkbookSource:Readonly<{sourceName:string;sourceSha256:string;sourceSheet:string;unit:'g'}>;
export function findInjectionWorkbookReference(partCode:string,moldCode:string,catalogItemId?:string):InjectionWorkbookReference|null;
