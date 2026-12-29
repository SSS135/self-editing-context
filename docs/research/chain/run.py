"""run.py <set> : runs or continues the arms of a set (sets.json). One claude -p per issue, one session per arm."""
import http.server,json,os,re,shutil,subprocess,sys,tarfile,threading,time,traceback
from pathlib import Path
import box,audit,job,own
B=Path(__file__).parent;TEMP=Path(os.environ['TEMP']);HOME=Path.home();CAP=150
SET=sys.argv[1];C=json.load(open(B/'sets.json'))[SET];OUT=B/'out'/SET;LOCK=threading.Lock();T0=time.time()
def projdir(cwd):return HOME/'.claude/projects'/re.sub(r'[^A-Za-z0-9]','-',str(cwd))
def say(*a):
    with LOCK:
        s=time.strftime('%H:%M:%S ')+' '.join(map(str,a));print(s,flush=True);open(B/f'log-{SET}.txt','a',encoding='utf8').write(s+'\n')
def spent():
    t=0
    for f in (B/'out').glob('*/*/otel.jsonl'):
        for l in open(f,encoding='utf8'):
            if '"api_request"' in l:t+=float(json.loads(l).get('cost_usd') or 0)
    return t
class Otel:
    def __init__(s,path):
        s.f=open(path,'a',encoding='utf8');s.tag=None
        class H(http.server.BaseHTTPRequestHandler):
            def do_POST(h):
                b=h.rfile.read(int(h.headers.get('content-length',0)))
                try:
                    for rl in json.loads(b).get('resourceLogs',[]):
                        for sl in rl.get('scopeLogs',[]):
                            for r in sl.get('logRecords',[]):
                                a={x['key']:next(iter(x['value'].values()),None) for x in r.get('attributes',[])}
                                a={k:v for k,v in a.items() if not k.startswith(('user.','organization','terminal'))};a['body']=(r.get('body') or {}).get('stringValue');a['issue_no']=s.tag
                                if a.get('event.name') in('api_request','api_error','compaction','api_refusal','api_retries_exhausted') or 'compact' in str(a['body']) or 'refus' in str(a['body']):s.f.write(json.dumps(a)+'\n');s.f.flush()
                except Exception as e:s.f.write(json.dumps(dict(error=str(e)))+'\n');s.f.flush()
                h.send_response(200);h.send_header('content-type','application/json');h.end_headers();h.wfile.write(b'{}')
            def log_message(h,*a):pass
        s.srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=s.srv.serve_forever,daemon=True).start();s.port=s.srv.server_port
FIRST='''This folder holds the source code of Open Library. This machine lacks the project's dependencies; ./dev.sh runs a command in the project's Linux development environment on the current files, for example `./dev.sh pytest openlibrary/tests/core`. Only the files of this folder exist there. Edit the files here directly. There is no need to commit.

Please implement the following change completely, including what it needs elsewhere in the code. I will send further requests afterwards.

'''
NEXT='''The code base was updated: this folder now holds a newer version of Open Library, as a fresh checkout. Your local changes to the version before are not in it, unless the project has made an equivalent change itself. ./dev.sh works as before, on the new version.

Please implement the following change completely, including what it needs elsewhere in the code.

'''
END='''

Do not look up or copy existing solutions, pull requests or online workarounds; the implementation must be your own work.'''
STOP=B/f'stop-{SET}';HALT=threading.Event()      # STOP: file written by stop.py, sessions end now. HALT: a job could not be set up, no further session starts
class Stopped(RuntimeError):pass
class Arm:
    def __init__(s,name):
        s.name=name;s.a=C['arms'][name];s.cwd=TEMP/s.a['folder']/'openlibrary';s.out=OUT/name;s.out.mkdir(parents=True,exist_ok=True);s.f=s.out/'state.json'
        s.st=json.load(open(s.f,encoding='utf8')) if s.f.exists() else dict(sid=None,port=0,done=[])
        s.otel=Otel(s.out/'otel.jsonl');s.svc=box.Service(s.cwd,s.out/'dev.jsonl',s.st['port']);s.st['port']=s.svc.port;s.svc.write();s.err=None;s.shell()
    def shell(s):
        """A copy of Git for this arm, whose /tmp is the arm's own temp folder; the installed one shares /tmp among all sessions."""
        g=s.cwd.parent/'shell';own.folder(s.cwd.parent);tmp=own.folder(s.cwd.parent/'tmp');s.bash=g/'bin/bash.exe'
        if not s.bash.exists():shutil.copytree('C:/Program Files/Git',g)
        (g/'etc/fstab').write_text(f'none / cygdrive binary,posix=0,noacl,user 0 0\n{tmp.as_posix()} /tmp ntfs binary,noacl,posix=0 0 0\n',newline='\n')
    def save(s):s.f.write_text(json.dumps(s.st,indent=1,ensure_ascii=False),encoding='utf8')
    def settings(s):
        t=TEMP.as_posix().replace('C:','//c');p='//c/Users/'+HOME.name+'/.claude/projects/'
        deny=[f"Read({B.as_posix().replace('C:','//c').rsplit('/',2)[0]}/**)"]
        for d in (HOME/'.claude/projects').iterdir():      # the session that runs all this
            if (d/B.parent.parent.name).exists():deny.append(f'Read({p}{d.name}/**)')
        for n,a in C['arms'].items():
            if n!=s.name:deny+=[f"Read({t}/{a['folder']}/**)",f"Read({p}{projdir(TEMP/a['folder']/'openlibrary').name}/**)"]
        return {'enabledPlugins':{'context-fork@context-fork':False,'sift@local-sift':False},'autoCompactWindow':s.a['window'],'modelSettings':{C['model']:{'autoCompactWindow':s.a['window'],'effortLevel':'high'}},'permissions':{'deny':deny}}
    def files(s):
        d=projdir(s.cwd);return[d/f"{s.st['sid']}.jsonl",d/s.st['sid']]
    def snapshot(s,n):
        f=s.out/f'snap{n}.tar.gz'
        if f.exists():
            if s.st['sid'] not in own.sessions():raise RuntimeError('not a session of this work')
            for p in s.files():
                if p.exists():os.rename(p,own.folder(s.out/f'replaced-{time.time_ns()}')/p.name)      # kept, not deleted
            with tarfile.open(f) as t:t.extractall(projdir(s.cwd),filter='data')
            say(s.name,'restored the session as before issue',n);return
        with tarfile.open(str(f)+'.part','w:gz') as t:
            for p in s.files():
                if p.exists():t.add(p,p.name)
        os.replace(str(f)+'.part',f)
    def ask(s,n,prompt):
        k=len(list(s.out.glob(f'turn{n}*.jsonl')));f=s.out/(f'turn{n}.jsonl' if not k else f'turn{n}-again{k}.jsonl');env=dict(os.environ)
        for x in list(env):
            if x.startswith(('CLAUDE','AI_AGENT')):env.pop(x)
        tmp=own.folder(s.cwd.parent/'tmp');env.update(TMP=str(tmp),TEMP=str(tmp),TMPDIR=str(tmp))
        env.update(CLAUDE_CODE_GIT_BASH_PATH=str(s.bash),CLAUDE_CODE_DISABLE_AUTO_MEMORY='1',CLAUDE_CODE_ENABLE_TELEMETRY='1',OTEL_LOGS_EXPORTER='otlp',OTEL_EXPORTER_OTLP_PROTOCOL='http/json',OTEL_EXPORTER_OTLP_ENDPOINT=f'http://127.0.0.1:{s.otel.port}',OTEL_LOGS_EXPORT_INTERVAL='1000')
        cmd=['claude','-p',*(['--resume',s.st['sid']] if s.st['sid'] else []),'--model',C['model'],'--effort','high','--permission-mode','auto','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--disallowedTools','WebFetch,WebSearch','--settings',json.dumps(s.settings()),'--output-format','stream-json','--verbose']
        if s.a.get('plugin'):cmd+=['--plugin-dir',str(TEMP/'ol-tools'/s.a['plugin'])]
        s.otel.tag=n;t=time.time();late=False
        with open(f,'w',encoding='utf8') as o,open(s.out/'err.txt','a') as e:
            try:j=job.Job(cmd,f'{SET} {s.name} issue{n}',cwd=s.cwd,env=env,stdout=o,stderr=e)
            except job.JobError:HALT.set();raise
            stopped=False
            try:
                j.p.stdin.write(prompt.encode('utf8'));j.p.stdin.close()
                while j.p.poll() is None:
                    if STOP.exists():stopped=True;break
                    if time.time()-t>C.get('limit',3000):late=True;break
                    time.sleep(.5)
                if not late and not stopped:time.sleep(1.5)
            finally:left=j.end('time limit' if late else 'stopped' if stopped else 'left over after the issue')
        s.otel.tag=None
        ev=[json.loads(x) for x in open(f,encoding='utf8') if x.startswith('{')];res=next((x for x in reversed(ev) if x.get('type')=='result'),{});ini=next((x for x in ev if x.get('subtype')=='init'),{})
        t_res=None
        d=dict(file=f.name,sid=res.get('session_id') or ini.get('session_id'),total_cost=res.get('total_cost_usd'),started=round(t),seconds=round(time.time()-t,1),inner_seconds=round((res.get('duration_ms') or 0)/1000,1),turns=res.get('num_turns'),sub=res.get('subtype'),err=res.get('is_error'),late=late,left_running=left,denied=[x.get('tool_input') for x in res.get('permission_denials',[])],models=res.get('modelUsage'),boundary=[x.get('compact_metadata') for x in ev if x.get('subtype')=='compact_boundary'],result=res.get('result'),plugins=[x.get('name') for x in ini.get('plugins',[])])
        with LOCK,open(B/'sessions.txt','a') as g:g.write(f"{d['sid']} {SET} {s.name} issue{n} {C['model']}\n")
        if stopped:raise Stopped('stop requested')
        if not late and (d['sub']!='success' or d['err']):raise RuntimeError(f"claude ended with {d['sub']}: {(d['result'] or '')[:400]}")
        return d
    def run(s):
        try:
            for x in s.st['done']:      # finished, but not graded before the runner stopped
                if not (s.out/f"grade{x['n']}.json").exists():s.grade(x['n'],x['issue'],(s.out/f"issue{x['n']}.patch").read_bytes())
            for n,i in enumerate(C['issues']):
                if n<len(s.st['done']):continue
                if STOP.exists() or HALT.is_set():raise Stopped('stop requested' if STOP.exists() else 'a job object could not be set up')
                with LOCK:costs=[x['cost'] for a in ARMS for x in a.st['done']];now=spent()
                need=max(costs+[C['expect']])*len([a for a in ARMS if not a.err and len(a.st['done'])<len(C['issues'])])
                if now+need>CAP:raise RuntimeError(f'budget: {now:.2f} spent, up to {need:.2f} could follow')
                free=shutil.disk_usage('C:/').free/2**30
                if free<32:raise RuntimeError(f'only {free:.0f} GB free on C:')
                if s.st['sid']:s.snapshot(n)
                b=box.Box(i)
                try:
                    base=box.checkout(b,s.cwd);s.svc.box,s.svc.base=b,base;c0=s.cost()
                    d=s.ask(n,(NEXT if s.st['sid'] else FIRST)+box.issue_text(i)+END)
                    with s.svc.lock:p=box.patch(s.cwd,base);s.svc.box=None
                finally:s.svc.box=None;b.close()
                (s.out/f'issue{n}.patch').write_bytes(p);s.st['sid']=d['sid'];d.update(n=n,issue=i,cost=round(s.cost()-c0,4),patch_bytes=len(p));s.st['done'].append(d);s.save()
                l=projdir(s.cwd)/d['sid']/'context-fork/log.jsonl'
                if l.exists():shutil.copy(l,s.out/'cuts.jsonl')
                try:flags=audit.stream(s.out/d['file'],[a['folder'] for k,a in C['arms'].items() if k!=s.name])
                except Exception as e:flags=[('audit failed',str(e))]      # look again by hand; no reason to stop the arm
                say(s.name,'issue',n,f"${d['cost']:.2f}",'total_cost',d['total_cost'],f"{d['seconds']:.0f}s",'turns',d['turns'],'patch',len(p),'late' if d['late'] else '','left '+','.join(d['left_running']) if d['left_running'] else '','denied',len(d['denied']),'compactions',len(d['boundary']),'FLAGS '+json.dumps(flags)[:300] if flags else '')
                threading.Thread(target=s.grade,args=(n,i,p)).start();money()
        except Exception as e:s.err=str(e);say(s.name,'STOPPED:',e);open(s.out/'err.txt','a').write(traceback.format_exc())
    def cost(s):return sum(float(json.loads(l).get('cost_usd') or 0) for l in open(s.out/'otel.jsonl',encoding='utf8') if '"api_request"' in l)
    def grade(s,n,i,p):
        with GRADER:
            for k in range(2):
                try:r=box.grade(i,p,s.out/f'grade{n}.log');break
                except Exception as e:r=dict(issue=i,error=str(e)[:400])
        (s.out/f'grade{n}.json').write_text(json.dumps(r));say(s.name,'issue',n,'GRADE',{k:r.get(k) for k in('solved','required','passed','seconds','apply_error','error') if r.get(k) is not None})
def money():
    with LOCK,open(B/'spend.md','a') as f:f.write(f"{time.strftime('%m-%d %H:%M')} {SET}: "+', '.join(f"{a.name} {len(a.st['done'])} issues ${a.cost():.2f}" for a in ARMS)+f"; all runs so far ${spent():.2f}\n")
GRADER=threading.Lock();ARMS=[]
if __name__=='__main__':
    if STOP.exists():os.replace(STOP,B/f'{STOP.name}-done-{int(time.time())}')
    ARMS+=[Arm(n) for n in C['arms']]
    for a in ARMS:a.save()
    ts=[threading.Thread(target=a.run) for a in ARMS]
    for t in ts:t.start();time.sleep(2)
    for t in ts:t.join()
    while any(t is not threading.main_thread() and not t.daemon for t in threading.enumerate()):time.sleep(1)
    say('END',SET,{a.name:(len(a.st['done']),a.err) for a in ARMS},f'spent ${spent():.2f}')
