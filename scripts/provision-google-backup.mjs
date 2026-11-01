// Owner-authorized Drive configuration on the existing maintenance app only.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {googlePrivateRequest} from './lib/google-private-http.mjs';
import {liaraToken,liaraApi,liaraApp} from './lib/liara-api.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),output=path.join(root,'output/liara-migration'),file=path.join(output,'google-drive-settings.private.json');
const config=JSON.parse(await fs.readFile(file,'utf8'));
if(config.scope!=='https://www.googleapis.com/auth/drive.file'||!config.refreshToken)throw Error('Owner-authorized file-scoped Drive access required');
if(!config.folderId){
 const r=await googlePrivateRequest('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,refresh_token:config.refreshToken,grant_type:'refresh_token'})});
 if(!r.ok)throw Error('Google refresh failed: '+r.status);const token=await r.json();
 const headers={Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'};
 const query=new URLSearchParams({q:"name = 'BPA ERP Automatic Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",fields:'files(id,webViewLink)'});
 const existing=await googlePrivateRequest('https://www.googleapis.com/drive/v3/files?'+query,{headers});
 if(!existing.ok)throw Error('Drive folder lookup failed: '+existing.status);const matches=(await existing.json()).files||[];
 if(matches.length>1)throw Error('Multiple automatic backup folders; inspect before retrying');
 let data=matches[0];
 if(!data){
  const folder=await googlePrivateRequest('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink',{method:'POST',headers,body:JSON.stringify({name:'BPA ERP Automatic Backups',mimeType:'application/vnd.google-apps.folder',appProperties:{bpaBackupRoot:'v1'}})});
  if(!folder.ok)throw Error('Drive folder creation failed: '+folder.status);data=await folder.json();
 }
 config.folderId=data.id;
 await fs.writeFile(file,JSON.stringify(config,null,2),{mode:0o600});
 await fs.writeFile(path.join(output,'google-drive-owner-authorization.json'),JSON.stringify({ownerAuthorized:true,scope:'drive.file',folderId:data.id,folderUrl:data.webViewLink,automaticServerConfigured:false,at:new Date().toISOString()},null,2));
}
const api=liaraApi(await liaraToken()),{project}=await api('/v1/projects/'+liaraApp),vars=new Map(project.envs.map(x=>[x.key,x.value]));
if(project.scale!==1||vars.get('BPA_ENVIRONMENT')!=='liara-production'||vars.get('BPA_PRODUCTION_ENABLED')!=='0')throw Error('Existing production maintenance host required');
for(const [key,value]of Object.entries({BPA_GOOGLE_CLIENT_ID:config.clientId,BPA_GOOGLE_CLIENT_SECRET:config.clientSecret,BPA_GOOGLE_REFRESH_TOKEN:config.refreshToken,BPA_GOOGLE_BACKUP_FOLDER_ID:config.folderId,BPA_GOOGLE_DRIVE_BACKUP:'0'}))vars.set(key,value);
await api('/v1/projects/update-envs',{method:'POST',body:{project:liaraApp,variables:[...vars].map(([key,value])=>({key,value}))}});
await api('/v1/projects/'+liaraApp+'/actions/restart',{method:'POST'});
await fs.writeFile(path.join(output,'google-drive-server-configuration.json'),JSON.stringify({credentialsProvisioned:true,scope:'drive.file',folderId:config.folderId,uploadFromLiaraVerified:false,automaticBackupEnabled:false,at:new Date().toISOString()},null,2));
console.log('Private Google settings saved on maintenance host; upload verification and scheduler activation still required.');
