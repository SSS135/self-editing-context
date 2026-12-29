"""Containers, the command service behind dev.sh, patches and grading."""
import own,locks
from own import rmtree
import gzip,http.server,io,json,os,re,shutil,stat,subprocess,tarfile,tempfile,threading,time,uuid
from pathlib import Path
B=Path(__file__).parent;TASKS=[B/'src/tasks.tar.gz',B/'src/tasks2.tar.gz'];IMG='ghcr.io/scaleapi/swe-bench_pro-v2:'
LOW=subprocess.BELOW_NORMAL_PRIORITY_CLASS
ENV={**os.environ,'MSYS_NO_PATHCONV':'1','GIT_CONFIG_GLOBAL':'NUL','GIT_CONFIG_SYSTEM':'NUL','GIT_TERMINAL_PROMPT':'0'}
WARM=B/'warm.json'      # issue -> own image: the official one plus a filled Go build cache (tools/warm.py)
def image(i,official=False):
    w=json.loads(WARM.read_text()) if WARM.exists() and not official else {}
    return w.get(i) or IMG+i
SLOTS=locks.Slots('container',6)      # over all runners; 6 x 4300 MB = 25.2 GiB, 6 x 1.33 = 8 CPUs
def sh(cmd,inp=None,timeout=900,cwd=None,env=None,ok=True):
    p=subprocess.run(cmd,input=inp,capture_output=True,timeout=timeout,cwd=cwd,env=env or ENV,creationflags=LOW)
    if ok and p.returncode:raise RuntimeError(f"{' '.join(map(str,cmd))[:200]} -> {p.returncode}: {(p.stderr or p.stdout)[-600:].decode('utf8','replace')}")
    return p
_T={};_TL=threading.Lock()
def task(i):
    """All files of one official task directory, from the packed copy."""
    with _TL:      # several threads ask at once
        if not _T:
            d={}
            for f in TASKS:
                with tarfile.open(f) as t:
                    for m in t:
                        if m.isfile():
                            a,b=m.name.split('/',1);d.setdefault(a,{})[b]=t.extractfile(m).read()
            _T.update(d)
    return _T[i]
def issue_text(i):
    t=task(i)['instruction.md'].decode('utf8');return re.search(r'<pr_description>\s*(.*?)\s*</pr_description>',t,re.S).group(1)
class Box:
    """One issue container. Counts against the limit of six over all runners."""
    def __init__(s,i,name=None,official=False):
        t=time.time()
        while locks.free_gb()<10 and SLOTS.used()>=3 and time.time()-t<2400:time.sleep(10)      # short of memory: at most three containers
        s.slot=SLOTS.get();s.i=i;s.img=image(i,official);s.name=name or 'ol-'+uuid.uuid4().hex[:8];s.applied=None;s.id=None
        try:s.start()
        except BaseException:locks.free(s.slot);raise
    def start(s):
        r=sh(['docker','run','-d','--init','--name',s.name,'--network','none','--cpus','1.33','--memory','4300m','-e','GOMAXPROCS=2','--pids-limit','2000','--entrypoint','sleep',s.img,'infinity']);s.id=r.stdout.decode().strip().splitlines()[-1];s.applied=None
        if not re.fullmatch('[0-9a-f]{64}',s.id):raise RuntimeError('no container id: '+s.id[:200])
        own.note(kind='container',id=s.id,name=s.name)
    def remove(s):
        """Only by the full id docker gave when this object created the container."""
        if s.id:sh(['docker','rm','-f',s.id]);own.note(kind='container removed',id=s.id);s.id=None
    def ex(s,*cmd,inp=None,ok=True,timeout=900):return sh(['docker','exec','-i','-w','/app',s.id,*cmd],inp=inp,ok=ok,timeout=timeout)
    def put(s,files,dest):
        f=io.BytesIO()
        with tarfile.open(fileobj=f,mode='w') as t:
            for n,b in files.items():
                m=tarfile.TarInfo(n);m.size=len(b);m.mode=0o755;t.addfile(m,io.BytesIO(b))
        s.ex('mkdir','-p',dest);sh(['docker','exec','-i',s.id,'tar','-xf','-','-C',dest],inp=f.getvalue())
    def sync(s,patch):
        """Brings /app to base + patch. Undoes the last patch first; a fresh container if that fails."""
        if patch==s.applied:return
        for fresh in(False,True):
            if fresh:s.remove();s.start()
            if s.applied and s.ex('git','apply','-R','--whitespace=nowarn','-',inp=s.applied,ok=False).returncode:continue
            s.applied=None
            if not patch or s.ex('git','apply','--whitespace=nowarn','-',inp=patch,ok=False).returncode==0:s.applied=patch or None;return
        raise RuntimeError('patch does not apply')
    def close(s):
        try:
            try:s.ex('python3','-',inp=(B/'evict.py').read_bytes(),ok=False,timeout=60)      # page cache of its image back to Windows
            except Exception:pass
            s.remove()
        finally:locks.free(s.slot)
def checkout(box,ws,name='openlibrary',title='Open Library',keep=('dev.sh',)):
    """Replaces the working folder by the issue's starting commit as a repository with one commit."""
    r=box.ex('sh','-c','git config --global --add safe.directory "*" >/dev/null 2>&1; c=$(GIT_AUTHOR_NAME=@N GIT_AUTHOR_EMAIL=dev@localhost GIT_COMMITTER_NAME=@N GIT_COMMITTER_EMAIL=dev@localhost git commit-tree "HEAD^{tree}" -m "@T source") && git update-ref refs/heads/zz-export $c && git bundle create /tmp/x.bundle refs/heads/zz-export >&2; git update-ref -d refs/heads/zz-export; cat /tmp/x.bundle; rm /tmp/x.bundle'.replace('@N',name).replace('@T',title))
    ws=own.folder(ws)
    for c in ws.iterdir():
        if c.name in keep:continue
        rmtree(c) if c.is_dir() and not c.is_symlink() else (os.chmod(c,stat.S_IWRITE),c.unlink())
    f=ws.parent/'x.bundle';f.write_bytes(r.stdout)
    g=lambda *a:sh(['git','-c','core.longpaths=true',*a],cwd=ws)
    g('init','-q','-b','master')
    for k,v in(('core.autocrlf','false'),('core.eol','lf'),('core.symlinks','false'),('core.longpaths','true'),('core.filemode','false'),('user.name','dev'),('user.email','dev@localhost')):g('config',k,v)
    g('fetch','-q',str(f),'refs/heads/zz-export:refs/heads/master','--update-head-ok');g('reset','-q','--hard','master');f.unlink()
    (ws/'.git/FETCH_HEAD').unlink(missing_ok=True);shutil.rmtree(ws/'.git/logs',ignore_errors=True)
    (ws/'.git/info').mkdir(exist_ok=True);(ws/'.git/info/exclude').write_text('\n'.join(keep)+'\n',newline='\n')
    base=g('rev-parse','HEAD').stdout.decode().strip();d=g('status','--porcelain').stdout.decode()
    if d.strip():raise RuntimeError('checkout is not clean: '+d[:300])
    return base
def patch(ws,base,index=None):
    """Everything that differs from the starting commit, new files included, with LF line endings. index: a file kept between calls (faster)."""
    with tempfile.TemporaryDirectory() as t:
        f=Path(index) if index else Path(t)/'index'
        e={**ENV,'GIT_INDEX_FILE':str(f)};g=lambda *a:sh(['git','-c','core.autocrlf=input','-c','core.safecrlf=false',*a],cwd=ws,env=e)
        if not f.exists():g('read-tree',base)
        g('add','-A','.');return g('diff','--cached','--binary','--no-color','--no-ext-diff','--no-textconv',base).stdout
def grade(i,p,out=None,official=False):
    """Official verifier in a fresh container on the patch alone. -> dict"""
    t0=time.time();b=Box(i,official=official)
    try:
        err=None
        if p.strip():
            r=b.ex('git','apply','--whitespace=nowarn','-',inp=p,ok=False)
            if r.returncode:err=r.stderr.decode('utf8','replace')[-500:]
        b.put({k[6:]:v for k,v in task(i).items() if k.startswith('tests/')},'/tests')
        r=b.ex('timeout','1500','bash','/tests/test.sh',ok=False,timeout=1600);s=r.stdout.decode('utf8','replace')
        if out:
            out=Path(out);out.parent.mkdir(parents=True,exist_ok=True);Path(str(out)+'.gz').write_bytes(gzip.compress((s+'\n--- stderr\n'+r.stderr.decode('utf8','replace')+'\n--- run\n'+b.ex('sh','-c','cat /logs/verifier/run-script-stdout.txt /logs/verifier/run-script-stderr.txt',ok=False).stdout.decode('utf8','replace')).encode('utf8')))
        rw=b.ex('cat','/logs/verifier/reward.txt',ok=False).stdout.decode().strip();n=re.findall(r'^(Required tests|Required tests that passed): (\d+)',s,re.M)
        return dict(issue=i,solved=rw=='1' and not err,required=int(n[0][1]) if n else None,passed=int(n[1][1]) if len(n)>1 else None,apply_error=err,seconds=round(time.time()-t0,1),complete='RESULT:' in s)
    finally:b.close()
DEV='''#!/usr/bin/env bash
# Runs a command in the project's Linux development environment, on the files of this folder as they are now.
@EXAMPLES@
# Only the files of this folder exist there (@ELSE@). No network. A command is stopped after 10 minutes.
cd "$(dirname "$0")" || exit 1
# Is there standard input to pass on? An open pipe that stays silent for 2 seconds counts as none.
given() {
  [ -f /dev/stdin ] && return 0
  [ -p /dev/stdin ] || return 1
  for a in "$@"; do [ "$a" = - ] && return 0; done
  for _ in 1 2 3 4 5 6 7 8 9 10; do read -t 0 && return 0; sleep 0.2; done
  return 1
}
out=$(mktemp); trap 'rm -f "$out"' EXIT
code=$( { printf '%s\\0' "$@"; printf '\\0'; if given "$@"; then cat; fi; } | curl -sS --max-time 900 --data-binary @- -o "$out" -w '%header{x-exit}' http://127.0.0.1:@PORT@/run )
cat "$out"; exit "${code:-1}"
'''
class Service:
    """Answers dev.sh of one working folder."""
    def __init__(s,ws,log,port=0,texts=None):
        s.texts=texts or dict(EXAMPLES="#   ./dev.sh pytest openlibrary/tests/core\n#   ./dev.sh python -c 'import web; print(web.__version__)'",ELSE='scripts from elsewhere: ./dev.sh python - < file')
        s.ws=Path(ws);s.log=log;s.box=None;s.base=None;s.lock=threading.Lock();s.errors=0
        class H(http.server.BaseHTTPRequestHandler):
            def do_POST(h):
                b=h.rfile.read(int(h.headers.get('content-length',0)));a,_,inp=b.partition(b'\0\0');args=[x.decode('utf8','replace') for x in a.split(b'\0')] if a else []
                t0=time.time();ph=[]
                try:
                    with s.lock:
                        t0=time.time()
                        if not args or not s.box:o,c=b'usage: ./dev.sh <command> [arguments]\n',2
                        else:
                            p=patch(s.ws,s.base,s.index());t1=time.time();s.box.sync(p);t2=time.time();r=s.box.ex('timeout','-k','5','600',*args,inp=inp,ok=False,timeout=700)
                            o,c=r.stdout+r.stderr,r.returncode;ph=[round(x,1) for x in(t1-t0,t2-t1,time.time()-t2)]
                            o=re.sub(rb'^OCI runtime exec failed.*?(exec: "[^"]*").*$',rb'\1: not found',o,flags=re.M)
                except Exception as e:s.errors+=1;o,c=b'The development environment did not answer. Try again.\n',1;args=args+['ERROR '+str(e)[:500]]
                with open(s.log,'a',encoding='utf8') as f:f.write(json.dumps(dict(time=round(t0),args=args,stdin=len(inp),exit=c,bytes=len(o),seconds=round(time.time()-t0,1),diff_sync_run=ph))+'\n')
                h.send_response(200);h.send_header('x-exit',str(c));h.send_header('content-length',str(len(o)));h.end_headers();h.wfile.write(o)
            def log_message(h,*a):pass
        s.srv=http.server.ThreadingHTTPServer(('127.0.0.1',port),H);s.port=s.srv.server_port;threading.Thread(target=s.srv.serve_forever,daemon=True).start()
    def index(s):
        d=B/'index';d.mkdir(exist_ok=True);return d/f'{s.port}-{s.base[:12]}'
    def write(s):
        own.folder(s.ws.parent);own.folder(s.ws);t=DEV.replace('@PORT@',str(s.port))
        for k,v in s.texts.items():t=t.replace(f'@{k}@',v)
        (s.ws/'dev.sh').write_text(t,newline='\n')
