"""Moves the transcripts of my own other test sessions out of ~/.claude/projects while a branch runs, and back. Nothing is deleted."""
import re,shutil,sys
from pathlib import Path
B=Path(__file__).parent;PR=Path.home()/'.claude/projects';SHELF=B/'shelf'
def mine():return{x.split()[0] for x in open(B/'sessions.txt') if re.match(r'[0-9a-f]{8}-',x)}
def hide(keep=()):
    n=[]
    for d in PR.glob('*parcel-desk*'):
        for p in list(d.iterdir()):
            if p.name[:36] in mine() and p.name[:36] not in keep:
                t=SHELF/d.name;t.mkdir(parents=True,exist_ok=True);shutil.move(str(p),str(t/p.name));n.append(p.name)
    return n
def back(only=None):
    n=[]
    for d in SHELF.glob('*parcel-desk*'):
        for p in list(d.iterdir()):
            if only is None or p.name[:36]==only:shutil.move(str(p),str(PR/d.name/p.name));n.append(p.name)
    return n
if __name__=='__main__':print(hide(sys.argv[2:]) if sys.argv[1]=='hide' else back())
