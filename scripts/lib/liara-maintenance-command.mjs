import {gzipSync} from 'node:zlib';
// Direct exec avoids racing interactive terminal startup. Liara's command parser
// strips shell quotes: base64url regex literals preserve one quote-free argument.
// Callers must reference secrets from environment variables, never interpolate them.
export function liaraMaintenanceCommand(script) {
 if(typeof script!=='string'||!script.trim())throw Error('Maintenance script required');
 const encoded=gzipSync(Buffer.from(script,'utf8')).toString('base64url');
 const command=`node -e eval(require(/node:zlib/.source).gunzipSync(Buffer.from(/${encoded}/.source,/base64url/.source)).toString())`;
 // Reserve 1024 URL-safe token bytes and all current endpoint parameters. Refuse
 // oversized scripts before opening a socket; do not include script or secrets.
 const query=new URLSearchParams({token:'x'.repeat(1024),cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''});
 if(Buffer.byteLength('/v1/exec?'+query)>7000)throw Error('Maintenance command exceeds request budget');
 return command;
}
