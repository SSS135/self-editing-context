"""Locks that hold across all runners on this machine: byte locks on files in locks/. The system frees them when their process ends, so a dead runner leaves nothing locked."""
import contextlib,ctypes as C,ctypes.wintypes as W,json,msvcrt,os,threading,time
from pathlib import Path
B=Path(__file__).parent;D=B/'locks';D.mkdir(exist_ok=True)
def take(name):
    """-> open file that holds the lock, or None if someone else has it"""
    f=open(D/name,'a+b');f.seek(0)
    try:msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1);return f
    except OSError:f.close();return None
def free(f):
    f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1);f.close()
@contextlib.contextmanager
def lock(name,pause=.02):
    while not (f:=take(name)):time.sleep(pause)
    try:yield
    finally:free(f)
class Slots:
    """At most n holders over all runners."""
    def __init__(s,name,n):s.name,s.n=name,n
    def get(s,pause=1):
        while True:
            for k in range(s.n):
                if f:=take(f'{s.name}{k}'):return f
            time.sleep(pause)
    def used(s):
        u=0
        for k in range(s.n):
            f=take(f'{s.name}{k}');u+=f is None
            if f:free(f)
        return u
class Mem(C.Structure):_fields_=[('len',W.DWORD),('load',W.DWORD)]+[(x,C.c_uint64) for x in('total','free','c','d','e','f','g')]
def free_gb():m=Mem();m.len=C.sizeof(m);C.windll.kernel32.GlobalMemoryStatusEx(C.byref(m));return m.free/2**30
def times():
    a=[C.c_uint64() for _ in range(3)];C.windll.kernel32.GetSystemTimes(*map(C.byref,a));return a[0].value,a[1].value+a[2].value      # idle; kernel (holds idle) + user
class Load:
    """Free memory and CPU of the whole machine every 10 s, over the last 3 minutes."""
    def __init__(s,log=None):s.h=[];s.log=log;threading.Thread(target=s.run,daemon=True).start()
    def run(s):
        a=times()
        while True:
            time.sleep(10);b=times();cpu=100*(1-(b[0]-a[0])/max(1,b[1]-a[1]));a=b;s.h=(s.h+[(time.time(),cpu,free_gb())])[-18:]
            if s.log and int(time.time())//60%2==0 and int(time.time())%60<10:
                with open(s.log,'a') as f:f.write(json.dumps([time.strftime('%F %T'),round(cpu),round(s.h[-1][2],1)])+'\n')
    def strained(s):
        """-> text if memory is short now or the CPU has been above 80% for 3 minutes"""
        if s.h and s.h[-1][2]<10:return f'only {s.h[-1][2]:.1f} GB of memory free'
        if len(s.h)==18 and (c:=sum(x[1] for x in s.h)/18)>80:return f'CPU at {c:.0f}% over 3 minutes'
