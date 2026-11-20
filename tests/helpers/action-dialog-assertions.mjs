import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as localeFormat from '../../app/lib/locale-format.mjs';
import {parseIntegerInput} from '../../app/lib/integer-input.mjs';
import {workspaceFunction} from './workspace-selection.mjs';

export function assertActionDialogIntegerField() {
  const IntegerInput=workspaceFunction('WorkspaceShared','IntegerInput',{React,...React,...localeFormat,parseIntegerInput,DraftForm:({draftId:_draftId,migrateNativeDraft:_migrate,children,...props})=>React.createElement('form',props,children),useDraftState:(_id,_field,initial)=>React.useState(initial),useDraftActions:()=>({commit(){},clear(){},hasDraft:false,hydrating:false})});
  const ActionDialog=workspaceFunction('WorkspaceShared','ActionDialog',{React,...React,...localeFormat,IntegerInput,DraftForm:({draftId:_draftId,migrateNativeDraft:_migrate,children,...props})=>React.createElement('form',props,children),useDraftState:(_id,_field,initial)=>React.useState(initial),useDraftActions:()=>({commit(){},clear(){},hasDraft:false,hydrating:false})});
  const render=value=>renderToStaticMarkup(React.createElement(ActionDialog,{options:{title:'آزمون',fields:[{name:'fixture-count',label:'تعداد',type:'number',value,required:true}]},onCancel(){},onConfirm(){}}));
  const valid=render('۱۲۳۴');
  assert.match(valid,/inputMode="numeric"/);
  assert.match(valid,/type="hidden" name="fixture-count" value="1234"/);
  assert.doesNotMatch(valid,/type="number"/);
  const invalid=render('1.5');
  assert.match(invalid,/aria-invalid="true"/);
  assert.match(invalid,/type="hidden" name="fixture-count" value=""/);
  assert.match(invalid,/role="alert"/);
}
