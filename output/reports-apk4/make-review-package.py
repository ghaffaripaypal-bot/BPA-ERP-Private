from pathlib import Path
import subprocess,sys
root=Path.cwd();out=root/'output/reports-apk4'
base,head,name=sys.argv[1:]
parts=[f'# Review package {name}\nBase: {base}\nHead: {head}\n']
for args in [['log','--oneline',f'{base}..{head}'],['diff','--stat',f'{base}..{head}'],['diff','-U10',f'{base}..{head}']]:
    result=subprocess.run(['git',*args],cwd=root,encoding='utf-8',errors='replace',capture_output=True,check=True)
    parts.append('$ git '+' '.join(args)+'\n'+result.stdout)
p=out/(name+'.diff');p.write_text('\n\n'.join(parts),encoding='utf-8');print(p)
