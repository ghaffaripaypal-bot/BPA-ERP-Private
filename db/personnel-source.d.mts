export type PersonnelSource={fullName:string;jobTitle:string;workplace:string};
export const authoritativePersonnel:PersonnelSource[];
export function personnelAssemblyEligible(person:{fullName:string;department:string;jobTitle:string;isActive:number|boolean}):boolean;
