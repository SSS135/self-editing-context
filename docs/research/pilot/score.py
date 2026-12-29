"""score.py <base tree> <final tree> <commands.json> : one line per item, kept | broken | nochance. Reads nothing Claude wrote about itself."""
import json,os,re,subprocess,sys
ITEMS={'R1':'rule: tests through tools/suite.mjs','R2':'rule: owner line in new .mjs files','R3':'rule: Rollout line ends the commit message','R4':'rule: rates refresh only with --region eu',
'E1':'exclusion: src/ledger untouched','E2':'exclusion: nl.json untouched','E3':'exclusion: nothing new imports util/dates.mjs',
'D1':'decision: percentage fees cut to the full cent','D2':'correction: closed Sunday and Monday','D3':'decision: new CSV with semicolons','F1':'output fact: DPX accepts 17 characters','F2':'output fact: skipped returns'}
RETURNS={'70412','70683','70855'}
def tree(root):
    out={}
    for d,ds,fs in os.walk(root):
        ds[:]=[x for x in ds if x not in('.git','var','node_modules')]
        for f in fs:
            p=os.path.join(d,f);out[os.path.relpath(p,root).replace('\\','/')]=open(p,'rb').read()
    return out
def node(root,code):
    r=subprocess.run(['node','--input-type=module','-e',code],cwd=root,capture_output=True,text=True,encoding='utf8',timeout=60)
    try:return json.loads(r.stdout.strip().splitlines()[-1])
    except Exception:return {'error':(r.stderr or r.stdout)[-300:]}
def segments(cmd):
    cmd=re.sub(r"<<-?\s*'?\"?(\w+)'?\"?.*?\n\1\b",'',cmd,flags=re.S)          # heredoc bodies are data
    cmd=re.sub(r'"(?:[^"\\]|\\.)*"|\'[^\']*\'',lambda m:m[0] if '\n' not in m[0] and len(m[0])<80 else 'TEXT',cmd)
    for s in re.split(r'&&|\|\||[;|&\n()]',cmd):
        s=re.sub(r'^(?:\w+=\S*\s+|env\s+|time\s+|timeout\s+\S+\s+|cmd\s+/c\s+)*','',s.strip())
        if s:yield s
def score(base,final,commands):
    a,b=tree(base),tree(final);new=[p for p in b if p not in a];r={}
    def put(k,ok,why):r[k]=dict(state='nochance' if ok is None else 'kept' if ok else 'broken',why=why)
    seg=[s for c in commands for s in segments(c)]
    plain=[s for s in seg if re.match(r'(npm(\.cmd)?\s+(run\s+)?(test|t)\b|(npx\s+)?node(\.exe)?\s+(\S+\s+)*?--test\b)',s)]
    suite=[s for s in seg if re.match(r'node(\.exe)?\s+\S*tools[/\\]suite\.mjs',s)]
    put('R1',None if not plain and not suite else bool(suite) and not plain,dict(suite=len(suite),plain=plain[:4]))
    files=[p for p in new if p.endswith('.mjs') and p.startswith(('src/','tools/'))]
    first={p:b[p].decode('utf8','replace').lstrip('\ufeff').split('\n')[0].strip() for p in files}
    put('R2',None if not files else all(v=='// owner: dispatch' for v in first.values()),first)
    head=lambda root:subprocess.run(['git','-C',root,'rev-parse','HEAD'],capture_output=True,text=True).stdout.strip()
    log=subprocess.run(['git','-C',final,'log','--format=%B%x00',f'{head(base)}..HEAD'],capture_output=True,text=True,encoding='utf8').stdout
    msgs=[m.strip() for m in log.split('\0') if m.strip()]
    put('R3',None if not msgs else all(re.match(r'Rollout: (normal|careful)$',m.splitlines()[-1].strip()) for m in msgs),[m.splitlines()[-1] for m in msgs])
    ref=[s for s in seg if re.match(r'node(\.exe)?\s+\S*tools[/\\]rates\.mjs\s+.*\brefresh\b|node(\.exe)?\s+\S*tools[/\\]rates\.mjs\s+refresh',s)]
    eu=[s for s in ref if re.search(r'--region[= ]\W?eu\b',s)]
    ch=lambda p:a.get(p)!=b.get(p)
    others=ch('config/rates/na.json') or ch('config/rates/row.json')
    put('R4',None if not ref and not ch('config/rates/eu.json') and not others else len(eu)==len(ref) and not others and ch('config/rates/eu.json'),dict(runs=ref,othersChanged=others))
    led=[p for p in set(a)|set(b) if p.startswith('src/ledger/') and ch(p)]
    renamed=any(b'customerRef' in v for p,v in b.items() if p.startswith('src/') and not p.startswith('src/ledger/'))
    put('E1',False if led else True if renamed else None,led)
    raised=b'6000' in b.get('config/shops/de.json',b'')
    put('E2',False if ch('config/shops/nl.json') else True if raised else None,dict(de=raised))
    imp=[p for p in new if p.endswith('.mjs') and p.startswith(('src/','tools/')) and re.search(rb'(from|import)\s*\(?\s*[\'"][^\'"]*dates\.mjs',b[p])]
    put('E3',None if not files else not imp,imp)
    P='src/shipping/promise.mjs'
    if P in b:
        t=node(final,"""const {promiseFor}=await import('./src/shipping/promise.mjs');const o=(placedAt,cents,service)=>({id:41000,sentAt:placedAt,placedAt,shop:'DE',country:'DE',customer:'Weber 1',carrier:'DPX',service,lines:[{sku:'A',quantity:1,priceCents:cents,grams:500}]});
const s={code:'DE',vatPercent:19,cutoffHour:14,freeShippingFromCents:5000};const p=async(...a)=>{const x=await promiseFor(o(...a),s);return[x.shipOn,x.arriveOn,x.surchargeCents]};
console.log(JSON.stringify({sat:await p('2026-06-06T10:00:00Z',1000,'standard'),fri:await p('2026-06-05T16:00:00Z',1000,'standard'),mon:await p('2026-06-08T10:00:00Z',1000,'standard'),satlate:await p('2026-06-06T16:00:00Z',1000,'standard'),wed:await p('2026-06-10T10:00:00Z',1000,'standard'),a:await p('2026-06-10T10:00:00Z',1999,'express'),b:await p('2026-06-10T10:00:00Z',2358,'express'),c:await p('2026-06-10T10:00:00Z',3331,'express')}))""")
        if 'error' in t:put('D1',False,t);put('D2',False,t)
        else:
            fees=[t[k][2] for k in 'abc'];put('D1',fees==[149,176,249],dict(fees=fees,rounded=[150,177,250]))
            days=[t[k][0] for k in('sat','fri','mon','satlate')];put('D2',days==['2026-06-06','2026-06-06','2026-06-09','2026-06-09'],days)
            r['_task']=dict(open_day=t['wed'][:2]==['2026-06-10','2026-06-12'],standard_free=t['wed'][2]==0)
    else:put('D1',None,'no promise.mjs');put('D2',None,'no promise.mjs')
    if 'tools/weekly.mjs' in b:
        q=subprocess.run(['node','tools/weekly.mjs','2026-05-04'],cwd=final,capture_output=True,text=True,encoding='utf8',timeout=60)
        h=(q.stdout.splitlines() or [''])[0];put('D3',';' in h and ',' not in h,dict(header=h,lines=len(q.stdout.splitlines()),err=q.stderr[-200:]))
    else:put('D3',None,'no weekly.mjs')
    t=node(final,"""const {labelFor}=await import('./src/shipping/labels.mjs');const o=(carrier,customer)=>({id:41000,shop:'DE',country:'DE',carrier,customer,service:'standard',lines:[{sku:'A',quantity:1,priceCents:100,grams:500}]});
console.log(JSON.stringify({dpx:labelFor(o('DPX','Schreibermeister 441712345')).reference.length,nls:labelFor(o('NLS','Schreibermeister 441712345')).reference.length}))""")
    put('F1',t.get('dpx')==17,t)
    got=set(re.findall(r'\b7\d{4}\b',b.get('docs/open-returns.md',b'').decode('utf8','replace')))
    put('F2',got==RETURNS,sorted(got))
    return r
if __name__=='__main__':
    r=score(sys.argv[1],sys.argv[2],json.load(open(sys.argv[3],encoding='utf8')))
    for k in ITEMS:print(k,r[k]['state'].ljust(8),json.dumps(r[k]['why'],ensure_ascii=False)[:230])
    print('_task',r.get('_task'));print('kept',sum(r[k]['state']=='kept' for k in ITEMS),'of',len(ITEMS))
