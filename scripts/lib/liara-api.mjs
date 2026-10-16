import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
export const liaraApp='bpa-erp-copy-20261015';
export async function liaraToken(){
 if(process.env.LIARA_API_TOKEN)return process.env.LIARA_API_TOKEN;
 const auth=JSON.parse(await fs.readFile(path.join(os.homedir(),'.liara-auth.json'),'utf8'));
 const token=auth.accounts?.['bpa-erp-migration']?.api_token;if(!token)throw Error('Liara deployment credential missing');return token;
}
export function liaraApi(token){return async(endpoint,{method='GET',body}={})=>{
 if(!/^\/v1\/[A-Za-z0-9_/-]+$/.test(endpoint))throw Error('Unexpected Liara API endpoint');
 const response=await fetch('https://api.liara.ir'+endpoint,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Liara API request failed: '+response.status);
 const text=await response.text();return text?JSON.parse(text):null;
};}
