"""Register of folders and containers this work created (made.jsonl). A folder counts as ours only by path and file system identity together; only such folders are cleared, removed or moved."""
import json,os,shutil,stat,time
from locks import lock
from pathlib import Path
B=Path(__file__).parent;F=B/'made.jsonl';SET=None      # SET: the runner's set, noted with every entry
def ident(p):s=os.stat(p);return[s.st_dev,s.st_ino]
def note(**k):
    with lock('made'),open(F,'a',encoding='utf8') as f:f.write(json.dumps(dict(time=time.strftime('%F %T'),set=SET,**k))+'\n')
def rows(kind):
    if not F.exists():return[]
    with lock('made'):t=open(F,encoding='utf8').read()
    return[x for x in map(json.loads,t.splitlines()) if x['kind']==kind]
def ours(p):
    """True if p is a registered folder or lies in one."""
    p=Path(os.path.abspath(p));reg={(os.path.normcase(x['path']),*x['id']) for x in rows('folder')}
    return any(q.exists() and (os.path.normcase(str(q)),*ident(q)) in reg for q in[p,*p.parents])
def need(p):
    if not ours(p):raise RuntimeError(f'not created by this work, left alone: {p}')
def folder(p):
    """Creates a folder and registers it. An existing one is accepted only if it is ours."""
    p=Path(os.path.abspath(p))
    if p.exists():need(p);return p
    p.mkdir(parents=False);note(kind='folder',path=str(p),id=ident(p));return p
def rmtree(p):
    need(p)
    def fix(f,q,e):os.chmod(q,stat.S_IWRITE);f(q)
    for k in range(20):
        try:
            if Path(p).exists():shutil.rmtree(p,onexc=fix)
            return
        except OSError:time.sleep(1)
    raise RuntimeError(f'cannot remove {p}')
def sessions(set=None):
    """Ids of sessions the runner started: sessions.txt and the state files."""
    with lock('sessions'):t=open(B/'sessions.txt').read().splitlines()
    r={l.split()[0] for l in t if len(l.split()[0])==36 and set in(None,l.split()[1])}
    return r|{json.load(open(f,encoding='utf8'))['sid'] for f in (B/'out').glob(f'{set or "*"}/*/state.json')}-{None}
