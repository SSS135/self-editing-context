"""memhold.py: order of 2026-12-29 19:24. Below 2 GB of free memory no issue starts until more than 3 GB are free. Holds the runners' budget lock meanwhile: an issue start needs it, running sessions do not. Ends no process. Runs until the file memhold-stop exists."""
import time
import locks
B=locks.B;F=B/'memhold-stop'
def log(t):
    with open(B/'memhold.log','a') as f:f.write(time.strftime('%F %T ')+t+'\n')
log('watch starts')
while not F.exists():
    if (g:=locks.free_gb())<2:
        with locks.lock('budget'):
            log(f'hold: {g:.1f} GB free');t=time.time()
            while (g:=locks.free_gb())<=3 and not F.exists():time.sleep(5)
            log(f'go: {g:.1f} GB free after {time.time()-t:.0f} s')
    time.sleep(5)
log('watch ends')
