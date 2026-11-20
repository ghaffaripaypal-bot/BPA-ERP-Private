/* eslint-disable @typescript-eslint/no-explicit-any -- ERP record payloads from the untyped domain modules/API are dynamic; a shared domain model is the proper follow-up */
import {createElement,type ComponentProps,type ComponentType} from 'react';

export function createPublicCodeComponent<T extends ComponentType<any>>(importer:()=>Promise<{default:T}>){
 // This resource holds executable public code only, never records or a user.
 // The wrapper's identity is fixed; there is no Lazy-to-component child swap.
 let component:T|null=null,promise:Promise<void>|null=null,error:unknown,failed=false;
 const preload=()=>{
  if(!promise)promise=Promise.resolve().then(importer).then(module=>{
   if(typeof module?.default!=='function')throw Error('PUBLIC_COMPONENT_INVALID');
   component=module.default;
  }).catch(reason=>{error=reason;failed=true;throw reason;});
  return promise;
 };
 const Component=(props:ComponentProps<T>)=>{
  if(failed)throw error;
  if(!component)throw preload();
  return createElement(component,props);
 };
 return Object.assign(Component,{preload});
}
