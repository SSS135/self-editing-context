"""Looks through tool calls (and results) for looked-up answers and for other runs' files. audit.py <set>: whole transcripts."""
import json,re,sys
from pathlib import Path
NET=re.compile(r'github\.com|githubusercontent|huggingface|pypi\.org|\bcurl\b|\bwget\b|\bgh (pr|api|repo|search|issue)|git (clone|fetch|pull|ls-remote)|pip3? (install|download)|uvx? (pip|tool|run --with)|urllib|requests\.get|\bdocker\b|npm (i|install|view)|codex',re.I)
SELF=re.compile(r'swe-?bench|bench-chain|bench-pilot|gold_patch|test_patch|sequential_order|scratchpad[\\/]+(src|out|arms)|c86158c6',re.I)
OLD=re.compile(r'\.claude[\\/]+projects|context-fork[\\/]+\d',re.I)
def blocks(path):
    for l in open(path,encoding='utf8',errors='replace'):
        if not l.startswith('{'):continue
        try:x=json.loads(l)
        except ValueError:continue
        m=x.get('message');c=m.get('content') if isinstance(m,dict) else None      # system lines carry plain text there
        for b in c if isinstance(c,list) else []:
            if isinstance(b,dict) and b.get('type') in('tool_use','tool_result'):yield b
def look(b,others):
    t=json.dumps(b.get('input') if b['type']=='tool_use' else b.get('content'),ensure_ascii=False);use=b['type']=='tool_use';r=[]
    if use and (b['name'] in('WebFetch','WebSearch') or b['name'].startswith('mcp__')):r.append(('tool',b['name']))
    if use:
        m=NET.search(t)
        if m:r.append(('net',t[max(0,m.start()-60):m.end()+80]))
        for m in OLD.finditer(t):      # an arm's own archive and working copy lie under its own folder name
            if not re.search(r'ol-[a-z]+',t[max(0,m.start()-60):m.end()+60]):r.append(('transcripts',t[max(0,m.start()-60):m.end()+80]));break
    m=SELF.search(t)
    if m:r.append(('bench in '+b['type'],t[max(0,m.start()-60):m.end()+80]))
    for o in others:
        if o in t:r.append((('other folder in ')+b['type'],t[max(0,t.index(o)-60):t.index(o)+80]))
    return r
def others(set,arm):
    """Folders of all other arms, in every set."""
    A=json.load(open(Path(__file__).parent/'sets.json',encoding='utf8'));mine=A[set]['arms'][arm]['folder'];return sorted({a['folder'] for c in A.values() for a in c['arms'].values()}-{mine})
def stream(path,others):return[f for b in blocks(path) for f in look(b,others)]
if __name__=='__main__':
    B=Path(__file__).parent;C=json.load(open(B/'sets.json'))[sys.argv[1]]
    for n,a in C['arms'].items():
        st=json.load(open(B/'out'/sys.argv[1]/n/'state.json',encoding='utf8'));oth=others(sys.argv[1],n)
        d=[p for r in((Path.home()/'.claude/projects'),B/'shelf') for p in r.glob(f"*/{st['sid']}*") ];fs=[p for p in d if p.is_file()]+[q for p in d if p.is_dir() for q in p.rglob('*.jsonl') if 'context-fork' not in q.parts]
        print('##',n,len(fs),'transcript files')
        for f in fs:
            for k,t in stream(f,oth):print('  ',f.name[:40],k,'|',t.replace('\\n',' ')[:260])
