export const normalizeAssemblyName=value=>String(value||'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').trim().replace(/[\s‌]+/g,' ').toLowerCase();

export function assemblyModuleFamily(product){
 const name=normalizeAssemblyName(product);
 if(/jnj|تیتان/.test(name))return '';
 if(/استپلر|stapler/.test(name)&&/60\s*p/.test(name))return 'stapler';
 if(/تروکار|trocar/.test(name))return 'trocar';
 if(/کلیپس|hemoclip/.test(name))return 'clips';
 return '';
}

export const usesAssemblyMarking=(product,module)=>assemblyModuleFamily(product)==='stapler'&&['لیزر لوله','لیزر کارتریج','لیزر فک فلزی'].includes(module);
