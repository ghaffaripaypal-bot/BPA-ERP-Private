from pathlib import Path
import hashlib,json,subprocess,sys,datetime
root=Path.cwd();out=root/'output/reports-apk4';p=out/'final-gates-source.json'
files=[f for f in subprocess.check_output(['git','ls-files','-z'],encoding='utf-8').split('\0') if f and not f.startswith(('docs/','output/','.beads/'))]
state={f:hashlib.sha256((root/f).read_bytes()).hexdigest() for f in files if (root/f).is_file()}
head=subprocess.check_output(['git','rev-parse','HEAD'],encoding='utf-8').strip()
if '--check' in sys.argv:
    previous=json.loads(p.read_text(encoding='utf-8'));changed=[f for f in sorted(set(previous['files'])|set(state)) if previous['files'].get(f)!=state.get(f)]
    proof={'capturedSourceCommit':previous['sourceCommit'],'checkedHead':head,'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'unchanged':not changed,'changed':changed,'files':len(state)}
    (out/'final-gates-source-check.json').write_text(json.dumps(proof,indent=2),encoding='utf-8');print(json.dumps(proof,indent=2));sys.exit(0 if not changed else 1)
else:
    proof={'scope':'All tracked files except docs/, output/, .beads/; ignored dependencies and build products are outside this proof','sourceCommit':head,'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'files':state};p.write_text(json.dumps(proof,indent=2),encoding='utf-8');print(json.dumps({'sourceCommit':head,'files':len(state)},indent=2))
