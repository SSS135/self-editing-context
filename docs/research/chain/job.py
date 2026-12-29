"""One Windows job object per test session. The system keeps the membership: exactly the process put in and everything started below it.
Nothing here looks for processes by name, parent id, start time or folder. Closing the job, also by the death of the runner, ends exactly its members."""
import ctypes as C,ctypes.wintypes as W,json,shutil,subprocess,sys,time
from pathlib import Path
from locks import lock
B=Path(__file__).parent;K=C.WinDLL('kernel32',use_last_error=True);P=C.c_void_p
class Basic(C.Structure):_fields_=[('t1',C.c_int64),('t2',C.c_int64),('LimitFlags',W.DWORD),('w1',C.c_size_t),('w2',C.c_size_t),('n',W.DWORD),('aff',C.c_size_t),('prio',W.DWORD),('sched',W.DWORD)]
class Ext(C.Structure):_fields_=[('Basic',Basic),('io',C.c_uint64*6),('mem',C.c_size_t*4)]
class Pids(C.Structure):_fields_=[('assigned',W.DWORD),('listed',W.DWORD),('ids',C.c_size_t*4096)]
for f,r,a in(('CreateJobObjectW',W.HANDLE,[P,W.LPCWSTR]),('SetInformationJobObject',W.BOOL,[W.HANDLE,C.c_int,P,W.DWORD]),('AssignProcessToJobObject',W.BOOL,[W.HANDLE,W.HANDLE]),('IsProcessInJob',W.BOOL,[W.HANDLE,W.HANDLE,P]),
             ('QueryInformationJobObject',W.BOOL,[W.HANDLE,C.c_int,P,W.DWORD,P]),('TerminateJobObject',W.BOOL,[W.HANDLE,W.UINT]),('CloseHandle',W.BOOL,[W.HANDLE]),('OpenProcess',W.HANDLE,[W.DWORD,W.BOOL,W.DWORD]),('QueryFullProcessImageNameW',W.BOOL,[W.HANDLE,W.DWORD,W.LPWSTR,P])):
    g=getattr(K,f);g.restype=r;g.argtypes=a
class JobError(RuntimeError):pass
def ok(x,what):
    if not x:raise JobError(f'{what}: {C.WinError(C.get_last_error())}')
    return x
# The gate is in the job before it starts anything. It waits for "go <its own pid>"; without that it exits by itself, having started nothing.
GATE='''import os,subprocess,sys
l=b''
while not l.endswith(b'\\n'):
    c=os.read(0,1)
    if not c:sys.exit(97)
    l+=c
if l.split()!=[b'go',str(os.getpid()).encode()]:sys.exit(97)
sys.exit(subprocess.call(sys.argv[1:],stdin=0,stdout=1,stderr=2))'''
class Job:
    def __init__(s,cmd,label='',**kw):
        """Starts cmd inside a new job. kw: cwd, env, stdout, stderr. s.p is the gate; its stdin and exit code are those of cmd."""
        exe=shutil.which(cmd[0])      # full path, so that nothing in the working folder can take its place
        if not exe or not Path(exe).is_absolute():raise JobError(f'not found: {cmd[0]}')
        cmd=[exe,*cmd[1:]];s.label=label;s.h=ok(K.CreateJobObjectW(None,None),'create job');e=Ext();e.Basic.LimitFlags=0x2000      # KILL_ON_JOB_CLOSE; no member may leave the job
        ok(K.SetInformationJobObject(s.h,9,C.byref(e),C.sizeof(e)),'set job limit')
        s.p=subprocess.Popen([sys._base_executable,'-I','-S','-c',GATE,*cmd],stdin=subprocess.PIPE,creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS,**kw)      # the base interpreter: the one of a venv would start a second process
        try:
            s.assign();b=W.BOOL();ok(K.IsProcessInJob(int(s.p._handle),s.h,C.byref(b)),'query job')
            if not b.value or s.pids()!=[s.p.pid]:raise JobError(f'job holds {s.pids()} instead of {[s.p.pid]}')
        except JobError:s.p.stdin.close();s.p.wait(30);raise
        s.p.stdin.write(f'go {s.p.pid}\n'.encode());s.p.stdin.flush()
    def assign(s):ok(K.AssignProcessToJobObject(s.h,int(s.p._handle)),'assign to job')
    def pids(s):
        p=Pids();ok(K.QueryInformationJobObject(s.h,3,C.byref(p),C.sizeof(p),None),'list job');return list(p.ids[:p.listed])
    def members(s):
        r=[]
        for i in s.pids():
            h=K.OpenProcess(0x1000,False,i);path=''
            if h:
                n=W.DWORD(1024);t=C.create_unicode_buffer(1024);inj=W.BOOL()
                if K.IsProcessInJob(h,s.h,C.byref(inj)) and inj.value and K.QueryFullProcessImageNameW(h,0,t,C.byref(n)):path=t.value
                K.CloseHandle(h)
            r.append((i,path))
        return r
    def end(s,why):
        """Logs every member (ended.log: time, why, pid, path), then has the system end the job. -> names"""
        if not s.h:return[]
        m=s.members()
        with lock('ended'),open(B/'ended.log','a',encoding='utf8') as f:
            for i,x in m:f.write(json.dumps(dict(time=time.strftime('%F %T'),session=s.label,why=why,pid=i,path=x))+'\n')
        ok(K.TerminateJobObject(s.h,1),'end job')
        for _ in range(100):
            if not s.pids():break
            time.sleep(.1)
        K.CloseHandle(s.h);s.h=None;return[x.replace('\\','/').rsplit('/',1)[-1] or str(i) for i,x in m]
