import {gzipSync,brotliCompressSync,constants} from 'node:zlib';
// Direct exec avoids racing interactive terminal startup. Liara's command parser
// strips shell quotes: base64url regex literals preserve one quote-free argument.
// Callers must reference secrets from environment variables, never interpolate them.
export function liaraMaintenanceCommand(script) {
 if(typeof script!=='string'||!script.trim())throw Error('Maintenance script required');
 const bytes=Buffer.from(script,'utf8');
 const gzip=gzipSync(bytes,{level:9}).toString('base64url'),brotli=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:10}}).toString('base64url');
 const compact=brotli.length+12<gzip.length,encoded=compact?brotli:gzip,decompress=compact?'brotliDecompressSync':'gunzipSync';
 const command=`node -e eval(require(/node:zlib/.source).${decompress}(Buffer.from(/${encoded}/.source,/base64url/.source)).toString())`;
 // Reserve 1024 URL-safe token bytes and all current endpoint parameters. Refuse
 // oversized scripts before opening a socket; do not include script or secrets.
 const query=new URLSearchParams({token:'x'.repeat(1024),cmd:command,project_id:'bpa-erp-copy-20261015',teamID:''});
 if(Buffer.byteLength('/v1/exec?'+query)>7000)throw Error('Maintenance command exceeds request budget');
 return command;
}
