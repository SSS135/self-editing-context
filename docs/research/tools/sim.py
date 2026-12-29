import json,sys
R=sys.argv[1]+'/CTXAgent/bench/results/'
def load(f,h,task=None,win=None):
    rows={}
    for l in open(R+f,encoding='utf-8'):
        r=json.loads(l); rows[r['tag']]=r
    return [r for r in rows.values() if r['harness']==h and 'opus-5.5' in r['model'] and (win is None or r['window']==win) and (task is None or r['task'].startswith(task))]
IN,W5,W1,RD,OUT=4,5,8,.20,20
def trace(r):
    w=[x for x in r['wire'] if 'opus' in x['model']]
    p=[x['uncached']+x['cache_write']+x['cache_read'] for x in w]
    g=[]
    for a,b in zip(p,p[1:]):
        d=b-a; g.append(d if 0<=d<60000 else 0)
    return p[0],g,[x['output'] for x in w]
def bill(tr,policy,W,fork=None,keep=.5,H=38000,after=None,lists=20000):
    """policy: none | default | fork | rule ; returns $, n cuts, peak, $cuts"""
    p0,g,out=tr; c=max(p0,H); cost=c*W/1e6; n=0; peak=c; cc=0
    line={'none':1e18,'default':367000,'fork':100000,'rule':100000,'fork200':200000}[policy]
    for i,o in enumerate(out):
        d=g[i] if i<len(g) else 0
        cost+=c*RD/1e6+o*OUT/1e6+d*W/1e6
        c+=d; peak=max(peak,c)
        if c>=line:
            n+=1
            if policy=='default':
                x=c*RD/1e6+6000*OUT/1e6; new=H+15000; x+=(new-H*0.7)*W/1e6
            else:
                new=max(H+5000,c*(1-(1-keep))) if keep else c
                f=0 if policy=='rule' else (fork if fork is not None else 0.30+c*2.0e-6*.5)
                x=f+(new-H*0.7)*W/1e6
                line=new+(200000 if policy=='fork200' else 100000)+lists
            cost+=x; cc+=x; c=new
    return cost,n,peak,cc
S=[('mixdep '+r['task'][-1]+' CC 1M',r) for r in load('p2_mixdep.jsonl','claude_code',win=1000000)]
S+=[('marathon CC200k',r) for r in load('p4_marathon.jsonl','claude_code')]
S+=[('heavy '+r['task'][-1]+' noctx',r) for r in load('p8_heavy.jsonl','ctxagent_live_noctx')]
S+=[('heavy '+r['task'][-1]+' CC200k',r) for r in load('p8_harness.jsonl','claude_code')]
for name,r in S:
    t=trace(r); print('\n%s: requests %d, raw end %dk, growth/request %.0f, billed %.2f'%(name,len(t[2]),(t[0]+sum(t[1]))/1000,sum(t[1])/len(t[2]),r['billed_cost']))
    for ttl,W in(('5m',W5),('1h',W1)):
        base=bill(t,'default',W)[0]
        print(' ',ttl,'  '.join('%s $%.2f (%+.0f%%, %d cuts)'%(n,b[0],100*(b[0]/base-1),b[1]) for n,b in [('default',bill(t,'default',W)),('none',bill(t,'none',W)),('fork .59',bill(t,'fork',W,.59)),('fork .31 keep .35',bill(t,'fork',W,.31,.35)),('rule keep .65',bill(t,'rule',W,0,.65)),('rule keep .5',bill(t,'rule',W,0,.5))]))
# double marathon
for name,r in S:
    if 'heavy' in name:
        for x in r['turns']:
            if x['kind'] not in('rule','fact','probe') and (x.get('billed') or 0)>.15:
                print(name,x['turn'],x['kind'],'$%.2f'%x['billed'],'req',x['requests'],'end',x['end_context'],'score',x['score'],'wall',x.get('wall_s') or x.get('seconds'))
print('\n12-task SWE session = two heavy traces joined')
a=trace(S[4][1]); 
hv=[trace(r) for n,r in S if 'noctx' in n]
for i,j in ((0,1),(0,2),(1,2)):
    x,y=hv[i],hv[j]; t=(x[0],x[1]+[0]+y[1],x[2]+y[2])
    print('raw end',(t[0]+sum(t[1]))//1000,{n:tuple(round(v,2) for v in b) for n,b in dict(default=bill(t,'default',W1),none=bill(t,'none',W1),fork=bill(t,'fork',W1,.59),fork200=bill(t,'fork200',W1,.59),rule=bill(t,'rule',W1,0,.5)).items()})
import math,statistics as st
def by(f,h,w=None): return {r['task']:r['billed_cost'] for r in load(f,h,win=w)}
A=by('p3a_baselines200k.jsonl','claude_code');N=by('p2_mixdep.jsonl','claude_code');C=by('p2_mixdep_ctx_v2.jsonl','ctxagent_live')
print(A,C)
l=[math.log(C[k]/A[k]) for k in A if k in C]; print('log ratio ctxagent/CC200k',l,st.stdev(l))
