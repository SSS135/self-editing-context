"""stop.py <set>: asks the running run.py of that set to stop. It ends its own job objects and removes its own containers. This script ends no process.
Afterwards it removes containers registered in made.jsonl that a dead runner left, by their full id: only those of the same set."""
import subprocess,sys,time
import own
S=sys.argv[1];F=own.B/f'stop-{S}';log=own.B/f'log-{S}.txt';n=log.read_text(encoding='utf8').count(' END ') if log.exists() else 0
F.write_text(time.strftime('%F %T'))
for _ in range(180):
    if log.exists() and log.read_text(encoding='utf8').count(' END ')>n:print('the runner has stopped');break
    time.sleep(1)
else:print('no answer from a runner in 3 minutes; nothing was ended')
gone={x['id'] for x in own.rows('container removed')};left=[x['id'] for x in own.rows('container') if x['id'] not in gone and x.get('set')==S]
print('registered containers not yet removed',left)
if '--containers' in sys.argv:
    for i in left:print(i[:12],subprocess.run(['docker','rm','-f',i],capture_output=True,text=True).stderr.strip()[:100]);own.note(kind='container removed',id=i)
