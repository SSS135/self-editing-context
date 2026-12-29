"""compare.py <set> ... : the arms over several chains, from out/<set>/score.json (score.py first) and the telemetry. Prints; writes out/compare.json.
Cache rewrite of a cut = tokens the first main request after a completed cut (edit or compaction) writes to the cache, at $8 per million (1 h) or $5 (5 min).
The same rule for every arm; it holds what is new in that request too.
Context-fork in chain1 was version 0.1 (automatic edits): shown as its own arm, never pooled with the version of the later chains. Paired ratio = cost of an issue in the arm / cost of the same issue in default."""
import json,math,statistics as S,sys
import datetime as D
from pathlib import Path
B=Path(__file__).parent;ts=lambda x:D.datetime.fromisoformat(x.replace('Z','+00:00')).timestamp();n=lambda e,k:int(float(e.get(k) or 0));ARMS=('default','context-fork','rule');X=[]
for c in sys.argv[1:]:
    A={r['arm']:r for r in json.load(open(B/'out'/c/'score.json',encoding='utf8'))}
    for a in ARMS:
        r=A[a];d=B/'out'/c/a;done=json.load(open(d/'state.json',encoding='utf8'))['done'];ev=[json.loads(l) for l in open(d/'otel.jsonl',encoding='utf8')]
        ev=[e for e in ev if e.get('event.timestamp') and any(x['started']-2<=ts(e['event.timestamp'])<=x['started']+x['seconds']+5 for x in done)];R=[e for e in ev if e.get('event.name')=='api_request'];M=[e for e in R if e.get('query_source') in('sdk','repl_main_thread')]
        cut=[ts(x['time']) for x in r['cuts'] if x['what'] in('edited','compaction') and x['loop']=='main'] if a!='default' else [ts(e['event.timestamp']) for e in ev if e.get('event.name')=='compaction'];rew=[]
        for t in cut:
            q=next((e for e in sorted(M,key=lambda e:e['event.timestamp']) if ts(e['event.timestamp'])-n(e,'duration_ms')/1000>=t-3),None)
            if q:rew.append((n(q,'cache_creation_tokens'),(8*n(q,'cache_creation_1h_tokens')+5*n(q,'cache_creation_5m_tokens'))/1e6))
        src=r['src'];X.append(dict(chain=c,arm=a,issues=r['issues'],solved=r['solved'],grades=r['grades'],cost=r['cost'],per={x[0]:x[1] for x in r['per']},costs={x['n']:x['cost'] for x in done},wall=r['seconds']/60,pause=r['pause'],requests=len(R),main=len(M),cuts=len(cut),unchanged=sum(x['what'] in('left unchanged','failed') for x in r['cuts']) if a!='default' else 0,before=[x['before'] for x in r['cuts'] if x['what'] in('edited','compaction')],after=[x['after'] for x in r['cuts'] if x['what'] in('edited','compaction')],
            after_first=sum(ts(e['event.timestamp'])>cut[0] for e in M) if cut else 0,fork=sum(v for k,v in src.items() if 'fork' in k and not k.endswith(' n')),compact=src.get('compact',0),other=sum(v for k,v in src.items() if 'fork' not in k and k not in('sdk','repl_main_thread','compact') and not k.endswith(' n')),rewrite=sum(x[1] for x in rew),rewritten=[x[0] for x in rew],written=r['tok'].get('w1h',0)+r['tok'].get('w5m',0),read=r['tok'].get('read',0),out=r['tok'].get('out',0),prints=r['prints'],refusals=len(r['refusals']),lost=sum(x[1] for x in r['lost']),first_cut=r['first_cut'],sbd=(r['before'],r['during'],r['after']),native=r['native'],edits=r.get('edits'),late=r['late'],denied=r['denied']))
g=lambda c,a:next(x for x in X if x['chain']==c and x['arm']==a);chains=sys.argv[1:]
print('| chain | arm | solved | $ | x default | min | pauses s | requests | cuts (+unchanged) | main requests per cut after the first | forks $ | compactions $ | rewrites $ | written k | read M | out k | printed/same issue/earlier | first cut in, solved before/in/after | context at cuts k |\n|'+'---|'*19)
for x in X:
    d=g(x['chain'],'default');print(f"| {x['chain']} | {x['arm']} | {len(x['solved'])}/{x['issues']} | {x['cost']:.2f} | {x['cost']/d['cost']:.2f} | {x['wall']:.0f} | {x['pause']:.0f} | {x['requests']} | {x['cuts']} (+{x['unchanged']}) | {x['after_first']/x['cuts'] if x['cuts'] else 0:.0f} | {x['fork']:.2f} | {x['compact']:.2f} | {x['rewrite']:.2f} | {x['written']/1e3:.0f} | {x['read']/1e6:.1f} | {x['out']/1e3:.0f} | {'/'.join(map(str,x['prints']))} | {x['first_cut']}: {' '.join('%d/%d'%tuple(v) for v in x['sbd'])} | {' '.join(f'{b//1000}>{(a or 0)//1000}' for b,a in zip(x['before'],x['after']))} |")
print()
def spread(v):
    v=sorted(v);q=S.quantiles(v,n=4) if len(v)>2 else (v[0],v[0],v[-1]);return f'n {len(v)}  geometric mean {math.exp(S.mean(map(math.log,v))):.2f}  median {S.median(v):.2f}  quartiles {q[0]:.2f} to {q[2]:.2f}  range {v[0]:.2f} to {v[-1]:.2f}  dearer in {sum(z>1 for z in v)}'
for a in ('context-fork','rule'):
    chains=[c for c in sys.argv[1:] if a!='context-fork' or c!='chain1'];o=[c for c in sys.argv[1:] if c not in chains]
    if o:print('context-fork 0.1 / default, per issue, chain1:',spread([g('chain1',a)['costs'][k]/v for k,v in g('chain1','default')['costs'].items()]),f" sums {g('chain1',a)['cost']/g('chain1','default')['cost']:.3f}")
    if not chains:continue
    P={c:[(k,g(c,a)['costs'][k]/v) for k,v in g(c,'default')['costs'].items() if k in g(c,a)['costs']] for c in chains}
    for c in chains:print(f'{a} / default, per issue, {c}:',spread([z for _,z in P[c]]))
    print(f'{a} / default, per issue, all:',spread([z for c in chains for _,z in P[c]]));print(f'{a} / default, sums over {', '.join(chains)}: {sum(g(c,a)["cost"] for c in chains)/sum(g(c,"default")["cost"] for c in chains):.3f}')
chains=sys.argv[1:]
for a in ARMS:
    chains=[c for c in sys.argv[1:] if a!='context-fork' or c!='chain1']
    if chains:print(a,', '.join(chains),'solved',sum(len(g(c,a)['solved']) for c in chains),'of',sum(g(c,a)['issues'] for c in chains),'cost',round(sum(g(c,a)['cost'] for c in chains),2))
chains=sys.argv[1:]
print('issues where the arms differ:')
for c in chains:
    for k in g(c,'default')['costs']:
        v={a:k in map(int,g(c,a)['solved']) for a in ARMS}
        if len(set(v.values()))>1 or not any(v.values()):print('  ',c,k,v,{a:g(c,a)['grades'].get(str(k)) for a in ARMS})
for c in chains:
    e=g(c,'context-fork').get('edits');x=g(c,'context-fork')
    if e and c!='chain1':print(f"{c} context-fork: {len(e['reminded'])} reminders at {[t//1000 for t,_ in e['reminded']]}k, {e['followed']} followed by an edit before the next; {len(e['calls'])} calls, {e['edited']} edits, {e['unchanged']} left unchanged, {len(e['failed'])} failed {e['failed']}, {e['not_started']} did not start, {e['subagents']} in subagents; places {[(k['issue'],k['where'],k['before'],k['after']) for k in e['calls']]}; native compactions {x['native']}; forks ${x['fork']:.2f}, rewrites ${x['rewrite']:.2f}")
(B/'out/compare.json').write_text(json.dumps(X,indent=1))
