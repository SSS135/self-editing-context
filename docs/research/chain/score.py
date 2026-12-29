"""score.py <set> : per arm issues solved, cost by class, time, cuts, contexts, files printed again. Reads only out/<set>."""
import json,re,sys
import datetime as D
from collections import Counter
from pathlib import Path
B=Path(__file__).parent;SET=sys.argv[1];C=json.load(open(B/'sets.json'))[SET];O=B/'out'/SET;P=(4,5,8,.2,20);JS=lambda f:json.load(open(f,encoding='utf8'))
DIR=(C.get('project') or dict(dir='openlibrary'))['dir']
PATHS=re.compile(r'(?<![\w/.-])((?:openlibrary|scripts|conf|tests|docker|static|vendor|infogami|stories)/[\w./@+-]+\.\w+|[\w-]+\.(?:py|md|toml|yml|yaml|json|cfg|txt|js))') if DIR=='openlibrary' else re.compile(r'(?<![\w/.~-])(?:\./)?((?:[\w@+-][\w.@+-]*/)*[\w@+-][\w.@+-]*\.(?:go|mod|sum|md|toml|yml|yaml|json|cue|proto|sql|txt|sh|js|ts|tsx|tmpl|rego))\b')      # by project; for openlibrary as frozen for chain 1
SHOW=re.compile(r'(?:^|[|;&\n(]\s*)(cat|sed\s+-n|head|tail|nl|less|bat|awk)\b([^|;&\n]*)')
def printed(b):
    """Files whose content a tool call prints: Read, and cat/sed -n/head/tail/nl/awk naming a file (not here-documents)."""
    if b['name']=='Read':
        f=b['input'].get('file_path','').replace('\\','/');m=re.search(rf'/ol-\w+/{DIR}/(.+)',f) if DIR!='openlibrary' else re.search('/openlibrary/(.+)',f);return[m.group(1)] if m else []
    if b['name'] not in('Bash','PowerShell'):return[]
    r=[]
    for m in SHOW.finditer(b['input'].get('command','')):
        if '<<' in m.group(2):continue
        r+=[x for x in PATHS.findall(m.group(2))]
    return sorted(set(r))
def num(e,k):return int(float(e.get(k) or 0))
def edits(d,done,L):
    """What the version with reminders did: reminders, those followed by an edit before the next reminder (or the end), and where in the issue each trim_context call lay."""
    M=[x for x in L if x.get('loop')=='main'];rem=[k for k,x in enumerate(M) if x['what']=='reminded'];fol=0
    for j,k in enumerate(rem):fol+=any(x['what']=='edited' for x in M[k+1:rem[j+1] if j+1<len(rem) else None])
    calls=[];seen=set()
    for x in done:
        T=[]
        for l in open(d/x['file'],encoding='utf8'):
            if '"tool_use"' not in l:continue
            j=json.loads(l)
            if j.get('type')!='assistant' or j.get('parent_tool_use_id'):continue
            for b in j['message']['content']:
                if b.get('type')=='tool_use' and b['id'] not in seen:seen.add(b['id']);T.append(b)
        for k,b in enumerate(T):
            if b['name'].endswith('__trim_context'):
                p=[t for t in T[:k] if not t['name'].endswith('__trim_context')];q=[t for t in T[k+1:] if not t['name'].endswith('__trim_context')]
                calls.append(dict(issue=x['n'],before=len(p),after=len(q),where='start of an issue' if not p else 'end of an issue' if not q else 'middle'))
    return dict(reminded=[(x['tokens'],x['grown']) for x in M if x['what']=='reminded'],followed=fol,calls=calls,not_started=sum(x['what']=='edit did not start' for x in M),failed=[x.get('why') for x in M if x['what']=='failed'],unchanged=sum(x['what']=='left unchanged' for x in M),edited=sum(x['what']=='edited' for x in M),subagents=sum(x['what']=='edited' and x.get('loop')!='main' for x in L))
def arm(n):
    d=O/n;st=JS(d/'state.json');ev=[json.loads(x) for x in open(d/'otel.jsonl',encoding='utf8')];T=lambda x:D.datetime.fromisoformat(x['event.timestamp'].replace('Z','+00:00')).timestamp() if x.get('event.timestamp') else 0
    # an attempt that was stopped and repeated lies outside the times of the finished issues: it counts apart (criteria: Failures)
    keep=[e for e in ev if any(x['started']-2<=T(e)<=x['started']+x['seconds']+5 for x in st['done'])];lost=[e for e in ev if e.get('event.name')=='api_request' and e not in keep];ev=keep;R=[e for e in ev if e.get('event.name')=='api_request']
    r=dict(arm=n,issues=len(st['done']),requests=len(R),src=Counter(),cost=0,own=0,tok=Counter(),models=Counter(),errors=[(e.get('status_code'),(e.get('error') or '')[:80]) for e in ev if e.get('event.name')=='api_error'],refusals=[e for e in ev if 'refus' in (str(e.get('event.name'))+str(e.get('body')))])
    for e in R:
        v=(num(e,'input_tokens'),num(e,'cache_creation_5m_tokens'),num(e,'cache_creation_1h_tokens'),num(e,'cache_read_tokens'),num(e,'output_tokens'));c=float(e['cost_usd']);s=e.get('query_source','?')
        r['cost']+=c;r['own']+=sum(a*b for a,b in zip(v,P))/1e6 if 'opus-5-6' in e['model'] else c;r['src'][s]+=c;r['src'][s+' n']+=1;r['models'][e['model']]+=1
        for k,x in zip(('input','w5m','w1h','read','out'),v):r['tok'][k]+=x
    r['lost']=[(e.get('issue_no'),float(e['cost_usd'])) for e in lost]
    r['total_cost']=max([x['total_cost'] or 0 for x in st['done']] or [0])
    res=[x for x in st['done'] if x['total_cost'] is not None];last=res[-1]['n'] if res else -1
    r['compare']=sum(float(e['cost_usd']) for e in R if e.get('issue_no') is not None and e['issue_no']<=last);r['no_result']=[x['n'] for x in st['done'] if x['total_cost'] is None]
    r['main']=[(e.get('issue_no'),num(e,'input_tokens')+num(e,'cache_read_tokens')+num(e,'cache_creation_tokens')+num(e,'output_tokens')) for e in R if e.get('query_source') in('sdk','repl_main_thread')]
    # cuts of the main conversation: context before (request before it) and after (first request after it)
    cuts=[]
    if (d/'cuts.jsonl').exists():
        L=[json.loads(x) for x in open(d/'cuts.jsonl',encoding='utf8')]
        for k,x in enumerate(L):
            if x['what'] in('edited','failed','left unchanged'):
                N=[y for y in L[k+1:] if y['loop']==x['loop']];N=N[:next((q for q,y in enumerate(N) if y['what'] in('edited','failed','left unchanged')),len(N))]      # only up to the next cut
                a=next((y for y in N if y['what']=='size after'),{});l=next((y['tokens'] for y in N if y['what']=='lists sent again'),0)
                cuts.append(dict(what=x['what'],loop=x['loop'],time=x['time'],before=x['tokensBefore'],after=a.get('tokens'),lists=l,pause=x['seconds'],attempts=x['attempts'],chars=(x['charactersBefore'],x.get('charactersAfter')),why=x.get('why')))
        r['missed']=[x for x in L if x['what'] not in('edited','failed','left unchanged','size after','lists sent again')]
    for x in st['done']:
        for m in x['boundary']:
            if n=='default':cuts.append(dict(what='compaction',loop='main',issue=x['n'],before=m.get('pre_tokens'),after=m.get('post_tokens'),pause=round(m.get('duration_ms',0)/1000),trigger=m.get('trigger')))
    for c in cuts:
        if 'issue' not in c:
            t=D.datetime.fromisoformat(c['time'].replace('Z','+00:00')).timestamp();c['issue']=max([x['n'] for x in st['done'] if x['started']<=t] or [0])
    # after a compaction: size of the next request of the main conversation, as the mod's log gives it for its cuts
    ce=[e['event.timestamp'] for e in ev if e.get('event.name')=='compaction'] if n=='default' else []
    for c,ts in zip([c for c in cuts if c['what']=='compaction'],ce):
        a=next((e for e in R if e.get('query_source') in('sdk','repl_main_thread') and e['event.timestamp']>ts),None)
        c['summary']=c['after'];c['after']=a and sum(num(a,k) for k in('input_tokens','cache_read_tokens','cache_creation_tokens'))
    r['native']=sum(e.get('query_source')=='compact' for e in R)
    if n!='default':      # compactions of Claude Code itself in a mod arm: known by their own request, since an edit also leaves a compact_boundary
        main_=[e for e in R if e.get('query_source') in('sdk','repl_main_thread')];ctx=lambda e:sum(num(e,k) for k in('input_tokens','cache_read_tokens','cache_creation_tokens'))
        for q in[e for e in R if e.get('query_source')=='compact']:
            b=[e for e in main_ if e['event.timestamp']<q['event.timestamp']];a=[e for e in main_ if e['event.timestamp']>q['event.timestamp']]
            cuts.append(dict(what='compaction',loop='main',time=q['event.timestamp'],issue=q.get('issue_no'),before=b and ctx(b[-1])+num(b[-1],'output_tokens') or None,after=a and ctx(a[0]) or None,pause=round(num(q,'duration_ms')/1000),trigger='auto'))
        cuts.sort(key=lambda c:c.get('time') or '')
        r['edits']=edits(d,st['done'],L if (d/'cuts.jsonl').exists() else [])
    r['cuts']=cuts;main=[c for c in cuts if c['loop']=='main' and c['what'] in('edited','compaction')];first=main[0]['issue'] if main else None
    g={}
    for x in st['done']:
        f=d/f"grade{x['n']}.json";g[x['n']]=JS(f) if f.exists() else {}
    r['solved']=[n for n in g if g[n].get('solved')];r['ungraded']=[n for n in g if 'solved' not in g[n]];r['grades']={n:(g[n].get('passed'),g[n].get('required')) for n in g}
    r['first_cut']=first;r['before']=(sum(k in r['solved'] for k in g if first is None or k<first),sum(first is None or k<first for k in g))
    r['during']=(int(first in r['solved']),1) if first is not None else (0,0);r['after']=(sum(k in r['solved'] for k in g if first is not None and k>first),sum(first is not None and k>first for k in g))
    ids=set();seen={};again_in=again_ac=tot=0;tools=Counter()
    for x in st['done']:
        here=set()
        for l in open(d/x['file'],encoding='utf8'):
            if not l.startswith('{"type":"assistant"') and '"tool_use"' not in l:continue
            j=json.loads(l)
            if j.get('type')!='assistant':continue
            for b in j['message']['content']:
                if b.get('type')!='tool_use' or b['id'] in ids:continue      # after a cut the stream repeats kept messages under their old ids
                ids.add(b['id'])
                tools[b['name']]+=1
                if j.get('parent_tool_use_id'):continue
                for f in printed(b):
                    tot+=1
                    if f in here:again_in+=1
                    elif f in seen:again_ac+=1
                    here.add(f);seen[f]=x['n']
    r['prints']=(tot,again_in,again_ac);r['tools']=dict(tools);r['seconds']=sum(x['seconds'] for x in st['done']);r['pause']=sum(c['pause'] or 0 for c in cuts);r['late']=[x['n'] for x in st['done'] if x['late']];r['denied']=sum(len(x['denied']) for x in st['done']);r['per']=[(x['n'],round(x['cost'],2),round(x['seconds']),sum(e.get('issue_no')==x['n'] for e in R)) for x in st['done']]
    return r
if __name__=='__main__':
    RS=[arm(n) for n in C['arms'] if (O/n/'state.json').exists()]
    for r in RS:
        print(f"\n## {r['arm']}: solved {len(r['solved'])} of {r['issues']} {r['solved']}  ungraded {r['ungraded']}  late {r['late']}\n   cost ${r['cost']:.3f}  own sum ${r['own']:.3f}  total_cost ${r['total_cost']:.3f} against ${r['compare']:.3f} up to the last issue with a final result ({(r['total_cost']/r['compare']-1)*100 if r['compare'] else 0:+.2f}%), no final result {r['no_result']}  requests {r['requests']}  lost attempts ${sum(c for _,c in r['lost']):.3f} in {len(r['lost'])} requests of issues {sorted({n for n,_ in r['lost'] if n is not None})}  tokens {dict(r['tok'])}\n   by source { {k:round(v,3) for k,v in r['src'].items()} }  models {dict(r['models'])}\n   wall {r['seconds']/60:.1f} min  pauses {r['pause']} s  permission denials {r['denied']}  errors {r['errors'][:5]}  refusals {len(r['refusals'])}\n   files printed {r['prints'][0]}, again within an issue {r['prints'][1]}, again from an earlier issue {r['prints'][2]}  tools {r['tools']}\n   own compactions of Claude Code: {r['native']}\n   first cut in issue {r['first_cut']}: solved before {r['before']}, in it {r['during']}, after {r['after']}")
        for c in r['cuts']:print('   cut',{k:v for k,v in c.items() if v is not None and k!='time'})
        if any((r.get('edits') or {}).get(k) for k in('reminded','calls')):print('   edits',json.dumps(r['edits']))
        for m in[m for m in r.get('missed') or [] if m['what']!='reminded']:print('   log',json.dumps(m)[:300])
        ctx={}
        for n,x in r['main']:ctx.setdefault(n,[]).append(x)
        print('   context k tokens per issue (first, max, last):',' '.join(f'{n}:{v[0]//1000}/{max(v)//1000}/{v[-1]//1000}' for n,v in ctx.items() if n is not None))
        print('   per issue (n, $, s, requests):',r['per']);print('   tests passed/required:',r['grades'])
    (O/'score.json').write_text(json.dumps(RS,default=list,indent=1))
