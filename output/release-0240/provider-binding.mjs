export function bindTerminal({baselineIds,startedAt,message,releases}){
 const valid=condition=>{if(!condition)throw Error('PROVIDER_TERMINAL_BINDING')};
 valid(Array.isArray(baselineIds)&&baselineIds.length>0&&new Set(baselineIds).size===baselineIds.length);
 valid(Number.isFinite(Date.parse(startedAt))&&typeof message==='string'&&message.length>0&&Array.isArray(releases));
 const fresh=releases.filter(r=>!baselineIds.includes(r._id));
 valid(fresh.every(r=>typeof r._id==='string'&&['DEPLOY','ENV_UPDATE'].includes(r.type)&&['READY','FAILED'].includes(r.state)&&Date.parse(r.createdAt)>=Date.parse(startedAt)));
 const deployments=fresh.filter(r=>r.type==='DEPLOY');valid(deployments.length===1);
 valid(deployments[0].message===message);return deployments[0];
}
