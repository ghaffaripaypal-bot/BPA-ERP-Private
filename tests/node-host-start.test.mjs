import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareMountRoots,dropPrivileges} from '../deployment/node-host/start.mjs';
test('mounted roots are prepared before irreversible privilege drop; records are never recursively modified',async()=>{
 const calls=[],directory={isDirectory:()=>true,isSymbolicLink:()=>false};let uid=0,gid=0;
 const filesystem={async lstat(p){if(p==='/app/secondary')throw Object.assign(Error(),{code:'ENOENT'});return directory;},async realpath(p){return p;},async chown(p,u,g){calls.push(['chown',p,u,g]);},async chmod(p,mode){calls.push(['chmod',p,mode]);}};
 const system={getuid:()=>uid,getgid:()=>gid,setgroups:g=>calls.push(['groups',g]),setgid:g=>{gid=g;calls.push(['gid',g]);},setuid:u=>{uid=u;calls.push(['uid',u]);}};
 await dropPrivileges(system,filesystem);
 assert.deepEqual(calls,[['chown','/app/data',1000,1000],['chmod','/app/data',0o700],['chown','/app/backup-volume',1000,1000],['chmod','/app/backup-volume',0o700],['groups',[]],['gid',1000],['uid',1000]]);
 calls.length=0;await dropPrivileges(system,filesystem);assert.deepEqual(calls,[]);
 await assert.rejects(dropPrivileges({getuid:()=>123,getgid:()=>123},filesystem),/UNPRIVILEGED/);
 await assert.rejects(prepareMountRoots({...filesystem,realpath:async()=>'/elsewhere'}),/UNSAFE_DATA_MOUNT/);
 await assert.rejects(prepareMountRoots({...filesystem,lstat:async()=>({...directory,isSymbolicLink:()=>true})}),/UNSAFE_DATA_MOUNT/);
});
