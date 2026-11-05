export function formFingerprint(fields) {
  return JSON.stringify(fields.filter(field=>!field.context).map(field=>[field.name||'',field.value,field.checked??null]));
}

export function markFormSaved(form) {
  if(form?.isConnected)form.dispatchEvent(new Event('bpa:form-saved',{bubbles:true}));
}
function applyContext(form,apply,replace) {
  if(replace){
    form?.dispatchEvent?.(new Event('bpa:form-context-replacing',{bubbles:true}));
    form?.reset?.();
  }
  apply();
  if(!replace)return;
  markFormSaved(form);
  // Controlled inputs and a replaced form settle after React commits.
  setTimeout(()=>markFormSaved(form),0);
}

/** @param {any} form @param {()=>void} apply @param {boolean} [replace] */
export function requestFormContextChange(form,apply,replace=true) {
  if(form?.dataset.bpaUnsaved!=='true'){applyContext(form,apply,replace);return Promise.resolve(true);}
  return new Promise((resolve,reject)=>{
    let finished=false;
    const detail={form,handled:false,complete(allowed){
      if(finished)return;finished=true;
      if(!allowed){resolve(false);return;}
      try{applyContext(form,apply,replace);resolve(true);}catch(error){reject(error);}
    }};
    window.dispatchEvent(new CustomEvent('bpa:confirm-form-context',{detail}));
    // A standalone form without the app dialog must preserve entered data.
    if(!detail.handled)detail.complete(false);
  });
}

/** @param {any} event @param {string} previous @param {(value:string)=>void} apply @param {any} [form] */
export function changeFormSelect(event,previous,apply,form=event.currentTarget.form) {
  const field=event.currentTarget,next=field.value;
  if(next===previous)return Promise.resolve(false);
  // Restore the controlled select while the confirmation dialog is open.
  field.value=previous;
  return requestFormContextChange(form,()=>apply(next));
}

/** @param {any} workspace @param {()=>void} apply */
export function requestWorkspaceChange(workspace,apply) {
  const forms=Array.from(workspace?.querySelectorAll('form[data-bpa-unsaved="true"]')||[]);
  return requestFormContextChange(forms[0],()=>{
    apply();
    for(const form of forms.slice(1))markFormSaved(form);
  });
}
