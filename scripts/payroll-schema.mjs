import {readFileSync} from 'node:fs';
// Called by a deployment coordinator after its verified backup; no operational data edits.
export function payrollSchemaSql(columns){
 const migration=readFileSync(new URL('../drizzle/0057_payroll_leave_categories.sql',import.meta.url),'utf8');
 return columns.some(c=>c.name==='leave_category')?migration.replace(/ALTER TABLE personnel_leaves ADD COLUMN leave_category[^;]+;/,''):migration;
}
