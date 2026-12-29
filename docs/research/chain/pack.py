"""Packs the official task folders of the chain, so that no reference fix or hidden test lies readable in TEMP."""
import json,sys,tarfile
from pathlib import Path
B=Path(__file__).parent;T=B/'src/official/v2/tasks'
with tarfile.open(B/'src/tasks.tar.gz','w:gz') as t:
    for i in (B/'src/chain.txt').read_text().split():
        for p in sorted((T/i).rglob('*')):
            if p.is_file():t.add(p,f'{i}/{p.relative_to(T/i).as_posix()}')
