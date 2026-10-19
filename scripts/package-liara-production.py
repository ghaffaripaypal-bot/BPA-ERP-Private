"""Package one reviewed private production context, including a fresh seed only for first cutover."""
import pathlib,zipfile,hashlib,json,sys
root=pathlib.Path(__file__).resolve().parents[1]
output=root/'output/liara-migration'
suffix=sys.argv[1] if len(sys.argv)==2 else ''
if not suffix.isalnum():raise SystemExit('Unique alphanumeric artifact suffix required')
context=output/'production-context'
config=json.loads((context/'private-config.json').read_text(encoding='utf8'))
if config['origin']!='https://erp.evotecmed.com':raise SystemExit('Authorized production origin required')
allowed={'start.mjs','server.mjs','http.mjs','environment.mjs','sqlite.mjs','files.mjs','routes.mjs','package.json','package-lock.json','private-config.json','Dockerfile','.dockerignore','barrier.mjs','backup.mjs','scheduler.mjs','cloud-backups.mjs','disk-backups.mjs','drive-backups.mjs','jobs.mjs','push.mjs','push-schema.mjs','application-jobs.mjs'}
target=output/('bpa-erp-production-'+suffix+'.zip')
if target.exists():raise SystemExit('Preserve existing production artifacts')
files=[]
for p in context.rglob('*'):
    if p.is_symlink():raise SystemExit('Symlinks are not permitted')
    if not p.is_file():continue
    relative=p.relative_to(context)
    if any(x in relative.parts for x in ['node_modules','data','.git']):raise SystemExit('Unexpected dependency or runtime data')
    if not(len(relative.parts)==1 and p.name in allowed) and relative.parts[0] not in {'public','seed'}:raise SystemExit('Unexpected production artifact path')
    files.append(p)
with zipfile.ZipFile(target,'x',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for p in sorted(files):archive.write(p,p.relative_to(context).as_posix())
report={'archive':target.name,'sha256':hashlib.file_digest(target.open('rb'),'sha256').hexdigest(),'bytes':target.stat().st_size,'version':config['version'],'containsSeed':(context/'seed').exists(),'origin':config['origin']}
(output/'production-artifact.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report))
