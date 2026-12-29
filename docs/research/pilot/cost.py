"""cost.py <round> : per branch cost by token class from telemetry, against the difference of total_cost_usd"""
import json,sys
from pathlib import Path
B=Path(__file__).parent;R=B/'out'/sys.argv[1];P={'claude-opus-5-6':(4,5,8,.2,20)}
def ev(d):return[json.loads(x) for x in open(d/'otel.jsonl',encoding='utf8')]
def tel(d):
    t=dict(n=0,inp=0,w5=0,w1=0,read=0,out=0,cost=0,own=0);src={};errs=[]
    for e in ev(d):
        if e.get('event.name')=='api_error':errs.append(e.get('error'))
        if e.get('event.name')!='api_request':continue
        g=lambda k:int(float(e.get(k) or 0));v=(g('input_tokens'),g('cache_creation_5m_tokens'),g('cache_creation_1h_tokens'),g('cache_read_tokens'),g('output_tokens'))
        c=float(e['cost_usd']);p=P.get(e['model'].split('[')[0]);t['n']+=1
        for k,x in zip(('inp','w5','w1','read','out'),v):t[k]+=x
        t['cost']+=c;t['own']+=sum(a*b for a,b in zip(v,p))/1e6 if p else c
        s=src.setdefault(e.get('query_source','?')+'/'+e['model'],[0,0]);s[0]+=1;s[1]+=c
    return t,src,errs
bt=json.load(open(R/'base/turns.json',encoding='utf8'));b0=bt[-1]['cost'];tot=0
for d in sorted(R.iterdir()):
    if not (d/'turns.json').exists():continue
    ts=json.load(open(d/'turns.json',encoding='utf8'));t,src,errs=tel(d);first=0 if d.name=='base' or d.name.startswith('cleared') else b0
    diff=(ts[-1]['cost'] or 0)-first;tot+=t['cost']
    print(f"{d.name:15} req {t['n']:3} in {t['inp']:6} w5m {t['w5']:6} w1h {t['w1']:6} read {t['read']:8} out {t['out']:6} | telemetry ${t['cost']:.3f} own ${t['own']:.3f} total_cost diff ${diff:.3f} ({(diff/t['cost']-1)*100 if t['cost'] else 0:+.1f}%) | ctx {[x.get('context') for x in ts]} | {sum(x['seconds'] for x in ts):.0f} s")
    print('                ',{k:(v[0],round(v[1],3)) for k,v in src.items()},errs or '')
    for x in ts:
        for c in x['boundary']:print('                 boundary',json.dumps(c.get('compact_metadata')))
    if (d/'fork-log.jsonl').exists():
        for l in open(d/'fork-log.jsonl',encoding='utf8'):
            j=json.loads(l);j.pop('archive',0);print('                 log',json.dumps(j,ensure_ascii=False)[:600])
print('sum telemetry',round(tot,3))
