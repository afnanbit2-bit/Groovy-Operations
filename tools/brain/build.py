import json,base64,argparse,os
import numpy as np
from pathlib import Path
ap=argparse.ArgumentParser();ap.add_argument('--graph',required=True,help='graph.json written by restructure.py');ap.add_argument('--template',default=str(Path(__file__).parent/'template.html'));ap.add_argument('--out-file',required=True);ap.add_argument('--build',required=True,help='the line shown in the page header');ap.add_argument('--commit',default='');ap.add_argument('--built-at',default='0');ARGS=ap.parse_args()
g=json.loads(Path(ARGS.graph).read_text());ns=g['nodes'];ix={n['id']:i for i,n in enumerate(ns)}
groups=sorted({n['community_name'] for n in ns});G=np.array([groups.index(n['community_name']) for n in ns])
files=sorted({n.get('source_file') or '' for n in ns});fi={f:i for i,f in enumerate(files)}
E=np.array(sorted({tuple(sorted((ix[e['source']],ix[e['target']]))) for e in g['links'] if e['source']!=e['target']}))
N,K=len(ns),len(groups);rng=np.random.default_rng(7);assert N<65536
# departments: connected ones end up side by side
cnt=np.bincount(G,minlength=K);r=3.1*np.cbrt(cnt)+7;W=np.zeros((K,K))
for a,b in G[E]:
  if a!=b:W[a,b]+=1;W[b,a]+=1
W=np.log1p(W);c=rng.normal(size=(K,3))*90
for s in range(1500):
  d=c[:,None]-c[None];L=np.linalg.norm(d,axis=2)+1e-6;need=(r[:,None]+r[None])*1.12
  f=(d/L[...,None]*(np.maximum(need-L,0)*.12-W*np.maximum(L-need,0)*.0012)[...,None]).sum(1);c+=f-c*.004
# points: neighbours attract, random others in the same department repel
p=c[G]+rng.normal(size=(N,3))*r[G][:,None]*.5;deg=np.bincount(E.ravel(),minlength=N);same=G[E[:,0]]==G[E[:,1]];A,B=E[:,0],E[:,1]
mem=[np.flatnonzero(G==k) for k in range(K)];T=420
for s in range(T):
  h=1-s/T;f=np.zeros((N,3));d=p[B]-p[A];w=np.where(same,.22,.004)[:,None]*d
  for x in range(3):f[:,x]+=np.bincount(A,w[:,x],N)-np.bincount(B,w[:,x],N)
  f/=np.maximum(1,deg)[:,None]**.75
  for _ in range(8):
    o=np.empty(N,int)
    for m in mem:o[m]=m[rng.integers(0,len(m),len(m))]
    d=p-p[o];q=(d**2).sum(1)[:,None]+1.5;f+=d/q*(r[G][:,None]*.16)
  f-=(p-c[G])*.03;l=np.linalg.norm(f,axis=1)[:,None]+1e-9;p+=f/l*np.minimum(l,5*h+.1)
p-=p.mean(0);p*=150/np.percentile(np.linalg.norm(p,axis=1),90);l=np.linalg.norm(p,axis=1)[:,None];p*=np.minimum(1,230/np.maximum(l,1e-9))
b=lambda a,t:base64.b64encode(a.astype(t).tobytes()).decode()
D={'groups':groups,'files':files,'names':[str(n.get('label') or n['id']) for n in ns],'p':b((p*100).round(),'<i2'),'e':b(E,'<u2'),'g':b(G,'u1'),'f':b(np.array([fi[n.get('source_file') or ''] for n in ns]),'<u2')}
out=Path(ARGS.out_file);out.parent.mkdir(parents=True,exist_ok=True)
html=Path(ARGS.template).read_text().replace('__BUILD__',__import__('html').escape(ARGS.build)).replace('__COMMIT__',ARGS.commit).replace('__BUILT_AT__',ARGS.built_at).replace('__DATA__',json.dumps(D,ensure_ascii=False).replace('<','\\u003c'))
out.write_text(html);print(N,len(E),K,out.stat().st_size,np.isfinite(p).all())
