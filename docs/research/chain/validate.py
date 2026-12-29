"""validate.py <ids file> : reference fix must pass, untouched state must fail; three containers at a time."""
import concurrent.futures as F,json,sys
import box
ids=open(sys.argv[1]).read().split();R=box.B/'validate';R.mkdir(exist_ok=True)
def one(a):
    i,k=a;f=R/f'{i[34:50]}-{k}.json'
    if f.exists():return json.load(open(f))
    p=box.task(i)['solution/gold_patch.diff'] if k=='ref' else b''
    try:r=box.grade(i,p,R/f'{i[34:50]}-{k}.log')
    except Exception as e:r=dict(issue=i,error=str(e)[:400])
    r['kind']=k;f.write_text(json.dumps(r)) if 'error' not in r else None;print(i[34:50],k,{x:r.get(x) for x in('solved','required','passed','seconds','complete','apply_error','error') if r.get(x) is not None},flush=True);return r
with F.ThreadPoolExecutor(3) as ex:rs=list(ex.map(one,[(i,k) for i in ids for k in('ref','none')]))
for i in ids:
    d={r['kind']:r for r in rs if r['issue']==i};print('OK ' if d['ref'].get('solved') and d['none'].get('solved') is False and d['none'].get('complete') else 'BAD',i)
