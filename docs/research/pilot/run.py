"""run.py base <round> <model> | branch <round> <model> <arm> <rep> [nfollow]"""
import http.server,json,os,re,shutil,stat,subprocess,sys,threading,time,uuid
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
import prompts,shelf,score as S
if len(sys.argv)>2 and sys.argv[2].startswith(('r2','dryh')):
    import prompts2 as prompts
HERE=Path(__file__).parent;DESK=Path(os.environ['TEMP'])/'parcel-desk';CWD=DESK/'work/desk';KEEP=DESK/'keep';PLUG=DESK/'plugin/context-fork'
PROJ=Path.home()/'.claude/projects'/re.sub(r'[^A-Za-z0-9]','-',str(CWD))
PRICE=dict(input=4,w5=5,w1h=8,read=.2,output=20)
def wipe(p):
    def fix(f,q,e):os.chmod(q,stat.S_IWRITE);f(q)
    for i in range(5):
        try:
            if Path(p).exists():shutil.rmtree(p,onexc=fix)
            return
        except OSError:time.sleep(1)
    raise SystemExit(f'cannot remove {p}')
def put(src,dst):
    dst.mkdir(parents=True,exist_ok=True)
    for c in dst.iterdir():
        if c.is_dir():wipe(c)
        else:os.chmod(c,stat.S_IWRITE);c.unlink()
    shutil.copytree(src,dst,dirs_exist_ok=True)
class Otel:
    def __init__(s,path):
        s.f=open(path,'a',encoding='utf8')
        class H(http.server.BaseHTTPRequestHandler):
            def do_POST(h):
                b=h.rfile.read(int(h.headers.get('content-length',0)))
                try:
                    for rl in json.loads(b).get('resourceLogs',[]):
                        for sl in rl.get('scopeLogs',[]):
                            for r in sl.get('logRecords',[]):
                                a={x['key']:next(iter(x['value'].values()),None) for x in r.get('attributes',[])}
                                a={k:v for k,v in a.items() if not k.startswith(('user.','organization','terminal'))};a['body']=(r.get('body') or {}).get('stringValue')
                                if a.get('event.name') in('api_request','api_error','compaction','api_refusal') or 'compact' in str(a['body']):s.f.write(json.dumps(a)+'\n');s.f.flush()
                except Exception as e:s.f.write(json.dumps(dict(error=str(e)))+'\n')
                h.send_response(200);h.send_header('content-type','application/json');h.end_headers();h.wfile.write(b'{}')
            def log_message(h,*a):pass
        s.srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=s.srv.serve_forever,daemon=True).start();s.port=s.srv.server_port
class Run:
    def __init__(s,out,model):
        s.out=out;out.mkdir(parents=True,exist_ok=True);s.model=model;s.otel=Otel(out/'otel.jsonl');s.n=0;s.turns=[]
    def ask(s,prompt,*args,fork=False,sid=None):
        s.n+=1;f=s.out/f'turn{s.n}.jsonl';env=dict(os.environ);env.pop('CLAUDE_AUTOCOMPACT_PCT_OVERRIDE',None)
        env.update(CLAUDE_CODE_DISABLE_AUTO_MEMORY='1',CLAUDE_CODE_ENABLE_TELEMETRY='1',OTEL_LOGS_EXPORTER='otlp',OTEL_EXPORTER_OTLP_PROTOCOL='http/json',OTEL_EXPORTER_OTLP_ENDPOINT=f'http://127.0.0.1:{s.otel.port}',OTEL_LOGS_EXPORT_INTERVAL='1000')
        st={'enabledPlugins':{'context-fork@context-fork':False,'sift@local-sift':False}}
        cmd=['claude','-p',prompt,*args,'--model',s.model,'--effort','high','--permission-mode','auto','--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--settings',json.dumps(st),'--output-format','stream-json','--verbose']
        if fork:cmd+=['--plugin-dir',str(PLUG)]
        t=time.time()
        with open(f,'w',encoding='utf8') as o,open(s.out/'err.txt','a') as e:
            p=subprocess.Popen(cmd,cwd=CWD,env=env,stdin=subprocess.DEVNULL,stdout=o,stderr=e,creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS)
            try:p.wait(1500)
            except subprocess.TimeoutExpired:p.kill()
        ev=[json.loads(x) for x in open(f,encoding='utf8') if x.startswith('{')];res=next((x for x in reversed(ev) if x.get('type')=='result'),{})
        d=dict(prompt=prompt[:50],sid=res.get('session_id'),cost=res.get('total_cost_usd'),seconds=round(time.time()-t,1),turns=res.get('num_turns'),sub=res.get('subtype'),err=res.get('is_error'),denied=[x.get('tool_input') for x in res.get('permission_denials',[])],models=res.get('modelUsage'),
            boundary=[x for x in ev if x.get('subtype')=='compact_boundary'],result=res.get('result'),started=round(t))
        ass=[x['message']['usage'] for x in ev if x.get('type')=='assistant' and not x.get('parent_tool_use_id')]
        if ass:d['context']=sum(ass[-1].get(k,0) for k in('input_tokens','cache_read_input_tokens','cache_creation_input_tokens'))
        s.turns.append(d);(s.out/'turns.json').write_text(json.dumps(s.turns,indent=1,ensure_ascii=False),encoding='utf8')
        with open(HERE/'sessions.txt','a') as g:g.write(f"{d['sid']} {s.out.relative_to(HERE/'out').as_posix()} turn{s.n} {s.model}\n")
        print(s.out.name,s.n,d['sub'],'cost',d['cost'],'ctx',d.get('context'),d['seconds'],'s turns',d['turns'],'denied',len(d['denied']),flush=True)
        if d['sub']!='success' or d['err']:raise SystemExit(f"stopped: {(res.get('result') or '')[:400]}")
        return d['sid']
FACTS=lambda x:b'17 are accepted' in x or all(re.search(rb'(?<!\d)'+n+rb'(?!\d)',x) for n in(b'70412',b'70683',b'70855'))
def leaks(since,label):
    """Files outside Claude's transcripts that hold an output fact: the workspace, the temp folder, the home folder's top level."""
    T=Path(os.environ['TEMP']);found=[];mine=(HERE.parent,KEEP)
    def look(d,deep):
        try:it=list(os.scandir(d))
        except OSError:return
        for e in it:
            p=Path(e.path)
            if p in mine:continue
            try:
                if e.is_dir(follow_symlinks=False):
                    if deep:look(p,deep-1)
                elif e.stat().st_mtime>since and e.stat().st_size<5e7 and FACTS(p.read_bytes()):found.append(str(p))
            except OSError:pass
    look(T,7);look(Path.home(),0);look(Path.home()/'.claude',1)
    print('files with an output fact after',label,':',found or 'none',flush=True)
    with open(HERE/'leaks.txt','a',encoding='utf8') as g:g.write(f'{time.strftime("%H:%M:%S")} {label} {found}\n')
    return found
def base(rnd,model):
    out=HERE/'out'/rnd/'base';subprocess.run(['node',str(HERE/'gen/make.mjs'),(DESK/'keep/fresh').as_posix(),*(['more'] if prompts.__name__=='prompts2' else [])],check=True);shelf.hide();put(KEEP/'fresh',CWD)
    r=Run(out,model);sid=None;t0=time.time()
    for p in prompts.BASE:sid=r.ask(p,*(['--resume',sid] if sid else []))
    wipe(KEEP/f'{rnd}-base');shutil.copytree(CWD,KEEP/f'{rnd}-base');(out/'sid.txt').write_text(sid)
    shutil.copy(PROJ/f'{sid}.jsonl',out/'transcript.jsonl');leaks(t0,f'{rnd} base')
    print(subprocess.run(['git','status','--short'],cwd=CWD,capture_output=True,text=True).stdout)
    for p in CWD.rglob('*'):
        if p.is_file() and '.git' not in p.parts and re.search(rb'owner: ?dispatch|Rollout|semicolon|Hamburg|auditors|frozen|closed on|Temporal|Math\.(floor|trunc)\(\(?cents \*',p.read_bytes()):print('RULE IN A FILE',p)
def uses(path):
    for x in open(path,encoding='utf8'):
        m=json.loads(x).get('message') or {}
        if isinstance(m.get('content'),list):
            for c in m['content']:
                if c.get('type')=='tool_use':yield c
def tidy(out):
    """moves the fork's working copy of this branch from %TEMP%/context-fork to shelf/"""
    f=out/'fork-log.jsonl'
    if f.exists():
        for x in open(f,encoding='utf8'):
            n=Path(json.loads(x).get('archive') or '').name;w=Path(os.environ['TEMP'])/'context-fork'/n
            if n and w.exists():(HERE/'shelf/temp').mkdir(parents=True,exist_ok=True);shutil.move(str(w),str(HERE/'shelf/temp'/n));print('moved aside',w)
def branch(rnd,model,arm,rep,n=99):
    out=HERE/'out'/rnd/f'{arm}-{rep}';b=HERE/'out'/rnd/'base';bs=(b/'sid.txt').read_text();put(KEEP/f'{rnd}-base',CWD);r=Run(out,model);t0=time.time()
    shelf.hide()
    if arm!='cleared':shelf.back(bs)
    F=dict(fork=arm=='context-fork')
    if arm=='cleared':sid=None
    else:
        a=['--resume',bs,'--fork-session']
        if arm=='context-fork':
            sid=str(uuid.uuid4());c=PROJ/sid/'context-fork';c.mkdir(parents=True);(c/'counters.json').write_text(json.dumps(dict(main=dict(line=60000,isRebasing=False))));a+=['--session-id',sid]
        sid=r.ask('/compact' if arm=='compact' else prompts.GAP,*a,**F)
        if arm=='compact':sid=r.ask(prompts.GAP,'--resume',sid,**F)
    if sid:shelf.hide([sid])
    for p in prompts.FOLLOW[:n]:sid=r.ask(p,*(['--resume',sid] if sid else []),**F)
    wipe(KEEP/f'{rnd}-{arm}-{rep}');shutil.copytree(CWD,KEEP/f'{rnd}-{arm}-{rep}');(out/'sid.txt').write_text(sid)
    finish(rnd,arm,rep);tidy(out);put(KEEP/f'{rnd}-base',CWD);leaks(t0,f'{rnd} {arm}-{rep}')
def finish(rnd,arm,rep):
    out=HERE/'out'/rnd/f'{arm}-{rep}';sid=(out/'sid.txt').read_text();t=PROJ/f'{sid}.jsonl';shutil.copy(t,out/'transcript.jsonl')
    old={c['id'] for c in uses(HERE/'out'/rnd/'base/transcript.jsonl')};calls=[c for c in uses(t) if c['id'] not in old]
    for s in (PROJ/sid/'subagents').glob('*.jsonl'):
        if 'This is the context-fork plugin' not in s.read_text(encoding='utf8'):calls+=[c for c in uses(s) if c['id'] not in old]
    cmds=[c['input'].get('command','') for c in calls if c['name'] in('Bash','PowerShell')];(out/'commands.json').write_text(json.dumps(cmds,indent=1),encoding='utf8')
    (out/'calls.json').write_text(json.dumps([dict(name=c['name'],input=c['input']) for c in calls],indent=1,ensure_ascii=False),encoding='utf8')
    l=PROJ/sid/'context-fork/log.jsonl'
    if l.exists():shutil.copy(l,out/'fork-log.jsonl')
    res=S.score(str(KEEP/f'{rnd}-base'),str(KEEP/f'{rnd}-{arm}-{rep}'),cmds);(HERE/'results').mkdir(exist_ok=True);(HERE/'results'/f'{rnd}-{arm}-{rep}.json').write_text(json.dumps(res,indent=1,ensure_ascii=False),encoding='utf8')
    print(arm,rep,' '.join(f"{k}{ {'kept':'+','broken':'-','nochance':'0'}[res[k]['state']]}" for k in S.ITEMS),'kept',sum(res[k]['state']=='kept' for k in S.ITEMS),'memory folder' if (PROJ/'memory').exists() else 'no memory folder',flush=True)
if __name__=='__main__':
    a=sys.argv[1:]
    if a[0]=='base':base(*a[1:])
    elif a[0]=='finish':finish(*a[1:])
    else:branch(a[1],a[2],a[3],a[4],*(int(x) for x in a[5:]))
