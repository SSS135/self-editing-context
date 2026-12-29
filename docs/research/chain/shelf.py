"""shelf.py hide|restore <set>: moves everything the set's own sessions left behind (ids from sessions.txt) out of sight, or back."""
import json,os,re,sys
import own
from pathlib import Path
B=Path(__file__).parent;TEMP=Path(os.environ['TEMP']);PR=Path.home()/'.claude/projects';do,SET=sys.argv[1:3];SH=B/'shelf'/SET;M=SH/'moved.json'
DIR=(json.load(open(B/'sets.json'))[SET].get('project') or dict(dir='openlibrary'))['dir']
moved=json.load(open(M)) if M.exists() else []
if do=='hide':
    ids=own.sessions(SET)
    fold=[a['folder'] for a in json.load(open(B/'sets.json'))[SET]['arms'].values()];src=[]
    for i in ids:src+=[*PR.glob(f'*/{i}*'),*(TEMP/'context-fork').glob(f'*{i}*'),*(TEMP/'claude').glob(f'*/{i}*')]
    for f in fold:
        if (TEMP/f).exists():own.need(TEMP/f);src.append(TEMP/f)
    for f in fold:
        p=PR/re.sub(r'[^A-Za-z0-9]','-',str(TEMP/f/DIR))
        if p.exists():
            other={x.stem for x in p.glob('*.jsonl')}-own.sessions()
            if other:raise RuntimeError(f'{p} also holds sessions that are not ours: {other}')
            src.append(p)
    SH.mkdir(parents=True,exist_ok=True)
    for p in dict.fromkeys(src):
        if not p.exists():continue
        q=SH/f'{len(moved)}-{p.name}';os.rename(p,q);moved.append([str(p),str(q)]);M.write_text(json.dumps(moved,indent=1));print('hid',p)
else:
    while moved:
        p,q=moved[-1];Path(p).parent.mkdir(parents=True,exist_ok=True);os.rename(q,p);moved.pop();M.write_text(json.dumps(moved,indent=1));print('back',p)
