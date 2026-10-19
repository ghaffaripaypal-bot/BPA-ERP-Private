export function injectionProgramWindow<T extends {id:string;batchId?:string;batchRowNo?:number}>(rows:T[],limit?:number,focusId?:string,compare?:(a:T[],b:T[])=>number):{groups:T[][];total:number};
