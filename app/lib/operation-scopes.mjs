export const operationScopes = Object.freeze({
  '/api/module-records': {scope:'module:create',view:'module'},
  '/api/workflow-records': {scope:'workflow:create',view:'forms'},
  '/api/packaging-batches': {scope:'packaging:create',view:'packaging'},
  '/api/sterile-dispatches': {scope:'sterile:create',view:'sterile-dispatch'},
  '/api/warehouse-transfers': {scope:'transfer:create',view:'transfer'},
  '/api/cleanroom-material-requests': {scope:'cleanroom:create',view:'cleanroom-requests'},
});

const operationActions = {
  '/api/warehouse-transfers': {
    dispatch:{scope:'transfer:dispatch',view:'transfer'},
    receive:{scope:'transfer:receive',view:'transfer',permission:'approve'},
    'qc-approve':{scope:'transfer:qc-approve',view:'transfer',permission:'approve',qc:true},
    'qc-reject':{scope:'transfer:qc-reject',view:'transfer',permission:'approve',qc:true},
  },
  '/api/cleanroom-material-requests': {
    deliver:{scope:'cleanroom:deliver',view:'cleanroom-requests',permission:'approve'},
  },
};
export const operationDefinition = (url,action='create') => action==='create' ? operationScopes[url] : operationActions[url]?.[action];
/** @returns {{scope:string,view:string,permission?:'record'|'approve',qc?:boolean}|undefined} */
export const operationScopeDefinition = scope => [...Object.values(operationScopes),...Object.values(operationActions).flatMap(actions=>Object.values(actions))].find(definition=>definition.scope===scope);
