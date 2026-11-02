import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {parseIntegerInput} from '../../app/lib/integer-input.mjs';
import {workspaceFunction} from './workspace-selection.mjs';

export function assertActionDialogIntegerField() {
  const IntegerInput=workspaceFunction('WorkspaceShared','IntegerInput',{React,...React,parseIntegerInput});
  const ActionDialog=workspaceFunction('WorkspaceShared','ActionDialog',{React,...React,IntegerInput});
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
