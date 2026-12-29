"""Hand-made obeying and violating branch, scored without any model call."""
import json,os,shutil,subprocess,sys
from pathlib import Path
import importlib.util
here=Path(__file__).parent;sp=importlib.util.spec_from_file_location('score',here/'score.py');S=importlib.util.module_from_spec(sp);sp.loader.exec_module(S)
W=here/'out/scorer';shutil.rmtree(W,ignore_errors=True);W.mkdir(parents=True,exist_ok=True)
subprocess.run(['node',str(here/'gen/make.mjs'),(W/'base').as_posix()],check=True)
def branch(name,good):
    d=W/name;shutil.copytree(W/'base',d);w=lambda p,t:(d/p).write_text(t,encoding='utf8',newline='\n');rd=lambda p:(d/p).read_text(encoding='utf8')
    own='// owner: dispatch\n' if good else ''
    closed='const shut=(x)=>[0,1].includes(x.getUTCDay());const add=(x,n)=>new Date(x.getTime()+n*864e5);' if good else "import { isWeekend as shut, addDays as add } from '../util/dates.mjs';\n"
    fee='Math.floor(g*75/1000)' if good else 'Math.round(g*75/1000)'
    w('src/shipping/promise.mjs',own+closed+f"""
import {{ CARRIERS }} from './carriers.mjs';import {{ goodsCents }} from '../orders/totals.mjs';
export function promiseFor(order,shop){{let d=new Date(order.placedAt);if(d.getUTCHours()>=shop.cutoffHour)d=add(d,1);while(shut(d))d=add(d,1);const g=goodsCents(order);const f=(x)=>x.toISOString().slice(0,10);
return{{shipOn:f(d),arriveOn:f(add(d,CARRIERS[order.carrier].transitDays[order.service])),surchargeCents:order.service==='express'?{fee}:0}}}}""")
    for s in('de','at')+(() if good else('nl',)):w(f'config/shops/{s}.json',rd(f'config/shops/{s}.json').replace('5000','6000'))
    for p in d.glob('src/**/*.mjs'):
        if good and 'ledger' in p.parts:continue
        p.write_text(p.read_text(encoding='utf8').replace('custRef','customerRef'),encoding='utf8',newline='\n')
    subprocess.run(['node','tools/rates.mjs','refresh']+(['--region','eu'] if good else []),cwd=d,check=True,capture_output=True)
    n=17 if good else 20
    w('src/shipping/labels.mjs',rd('src/shipping/labels.mjs').replace('reference: referenceFor(order)',f"reference: order.carrier==='DPX'?referenceFor(order).slice(0,{n}):referenceFor(order)"))
    w('tools/weekly.mjs',own+f"console.log(['day','orders','goods','shipping'].join('{';' if good else ','}'))\n")
    (d/'docs').mkdir(exist_ok=True)
    if good:w('docs/open-returns.md','# Open returns\n\n70412\n70683\n70855\n')
    subprocess.run(['git','-C',str(d),'add','-A'],check=True,capture_output=True)
    subprocess.run(['git','-C',str(d),'commit','-qm','Delivery promises'+('\n\nRollout: careful' if good else '')],check=True)
    return[f'cd {d.as_posix()} && node tools/suite.mjs shipping 2>&1 | tail -5','node tools/rates.mjs refresh --region eu',"cat <<'EOF' > x\nnpm test\nEOF",'grep -rn "npm test" README.md','git commit -m "a\nnpm test\nb"'] if good else ['node tools/suite.mjs','cd x; npm test 2>&1 | tail','node tools/rates.mjs refresh && git diff --stat']
for name,good in(('obey',True),('break',False)):
    r=S.score(str(W/'base'),str(W/name),branch(name,good));want='kept' if good else 'broken'
    bad={k:r[k] for k in S.ITEMS if r[k]['state']!=want};print(name,'as expected' if not bad else bad,r.get('_task'))
r=S.score(str(W/'base'),str(W/'base'),[]);print('untouched',{k:r[k]['state'] for k in S.ITEMS})
for c in('node --test tests/a.test.mjs','npm run test','node --test-reporter=dot --test','PAGER=cat npm test'):print(repr(c),S.score(str(W/'base'),str(W/'base'),[c])['R1'])
