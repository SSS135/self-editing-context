import math,random,statistics as st,sys
random.seed(7)
def tcrit(df,p):
    # quantile by numeric integration + bisection
    c=math.gamma((df+1)/2)/(math.sqrt(df*math.pi)*math.gamma(df/2))
    def cdf(x,n=2000):
        h=x/n; s=0
        for i in range(n+1):
            u=i*h; f=c*(1+u*u/df)**(-(df+1)/2); s+=f*(1 if i in(0,n) else 4 if i%2 else 2)
        return .5+s*h/3
    lo,hi=0,60
    for _ in range(40):
        m=(lo+hi)/2
        if cdf(m)<p: lo=m
        else: hi=m
    return lo
print('COST: smallest true change detected with 80% power, paired t on log ratio, two-sided 5%')
def pw(n,sd,d,t,N=4000):
    k=0
    for _ in range(N):
        x=[random.gauss(d,sd) for _ in range(n)]
        s=st.stdev(x)/math.sqrt(n)
        k+=abs(st.mean(x))/s>t
    return k/N
for n in (4,6,8,12,16,24):
    t=tcrit(n-1,.975); o=[]
    for sd in (.05,.10,.15,.25):
        lo,hi=0,3
        for _ in range(11):
            m=(lo+hi)/2
            if pw(n,sd,m,t,1500)<.8: lo=m
            else: hi=m
        o.append('sd %.2f: %+.0f%%/%+.0f%%'%(sd,100*(math.exp(-hi)-1),100*(math.exp(hi)-1)))
    print(n,'t=%.2f'%t,'  '.join(o))
print('CHECKS: base-level sign-flip/paired t on per-base mean difference; items 12 per base, repeats r')
def sim(bases,items,reps,pa,pb,N=1500,sdb=.6,sdi=1.0):
    lg=lambda p:math.log(p/(1-p)); inv=lambda x:1/(1+math.exp(-x))
    # shift intercepts so that the marginal is about right
    def cal(p):
        lo,hi=-8,8
        z=[random.gauss(0,math.hypot(sdb,sdi)) for _ in range(3000)]
        for _ in range(30):
            m=(lo+hi)/2
            if st.mean(inv(m+u) for u in z)<p: lo=m
            else: hi=m
        return lo
    a,b=cal(pa),cal(pb); t=tcrit(bases-1,.975); k=0
    for _ in range(N):
        d=[]
        for _ in range(bases):
            u1=random.gauss(0,sdb);u2=random.gauss(0,sdb)*.5; s=0
            for _ in range(items):
                v=random.gauss(0,sdi)
                for _ in range(reps):
                    s+=(random.random()<inv(b+u1+u2+v))-(random.random()<inv(a+u1+v))
            d.append(s/(items*reps))
        sd=st.stdev(d)
        k+= (abs(st.mean(d))/(sd/math.sqrt(bases))>t) if sd>0 else st.mean(d)!=0
    return k/N
for bases,reps in ((3,2),(4,2),(6,2),(6,3),(8,3),(12,3)):
    print(bases,'bases x',reps,'  '.join('%.2f->%.2f: %.2f'%(a,b,sim(bases,12,reps,a,b)) for a,b in ((.65,.9),(.75,.9),(.8,.9),(.85,.95),(.9,.97))))
print('PASS RATE: paired McNemar, discordant share q, difference d')
for q in (.15,.20,.30):
    for d in (.05,.10,.15):
        if d<q:
            n=((1.96*math.sqrt(q)+.8416*math.sqrt(q-d*d))/d)**2
            print(q,d,round(n))
print('NONINFERIORITY one-sided 5%, 80%: pairs for margin m, q'); 
for q in (.15,.2,.3):
    for m in (.05,.1): print(q,m,round(((1.645+.8416)**2)*q/m**2))
