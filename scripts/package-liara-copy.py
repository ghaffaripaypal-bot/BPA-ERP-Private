"""Private copy package. Never archive the checkout or output directory wholesale."""
import pathlib,zipfile,hashlib,json,sys
root=pathlib.Path(__file__).resolve().parents[1]
context=root/'output/liara-migration/copy-context'
suffix=sys.argv[1] if len(sys.argv)>1 else 'v1'
if not suffix.isalnum():raise SystemExit('Invalid version suffix')
target=root/('output/liara-migration/bpa-erp-copy-20261015-'+suffix+'.zip')
allowed={'start.mjs','server.mjs','http.mjs','environment.mjs','sqlite.mjs','files.mjs','routes.mjs','package.json','package-lock.json','private-config.json','Dockerfile','.dockerignore','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','jobs.mjs','push.mjs','push-schema.mjs','application-jobs.mjs'}
if target.exists(): raise SystemExit('Preserve existing package; do not overwrite')
files=[]
for p in context.rglob('*'):
    if not p.is_file():continue
    r=p.relative_to(context)
    if any(x in r.parts for x in ['node_modules','data','.git']):continue
    if len(r.parts)==1 and r.name in allowed:files.append(p)
    elif r.parts[0] in {'seed','public'}:
        if p.is_symlink():raise RuntimeError('No symlink in migration package')
        files.append(p)
    else:raise RuntimeError('Unexpected package path')
with zipfile.ZipFile(target,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for p in sorted(files):archive.write(p,p.relative_to(context).as_posix())
report={'files':len(files),'bytes':target.stat().st_size,'sha256':hashlib.file_digest(target.open('rb'),'sha256').hexdigest(),'containsProductionCopy':True,'public':False}
(target.parent/'copy-archive-summary.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report))
