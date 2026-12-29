"""reread.py <round>: repository files whose text a branch printed (Read, or cat/sed -n/head/tail/nl in a shell command) and that the base had printed before"""
import json,re,sys
from pathlib import Path
O=Path(__file__).parent/'out'/sys.argv[1]
P=re.compile(r"(?:src|tools|tests|docs|config)/[\w./{},*-]+\.(?:mjs|json|md)|README\.md|package\.json")
def expand(s):
    m=re.search(r'\{([^{}]*)\}',s)
    return [y for x in m[1].split(',') for y in expand(s[:m.start()]+x+s[m.end():])] if m else [s]
import fnmatch
KEEP=next(Path(r'C:/Users/Alexander/AppData/Local/Temp/parcel-desk/keep').rglob('package.json')).parent
ALL=[p.relative_to(KEEP).as_posix() for p in KEEP.rglob('*') if p.is_file() and p.suffix in('.mjs','.json','.md') and '.git' not in p.parts and not p.relative_to(KEEP).as_posix().startswith(('data','var'))]
W=re.compile(r"(?:src|tools|tests|docs|config)(?:/[\w./{},*-]*)?|README\.md|package\.json|\*[\w.*]+")
def match(w):
    return {a for x in expand(w) for a in ALL if a==x or a.startswith(x.rstrip('/')+'/') or fnmatch.fnmatch(a,x)}
def shown(d):
    out=set()
    f=d/'calls.json'
    L=json.load(open(f,encoding='utf8')) if f.exists() else __import__('run').uses(str(d/'transcript.jsonl'))
    for c in L:
        i=c.get('input') or {}
        if c.get('name')=='Read':out.add(re.sub(r'.*/desk/','',i.get('file_path','').replace('\\','/')))
        cmd=i.get('command','') or ''
        cmd=re.sub(r"<<-?\s*'?(\w+)'?.*?\n\1\b",'',cmd,flags=re.S)
        if not re.search(r'\b(cat|sed -n|head|tail|nl)\b',cmd):continue
        for part in re.split(r'&&|\|\||;|\n',cmd):
            if re.match(r'\s*(cat|sed -n|head|tail|nl|for \w+ in|find|git ls-files|do cat)\b',part) and '>' not in re.sub(r'2>\S+|=>','',part):
                for w in W.findall(part):out|=match(w)
    return out
b=shown(O/'base');print('base printed',len(b),'files')
for d in sorted(O.iterdir()):
    if d.name!='base' and (d/'transcript.jsonl').exists():
        s=shown(d);print(f'{d.name:15s} printed {len(s):2d} files, {len(s&b):2d} of them again:',' '.join(sorted(s&b)))
