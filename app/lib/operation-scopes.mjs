export const operationScopes = Object.freeze({
  '/api/production-orders':{scope:'production-order:create',view:'work-orders'},
  '/api/injection-weekly-plans':{scope:'injection-plan:create',view:'injection-plan'},
  '/api/module-records': {scope:'module:create',view:'module'},
  '/api/workflow-records': {scope:'workflow:create',view:'forms'},
  '/api/packaging-batches': {scope:'packaging:create',view:'packaging'},
  '/api/ready-product-packaging': {scope:'packaging:ready-create',view:'packaging'},
  '/api/sterile-dispatches': {scope:'sterile:create',view:'sterile-dispatch'},
  '/api/warehouse-transfers': {scope:'transfer:create',view:'transfer'},
  '/api/cleanroom-material-requests': {scope:'cleanroom:create',view:'cleanroom-requests'},
  '/api/injection-material-requests': {scope:'injection-material:create',view:'warehouse:injection'},
  '/api/purchase-requests': {scope:'purchase:create',view:'purchase'},
  '/api/inventory-counts': {scope:'count:create',view:'inventory-counts'},
});

const operationActions = {
  '/api/injection-material-requests':{
    'confirm-report-return':{scope:'injection-material:confirm-report-return',view:'warehouse:injection',permission:'approve'},
    'return-remainder':{scope:'injection-material:return-remainder',view:'warehouse:injection',permission:'edit'},
  },
  '/api/purchase-cleanroom-custody':{dispatch:{scope:'purchase-cleanroom:dispatch',view:'transfer',permission:'record'},receive:{scope:'purchase-cleanroom:receive',view:'transfer',permission:'approve'}},
  '/api/sterile-dispatches':{
    'add-document':{scope:'sterile:add-document',view:'sterile-dispatch',permission:'record'},
    'close-case':{scope:'sterile:close-case',view:'sterile-dispatch',permission:'record'},
  },
  '/api/packaging-batches':{receive:{scope:'packaging:receive',view:'packaging',permission:'record'}},
  '/api/ready-product-packaging':{'receive-ready':{scope:'packaging:ready-receive',view:'packaging',permission:'record'}},
  '/api/physical-packaging':{
    'receive-carton':{scope:'packaging:carton:receive-carton',view:'packaging',permission:'record'},
    'complete-carton':{scope:'packaging:carton:complete-carton',view:'packaging',permission:'record'},
  },
  '/api/module-records':{update:{scope:'module:update',view:'module',permission:'edit'},'cancel-own-registration':{scope:'module:cancel-own',view:'module',permission:'record'}},
  '/api/workflow-records':{update:{scope:'workflow:update',view:'forms',permission:'edit'},'cancel-duplicate':{scope:'workflow:cancel-duplicate',view:'forms',permission:'edit'}},
  '/api/injection-weekly-plans': {
    'create-batch':{scope:'injection-plan:create-batch',view:'injection-plan'},
    update:{scope:'injection-plan:update',view:'injection-plan',permission:'edit'},
    'update-dates':{scope:'injection-plan:update-dates',view:'injection-plan',permission:'edit'},
    submit:{scope:'injection-plan:submit',view:'injection-plan'},
    'submit-batch':{scope:'injection-plan:submit-batch',view:'injection-plan'},
    approve:{scope:'injection-plan:approve',view:'injection-plan',permission:'approve'},
    'approve-batch':{scope:'injection-plan:approve-batch',view:'injection-plan',permission:'approve'},
    start:{scope:'injection-plan:start',view:'injection-plan'},
    complete:{scope:'injection-plan:complete',view:'injection-plan'},
  },
  '/api/purchase-requests': {
    'edit-request':{scope:'purchase:edit-request',view:'purchase',permission:'edit'},
    'under-review':{scope:'purchase:under-review',view:'purchase',permission:'approve'},
    approve:{scope:'purchase:approve',view:'purchase',permission:'approve'},
    reject:{scope:'purchase:reject',view:'purchase',permission:'approve'},
    'start-purchase':{scope:'purchase:start-purchase',view:'purchase'},
    'mark-purchased':{scope:'purchase:mark-purchased',view:'purchase'},
    'mark-received':{scope:'purchase:mark-received',view:'purchase'},
    'report-receipt-discrepancy':{scope:'purchase:report-receipt-discrepancy',view:'purchase'},
    'receipt-discrepancy-note':{scope:'purchase:receipt-discrepancy-note',view:'purchase'},
  },
  '/api/inventory-counts': {
    save:{scope:'count:save',view:'inventory-counts'},
    submit:{scope:'count:submit',view:'inventory-counts'},
    refresh:{scope:'count:refresh',view:'inventory-counts'},
    approve:{scope:'count:approve',view:'inventory-counts',permission:'approve'},
    return:{scope:'count:return',view:'inventory-counts',permission:'approve'},
  },
  '/api/warehouse-transfers': {
    'reject-delivery':{scope:'transfer:reject-delivery',view:'transfer',permission:'approve'},
    'confirm-return':{scope:'transfer:confirm-return',view:'transfer',permission:'approve'},
    dispatch:{scope:'transfer:dispatch',view:'transfer'},
    receive:{scope:'transfer:receive',view:'transfer',permission:'approve'},
    'request-raw-parts':{scope:'transfer:request-raw-parts',view:'transfer',permission:'approve'},
    'deliver-raw-parts':{scope:'transfer:deliver-raw-parts',view:'transfer'},
    'qc-approve':{scope:'transfer:qc-approve',view:'transfer',permission:'approve',qc:true},
    'qc-reject':{scope:'transfer:qc-reject',view:'transfer',permission:'approve',qc:true},
  },
  '/api/cleanroom-material-requests': {
    update:{scope:'cleanroom:update',view:'cleanroom-requests',permission:'edit'},
    return:{scope:'cleanroom:return',view:'cleanroom-requests',permission:'approve'},
    deliver:{scope:'cleanroom:deliver',view:'cleanroom-requests',permission:'approve'},
    cancel:{scope:'cleanroom:cancel',view:'cleanroom-requests',permission:'approve'},
  },
};
export const operationDefinition = (url,action='create') => action==='create' ? operationScopes[url] : operationActions[url]?.[action];
/** @returns {{scope:string,view:string,permission?:'record'|'edit'|'approve',qc?:boolean}|undefined} */
export const operationScopeDefinition = scope => [...Object.values(operationScopes),...Object.values(operationActions).flatMap(actions=>Object.values(actions))].find(definition=>definition.scope===scope);
