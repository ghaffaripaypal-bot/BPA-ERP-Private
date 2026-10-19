import {gzipSync} from 'node:zlib';
// Direct exec avoids racing interactive terminal startup. The command parser
// removes shell quotes, so the JavaScript argument uses a compressed hex literal.
// Callers must reference secrets from environment variables, never interpolate them.
export function liaraMaintenanceCommand(script) {
 if(typeof script!=='string'||!script.trim())throw Error('Maintenance script required');
 const hex=gzipSync(Buffer.from(script,'utf8')).toString('hex');
 return `node -e eval(require(String.fromCharCode(110,111,100,101,58,122,108,105,98)).gunzipSync(Buffer.from((0x${hex}n).toString(16),String.fromCharCode(104,101,120))).toString())`;
}
