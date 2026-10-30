from pathlib import Path
import json,re
out=Path('output/reports-apk4');src=out/'browser-final/summary.json'
if not src.exists(): raise SystemExit('Browser final summary missing')
s=json.loads(src.read_text(encoding='utf-8-sig'));rows=[];skips=[]
for t in s['tests']:
    log=Path(t['log']);text=log.read_text(encoding='utf-8-sig',errors='replace')
    number=lambda n:int((re.search(r'^# '+n+r' (\d+)$',text,re.M)or[None,0])[1])
    rows.append({'file':t['file'],'exit':t['exit'],'tests':number('tests'),'pass':number('pass'),'fail':number('fail'),'cancelled':number('cancelled'),'skipped':number('skipped'),'timedOut':t['timedOut'],'sourceUnchanged':t['sourceUnchanged']})
    for line in text.splitlines():
        if '# SKIP' in line:skips.append({'file':t['file'],'reason':line.strip()})
proof={'finished':s.get('finished'),'interrupted':s.get('interrupted'),'files':len(rows),'passedFiles':sum(t['exit']==0 and not t['skipped'] and t['tests']>0 and not t['timedOut'] and t['sourceUnchanged'] for t in rows),'filesWithSkips':[t['file'] for t in rows if t['skipped']],'failedExecutionFiles':[t['file'] for t in rows if t['exit']!=0 or t['fail'] or t['cancelled'] or t['timedOut'] or not t['sourceUnchanged']],'tests':sum(t['tests'] for t in rows),'pass':sum(t['pass'] for t in rows),'fail':sum(t['fail'] for t in rows),'cancelled':sum(t['cancelled'] for t in rows),'skipped':sum(t['skipped'] for t in rows),'skips':skips,'strictRunnerFailedFiles':s.get('failedFiles'),'rows':rows}
(out/'final-browser-summary.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in proof.items() if k!='rows'},ensure_ascii=False,indent=2))
