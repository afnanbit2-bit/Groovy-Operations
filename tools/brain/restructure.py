"""GRVY's Operating Brain, step 1. Cleans and regroups the graphify graph of THIS repository.
   python tools/brain/restructure.py --repo <checkout> --graph <graphify-out/graph.json> --out <dir>
1 drops third-party library internals  2 drops guessed calls that cross programs or hit 1-2 letter names
3 adds the Firestore collections, linked to the functions that read/write them  4 groups by department
Reads ONLY files that git tracks in --repo (a node or a source file that git does not list is left out), never anything
under the home folder, and writes only into --out. See tools/brain/README.md."""
import json,re,glob,os,sys,argparse,subprocess
from pathlib import Path
from collections import Counter,defaultdict
from graphify.build import build_from_json
from graphify.export import to_json
ap=argparse.ArgumentParser();ap.add_argument('--repo',required=True);ap.add_argument('--graph',required=True);ap.add_argument('--out',required=True);A=ap.parse_args()
R=Path(A.repo).resolve();O=Path(A.out).resolve();O.mkdir(parents=True,exist_ok=True)
TRACKED=set(subprocess.run(['git','-C',str(R),'ls-files','-z'],capture_output=True,check=True).stdout.decode().split('\0'))-{''}
def rd(p):  # the one way this script reads a repo file: it must be tracked
  rel=os.path.relpath(p,R).replace(os.sep,'/')
  if rel not in TRACKED:raise SystemExit('brain: refusing to read an untracked file: '+rel)
  return open(p,errors='replace').read()
g=json.loads(Path(A.graph).read_text());links=g.get('links') or g['edges'];before=(len(g['nodes']),len(links))
N={n['id']:n for n in g['nodes'] if n.get('_origin')!='grvy-db' and ((n.get('source_file') or '').replace(os.sep,'/') in TRACKED or not n.get('source_file'))}
sf=lambda i:(N[i].get('source_file') or '') if i in N else ''
LIB=re.compile(r'(^|/)vendor/.*\.(js|svg)$')
lib={i for i in N if LIB.search(sf(i))}
for i in lib:N.pop(i)
def prog(f):
  if re.search(r'(^|/)tests?/',f):return 'test'
  return 'portal' if f.startswith('hrm-portal/') else 'server' if f.startswith('netlify/') else 'app' if f.startswith('js/') else 'other'
E_=[];why=Counter()
for e in links:
  if e.get('_origin')=='grvy-db':continue
  s,t=e['source'],e['target']
  if s in lib or t in lib:why['touches a library: '+e['relation']+'/'+str(e.get('confidence'))]+=1;continue
  if s not in N or t not in N:why['dangling']+=1;continue
  if e['relation'] in('indirect_call','calls') and e.get('confidence')=='INFERRED':
    lab=str(N[t].get('label','')).strip('()');a,b=prog(sf(s)),prog(sf(t))
    if len(lab)<3 or (a!=b and a!='test'):why['guessed call, wrong program or 1-2 letter name']+=1;continue
  E_.append(e)
# ---- collections
rules=''.join(rd(R/f) for f in('firestore.rules','firestore.hrm.rules'))
known={m for m in re.findall(r'match /([a-z][A-Za-z0-9_]*)/\{',rules)}-{'databases'}
fn=defaultdict(list);fileid={}
for i,n in N.items():
  f=n.get('source_file') or ''
  if prog(f) in('app','portal','server') and not f.endswith('.md'):
    m=re.match(r'L(\d+)',str(n.get('source_location') or ''))
    if n.get('label')==os.path.basename(f) or n.get('label','').endswith('/'+os.path.basename(f)):fileid.setdefault(f,i)
    elif m and '(' in str(n.get('label')):fn[f].append((int(m[1]),i))
for v in fn.values():v.sort()
def owner(f,line):
  b=None
  for l,i in fn.get(f,[]):
    if l>line:break
    b=i
  return b or fileid.get(f)
srcs=[p for p in glob.glob(str(R/'js/*.js'))]+[p for x in('ts','vue') for p in glob.glob(str(R/f'hrm-portal/src/**/*.{x}'),recursive=True)]+glob.glob(str(R/'netlify/functions/*.js'))+glob.glob(str(R/'netlify/lib/*.js'))
srcs=[p for p in srcs if os.path.relpath(p,R).replace(os.sep,'/') in TRACKED]
W=r'(?:setDoc|updateDoc|addDoc|deleteDoc|\w+\.(?:set|update|delete|create|add|remove|merge)|save\w*|write\w*|create|update|remove|patch|add)'
def bare(t):  # blank out comments, keeping line numbers ("image/*" in a string is not a comment)
  t=re.sub(r'(?:(?<=[\s;{}(,])|^)/\*.*?\*/',lambda z:re.sub(r'[^\n]',' ',z[0]),t,flags=re.S)
  return re.sub(r'(?m)(^|[ \t;{},)])//[^\n]*',lambda z:' '*len(z[0]),t)
hits=set();unmatched=Counter();filecol=defaultdict(lambda:defaultdict(set))
for p in srcs:
  f=os.path.relpath(p,R);t=bare(rd(p));k=prog(f)
  const={m[1]:m[2] for m in re.finditer(r'(?:const|let|var|,)\s*(\w+)\s*(?::[^=,\n]+)?=\s*[\'"]([a-z][a-z0-9_]+)[\'"]',t) if m[2] in known}
  tok=r'(?:[\'"`]([a-z][A-Za-z0-9_]*)[\'"`/]|(\w+))'
  if k=='app':pat=re.compile(r'\b(?:collection|doc|collectionGroup)\s*\(\s*(?:window\.)?\w+\s*,\s*'+tok)
  elif k=='server':pat=re.compile(r'\.(?:collection|doc)\(\s*'+tok)
  else:pat=re.compile(r'\bcollection:\s*'+tok)
  for m in pat.finditer(t):
    c=m[1] or const.get(m[2] or '')
    if not c or c not in known:continue
    line=t.count('\n',0,m.start())+1;pre=t[max(0,m.start()-60):m.start()]
    post=t[m.end():m.end()+90]
    rel='writes' if re.search(W+r'\s*\(\s*$',pre) or (k=='server' and re.match(r'[^;\n]{0,60}\)\.(set|update|create|delete|add)\(',post)) else 'reads' if re.search(r'(getDocs?|onSnapshot|query|\.get)\s*\(\s*$',pre) or re.match(r'[^;\n]{0,60}\)\.(get|where|orderBy)\(',post) else 'uses'
    o=owner(f,line)
    filecol[c][f].add(rel)
    if o:hits.add((o,c,rel,f,line))
  # names with an underscore can only be collections: catch the ones passed as plain values (REST helpers, tables of settings)
  if k!='portal' and not f.endswith(('hrm-db.js','hrm-firestore.js','prod-backup.js','ma-backup.js')):
    code=re.sub(r'/\*.*?\*/',lambda z:re.sub(r'[^\n]',' ',z[0]),t,flags=re.S);code=re.sub(r'(^|\s)//[^\n]*',lambda z:' '*len(z[0]) if '\n' not in z[0] else '\n'+' '*(len(z[0])-1),code)
    for m in re.finditer(r'[\'"`/]([a-z]+(?:_[a-z0-9]+)+)(?=[\'"`/?])',code):
      c=m[1]
      if c in known and f not in filecol[c]:
        line=t.count('\n',0,m.start())+1;filecol[c][f].add('uses');o=owner(f,line)
        if o:hits.add((o,c,'uses',f,line))
# ---- departments
HOME=[(r'^(payslips|payroll_|loan|advance_req|pay_rates|piece_|purchase_prices|employee_purch|increment|hrm_discounts|hrm_polic|policy_change)','Payroll and Loans'),(r'^(employees|leave_|attendance_|overtime|staff_dir|employee_exits|hrm_|shift_|kiosk|announce)','People and Attendance (old screens)'),(r'^(job_|interviews|onboarding)','HR Portal: Hiring'),(r'^(fabric|store_|drawstring)','Fabric and Store'),(r'^(acct_|ma_)','Accounts'),(r'^(pos|bundles|po_edit|po_issue|po_draft|po_short)$','Purchase Orders'),(r'^(user_|signup)','Logins and Access')]
DOC=[('payroll|purchases','Payroll and Loans'),('gate-pass|gatepass','Gate Pass'),('po-flow|PO_PROD','Purchase Orders'),('qc-dep','Quality Control'),('pattern-hub|PATTERN|production-ops','Production and Patterns'),('embell|FOR_AMMAR','Embellishment'),('FABRIC','Fabric and Store'),('mood-b','Mood Boards and Notes'),('BOARD|the-board','The Board'),('marketing','Marketing'),('master-acc|MASTER|store-acc|ACCOUNTS|specimen','Accounts'),('denim','Project Denim'),('inventory|UNITS|shopify|warehouse|RETURNS|support-l','Sales, Stock and Returns'),('rules|PERMISSIONS','Security Rules and Publishing'),('login|signup|auth','Logins and Access')]
JS=[(r'^(payroll|payslip|piece|loans|policy-engine|purchases)','Payroll and Loans'),(r'^(hrm|staff-dir)','People and Attendance (old screens)'),(r'^(gatepass|gp-)','Gate Pass'),(r'^(ph-qc|qc-)','Quality Control'),(r'^(ph-|patterns|production|prod-)','Production and Patterns'),(r'^(pos|po-|por-)','Purchase Orders'),(r'^embell','Embellishment'),(r'^(fabric|store\.)','Fabric and Store'),(r'^(boards|notes)','Mood Boards and Notes'),(r'^theboard','The Board'),(r'^marketing','Marketing'),(r'^(ma-|master|store-acc)','Accounts'),(r'^(project-denim|pdv2)','Project Denim'),(r'^(shopify|si-|order-l|fulfil|warehouse)','Sales, Stock and Returns'),(r'^print','Printing and PDFs'),(r'^(auth|actas|profile)','Logins and Access')]
PT=[(r'(?i)(pay|loan|advance|piece|purchase|ppol|policy|grade)','HR Portal: Payroll and Loans'),(r'(?i)(leave|attend|shift|overtime|ot[A-Z]|OtD|OtR|holiday|corrections|kiosk|checkin|offreason|missedout|requests)','HR Portal: Leave and Attendance'),(r'(?i)(hiring|candidate|interview|onboard|opening|recruit|job)','HR Portal: Hiring'),(r'(?i)(signup|login|password|gate|/auth/|security|username)','Logins and Access'),(r'(?i)(employee|exit|depart|director|profile|orgchart|birthday|announce|staff|person|team|me\.ts|report)','HR Portal: People and Reports')]
SV=[(r'^(ma-)','Accounts'),(r'^(shopify|sx-|postex|image)','Sales, Stock and Returns'),(r'^denim','Project Denim'),(r'^(marketing|instagram)','Marketing'),(r'^(board|link-pre)','The Board'),(r'^pattern','Production and Patterns'),(r'^(iclock|rtdb-att)','Attendance Machine Sync'),(r'','Logins and Access')]
def pick(t,s,d):
  for r,v in t:
    if re.search(r,s):return v
  return d
def dept(f):
  b=os.path.basename(f);k=prog(f)
  if k=='test':return 'Tests: HR Portal' if f.startswith('hrm-portal') else 'Tests: Main App'
  if f.startswith('ui-kit/'):return 'New Screens (UI Kit)'
  if k=='app':return pick(JS,b,'App Shell and Navigation')
  if k=='portal':return pick(PT,f.replace('hrm-portal/',''),'HR Portal: Shell and Data Layer')
  if k=='server':return pick(SV,b,'Logins and Access')
  if f.startswith('attendance-sync'):return 'Attendance Machine Sync'
  if f.startswith(('tools/','.github','scripts/','rules-')) or f.endswith('.rules') or f=='database.rules.json':return 'Security Rules and Publishing' if 'rules' in f else 'Tools and Automation'
  if f.endswith(('.md','.txt','.html')):return pick(DOC,f,'Project Guides and Decisions')
  return 'App Shell and Navigation' if f else None
D={i:dept(sf(i)) for i in N}
DEFAULT_GROUP=sorted({sf(i) for i in N if sf(i) and D[i]=='App Shell and Navigation' and prog(sf(i))!='app'})  # files the rules sent to the catch-all group: the drift list
adj=defaultdict(Counter)
for e in E_:
  a,b=e['source'],e['target']
  if D[b]:adj[a][D[b]]+=1
  if D[a]:adj[b][D[a]]+=1
for i in N:
  if not D[i]:D[i]=adj[i].most_common(1)[0][0] if adj[i] else 'Tools and Automation'
used=Counter()
for o,c,rel,f,l in hits:used[(c,dept(f))]+=3 if rel=='writes' else 1
for c in known:
  if not filecol.get(c):continue
  best=[(v,d) for (x,d),v in used.items() if x==c]
  i='firestore_collection_'+c.lower();N[i]={'id':i,'label':f'{c} (database collection)','file_type':'concept','source_file':'firestore.rules','source_location':None,'_origin':'grvy-db'}
  D[i]=pick(HOME,c,None) or max(best)[1] if best else 'Security Rules and Publishing'
seen={}
for o,c,rel,f,l in sorted(hits,key=lambda h:({'writes':0,'reads':1,'uses':2}[h[2]],h[3],h[4])):
  k=(o,c)
  if k in seen:continue
  seen[k]=1;E_.append({'source':o,'target':'firestore_collection_'+c.lower(),'relation':{'writes':'writes_to','reads':'reads_from','uses':'uses_collection'}[rel],'confidence':'EXTRACTED','confidence_score':1.0,'source_file':f,'source_location':f'L{l}','weight':1.0,'_origin':'grvy-db'})
for n in N.values():
  for k in('community','community_name'):n.pop(k,None)
x={'nodes':list(N.values()),'edges':E_,'hyperedges':[h for h in g.get('hyperedges',[]) if all(m in N for m in h['nodes'])],'input_tokens':0,'output_tokens':0}
G=build_from_json(x,root=str(R),directed=False)
size=Counter(D[i] for i in G);names=[d for d,_ in size.most_common()];C={k:[i for i in G if D[i]==d] for k,d in enumerate(names)};L=dict(enumerate(names))
assert to_json(G,C,str(O/'graph.json'),community_labels=L,force=True)
(O/'drift.json').write_text(json.dumps({'default_group_files':DEFAULT_GROUP,'groups':dict(size)},indent=1))
print(G.number_of_nodes(),G.number_of_edges(),len(names),'groups;',len(DEFAULT_GROUP),'files in the catch-all group')
