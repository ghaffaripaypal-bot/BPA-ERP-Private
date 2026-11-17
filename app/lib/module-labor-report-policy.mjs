// Personnel codes enrich the managerial report only, never ordinary module history.
export const canExposeModulePersonCodes=(reportOnly,canViewReports)=>reportOnly===true&&canViewReports===true;
