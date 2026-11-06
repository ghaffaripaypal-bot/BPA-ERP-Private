export class ReservationInspectionError extends Error {
  status:number;
  constructor(code:string,status?:number);
}
export interface AssemblyReservationInspection {
  warehouse:{id:string;code:string;name:string};
  sourceSnapshotComplete:true;
  fingerprint:string;
  fingerprintFacts:Record<string,unknown>;
  assemblyReservations:Array<Record<string,unknown>>;
  orders:Array<Record<string,unknown>>;
  nonOrderReservations:Array<Record<string,unknown>>;
  orphanAssemblyAllocations:Array<Record<string,unknown>>;
  blockers:string[];
  allBindingsValid:boolean;
  otherWarehouseEffectsIncluded:true;
  releasePerformed:false;
  stockChanged:false;
}
export function inspectAssemblyReservations(snapshot:unknown,scope?:{from?:string;to?:string;product?:string}):Promise<AssemblyReservationInspection>;
