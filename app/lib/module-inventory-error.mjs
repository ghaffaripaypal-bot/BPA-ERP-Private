// Raised only while preparing a module's consumption plan, before its batch.
export class ModuleInventoryPlanError extends Error {
 constructor(issues,status=400){
  super(issues.join(' '));
  this.issues=issues;
  this.status=status;
 }
}

export class ModuleInventoryShortageError extends ModuleInventoryPlanError {}
