import test from 'node:test';import assert from 'node:assert/strict';
import {el009VarianceAmount} from '../app/lib/el009-variance-policy.mjs';
const line={id:'L',catalogItemId:'C',quantity:'1',unit:'عدد',el009LinePolicy:'owner-500-v1'};
const catalog={id:'C',code:'EL009',baseUnit:'رول'};
test('variance uses the pinned policy only when recorded activity fits its cutover era',()=>{
 const base={line,catalog,cutover:'2026-11-17 12:00:00'};
 assert.equal(el009VarianceAmount({...base,policy:'legacy-v1',activity:[{created_at:'2026-11-17 11:59:59'}]}).amount,1);
 assert.equal(el009VarianceAmount({...base,policy:'owner-500-v1',activity:[{created_at:'2026-11-17 12:00:01'}]}).amount,0.002);
 for(const value of [{policy:'legacy-v1',activity:[{created_at:'2026-11-17 12:00:01'}]},{policy:'owner-500-v1',activity:[{created_at:'2026-11-17 11:59:59'}]},{policy:'legacy-v1',activity:[{created_at:''}]},{policy:'',activity:[]}])assert.equal(el009VarianceAmount({...base,...value}).valid,false);
});
