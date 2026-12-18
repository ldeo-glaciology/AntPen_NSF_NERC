import re,json,time,html,difflib,urllib.parse,requests
refs=open('ms_refs.txt').read()
flat=re.sub(r'\s*\n\s*',' ',refs)
flat=flat[flat.index('Alley, Karen'):]
# every entry ends in a URL
ents=[e.strip() for e in re.findall(r'.+?https?://\S+(?:\s(?=https?://))?(?:https?://\S+)?',flat)]
ents=[e for e in ents]
print(len(ents))
s=requests.Session(); s.headers['User-Agent']='reference-check/1.0'
norm=lambda t: re.sub(r'[^a-z0-9 ]','',html.unescape(re.sub(r'<[^>]+>','',t or '')).lower())
out=[]
for e in ents:
    m=re.search(r'\b((?:19|20)\d\d)([a-z]?)\.',e)
    author=e[:m.start()].strip(' ,.') if m else e[:40]; year=m.group(1) if m else ''; suf=m.group(2) if m else ''
    mt=re.search(r'[‘](.+?)[’](?=[\.\s])',e); title=mt.group(1) if mt else None
    if not title:
        mt=re.search(r'\b(?:19|20)\d\d[a-z]?\.\s*(.+?)\.\s',e); title=mt.group(1) if mt else None
    d=re.search(r'doi\.org/(?:https://doi\.org/)?(10\.\S+?)\.?(?=\s|$)',e,flags=re.I)
    u=re.search(r'https://catalogue\.ceda\.ac\.uk/uuid/\w+',e)
    r=dict(cite=f'{author.split(",")[0].split(";")[0]} {year}{suf}',author=author,year=year,suffix=suf,title=title,doi=d.group(1) if d else None,url=u.group(0) if u else None,raw=e)
    try:
        if r['doi']:
            g=s.get('https://api.crossref.org/works/'+urllib.parse.quote(r['doi']),timeout=30)
            if g.ok:
                w=g.json()['message']; r['reg']='crossref'
                r['r_title']=(w.get('title') or [''])[0]; r['r_year']=(w.get('issued',{}).get('date-parts') or [[None]])[0][0]
                r['r_authors']=[a.get('family') or a.get('name') for a in w.get('author',[])]
                r['r_journal']=(w.get('container-title') or [''])[0]; r['r_vol']=w.get('volume'); r['r_issue']=w.get('issue'); r['r_page']=w.get('page') or w.get('article-number')
            else:
                g2=s.get('https://api.datacite.org/dois/'+urllib.parse.quote(r['doi']),timeout=30)
                if g2.ok:
                    a=g2.json()['data']['attributes']; r['reg']='datacite'
                    r['r_title']=a['titles'][0]['title']; r['r_year']=a.get('publicationYear')
                    r['r_authors']=[c.get('familyName') or c.get('name') for c in a.get('creators',[])]
                    p=a.get('publisher'); r['r_journal']=p.get('name') if isinstance(p,dict) else p; r['r_version']=a.get('version')
                else:
                    h=s.get('https://doi.org/'+r['doi'],timeout=30,allow_redirects=False)
                    r['reg']=f'UNRESOLVED crossref {g.status_code} datacite {g2.status_code} doi.org {h.status_code} -> {h.headers.get("location","")[:90]}'
        elif r['url']:
            g=s.get(r['url'],timeout=30); r['reg']=f'ceda {g.status_code}'
            mm=re.search(r'<title>(.*?)</title>',g.text,re.S); t=html.unescape(mm.group(1)).strip() if mm else ''
            r['r_title']=re.sub(r'\s+',' ',t)
        else:
            mm=re.search(r'https?://\S+',e); g=s.get(mm.group(0),timeout=30); r['reg']=f'url {g.status_code}'
    except Exception as ex: r['reg']='ERROR '+repr(ex)[:100]
    if title and r.get('r_title'): r['sim']=round(difflib.SequenceMatcher(None,norm(title),norm(r['r_title'])).ratio(),3)
    out.append(r); time.sleep(0.1)
json.dump(out,open('ref_audit.json','w'),indent=1,ensure_ascii=False)
for r in out:
    f=[]
    if r.get('sim') is not None and r['sim']<0.93: f.append(f"TITLE~{r['sim']}: {r.get('r_title','')[:90]}")
    if r.get('r_year') and str(r['r_year'])!=r['year']: f.append(f"YEAR ms {r['year']} reg {r['r_year']}")
    au=r.get('r_authors') or []
    if au and au[0] and au[0].split()[0].lower()[:4] not in r['author'].lower()[:40]: f.append(f"1stAUTH reg {au[0]}")
    v=r.get('r_vol')
    if v and not re.search(r'\b'+re.escape(str(v))+r'\b',r['raw']): f.append(f"VOL reg {v}")
    pg=r.get('r_page')
    if pg and not re.search(re.escape(str(pg).split('-')[0]),r['raw']): f.append(f"PAGE reg {pg}")
    if not r.get('reg'): f.append('NOTCHECKED')
    elif r['reg'].startswith(('UNRES','ERROR')) or (r['reg'][:4] in('ceda','url ') and ' 200' not in r['reg']): f.append(r['reg'])
    print(f"{r['cite'][:34]:34s} {str(r.get('doi') or (r.get('url') or '')[-32:])[:44]:44s} {r.get('reg','-')[:8]:8s} {' | '.join(f)}")
