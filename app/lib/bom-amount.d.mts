export function safeBomAmount(line:{quantity:string;unit:string;catalogItemId?:string},catalogItems?:Array<{id:string;baseUnit:string}>):{valid:boolean;amount:number;reason:string};
