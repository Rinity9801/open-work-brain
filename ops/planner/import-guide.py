#!/usr/bin/env python3
"""Build a local-only D1 import. Reads a PDF or the cleared sample; never connects to a service."""
import argparse, hashlib, json, os, re, subprocess, sys
from pathlib import Path

PIN = "c35d3faca0a7265f36fbb5c21b17c91a04dcb2968ecfb4c99ceb07ab31f2cfda"
REPO=Path(__file__).resolve().parents[2]
WLC="wlc-2023-es"
SAMPLE="community-2026-en"
def run(*args):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=90).stdout
def sql(s):
    return "'" + str(s).replace("'","''") + "'"
def raster_kind(pdf, page):
    # Render even text-bearing pages. Keep no raster files and classify empty text separately.
    pgm=run("pdftoppm","-f",str(page),"-l",str(page),"-scale-to","320","-gray","-singlefile",str(pdf))
    head=re.match(rb"P5\s+(\d+)\s+(\d+)\s+255\s",pgm)
    if not head: raise ValueError("Cannot inspect page render")
    pixels=pgm[head.end():]
    return "blank" if sum(x<225 for x in pixels)<4 else "image-only"
def sample_data():
    sample=json.loads(run("node","--input-type=module","-e","import {listGuides} from './src/planner-guides.js'; console.log(JSON.stringify((await listGuides({},'operator'))[0]))").decode())
    bodies=[r["en"] for r in sample["sources"]]
    m=dict(id=SAMPLE,title=sample["title"],language="en",version=sample["version"],rights=sample["rights"],owner=None,pageCount=len(bodies),sources=sample["sources"],inventory=["text"]*len(bodies))
    m["sha256"]=hashlib.sha256("\f".join(bodies).encode()).hexdigest()
    return m,[(i+1,str(i+1),b) for i,b in enumerate(bodies)]
def pdf_data(args):
    path=Path(args.pdf).resolve(strict=True)
    if path.stat().st_size>100*1024*1024: raise ValueError("Pilot limit is 100 MiB")
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    builtin=args.id==WLC
    if builtin and digest!=PIN: raise ValueError("Wrong file for this pinned edition")
    if not builtin and not (args.owner and args.title and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,45}",args.id)):
        raise ValueError("Custom imports require a short lowercase id, owner and title")
    page_count=int(re.search(rb"^Pages:\s*(\d+)",run("pdfinfo",str(path)),re.M)[1])
    if not 1<=page_count<=1000: raise ValueError("Pilot limit is 1000 pages")
    pages=run("pdftotext","-enc","UTF-8","-layout",str(path),"-").decode().split("\f")
    if len(pages)==page_count+1 and not pages[-1].strip(): pages.pop()
    if len(pages)!=page_count: raise ValueError("Text layer and page inventory disagree")
    sources=[]
    if args.annotations:
        sources=json.loads(Path(args.annotations).read_text())
        if not isinstance(sources,list) or len(sources)>100 or any(
            not isinstance(r,dict) or not isinstance(r.get('page'),int) or not 1<=r['page']<=page_count or
            any(not isinstance(r.get(k),str) or not 1<=len(r[k])<=400 for k in ['en','es','printed'])
            for r in sources): raise ValueError("Invalid reviewed page annotations")
        if len({r['page'] for r in sources})!=len(sources): raise ValueError("Duplicate annotation")
        sources=[{k:r[k] for k in ('page','printed','en','es')} for r in sources]
    identifier=WLC if builtin else "custom-"+args.id+"-"+hashlib.sha256(args.owner.encode()).hexdigest()[:10]+"-"+digest[:12]
    m=dict(id=identifier,title="Camino hacia la libertad" if builtin else args.title[:140],sha256=digest,
       version="2023-es-c35d3fac" if builtin else digest[:12],pageCount=page_count,language="es" if builtin else args.language,
       author="World Liberty Congress" if builtin else (args.author or "")[:120],owner=None if builtin else args.owner,
       rights="Private local pilot import; no redistribution.",inventory=[],sources=sources)
    rows=[]
    for i,b in enumerate(pages,1):
        b=re.sub(r"[\x00-\x08\x0b-\x1f\x7f]","",b).strip()
        if len(b.encode())>70000: raise ValueError("Page exceeds import statement size")
        visual=raster_kind(path,i)
        kind="text" if b else visual
        # The visually reviewed title/edition plate is present on this exact PDF page.
        if builtin and i==3 and kind=="image-only": kind="image-only (title and edition reviewed)"
        m["inventory"].append(kind)
        printed=next((r['printed'] for r in sources if r['page']==i),None)
        if printed is None:
            if builtin: printed=str(i-2) if 8<=i<=113 else ""
            elif args.printed_offset is not None: printed=str(i+args.printed_offset) if i+args.printed_offset>0 else ""
            else: printed=""
        rows.append((i,printed,b))
    return m,rows
def main():
    ap=argparse.ArgumentParser(description=__doc__)
    subj=ap.add_mutually_exclusive_group(required=True); subj.add_argument("--pdf"); subj.add_argument("--sample",action="store_true")
    ap.add_argument("--id",default=WLC); ap.add_argument("--owner"); ap.add_argument("--title")
    ap.add_argument("--language",default="en"); ap.add_argument("--author"); ap.add_argument("--annotations")
    ap.add_argument("--printed-offset",type=int); ap.add_argument("--output",required=True)
    args=ap.parse_args(); dest=Path(args.output).expanduser().resolve()
    # Fail closed on paths in any Git tree, including public directories and worktrees.
    if any((p/".git").exists() for p in [dest.parent,*dest.parents]): raise ValueError("Write private SQL outside all Git checkouts")
    if not dest.parent.is_dir(): raise ValueError("Create a private output directory first")
    if dest.parent.stat().st_mode & 0o077: raise ValueError("Output directory must be private (0700)")
    os.chdir(REPO)
    m,rows=sample_data() if args.sample else pdf_data(args)
    meta=json.dumps(m,ensure_ascii=False,separators=(',',':'))
    lines=["-- Private local database input. Never publish or execute remotely.",
           "INSERT INTO planner_guide_versions(guide_id,metadata) VALUES ("+sql(m['id'])+","+sql(meta)+") ON CONFLICT(guide_id) DO NOTHING;"]
    for p,printed,body in rows:
        lines.append("INSERT INTO planner_guide_pages(guide_id,page,printed,body) VALUES ("+
            ",".join([sql(m['id']),str(p),sql(printed),sql(body)])+") ON CONFLICT(guide_id,page) DO NOTHING;")
    os.umask(0o077)
    # Never overwrite a source, another edition, or a prior import.
    with dest.open("x",encoding="utf-8") as f:f.write("\n".join(lines)+"\n")
    print(json.dumps({"guide":m["id"],"sha256":m["sha256"],"pages":len(rows),"inventory":{k:m["inventory"].count(k) for k in sorted(set(m["inventory"]))}},ensure_ascii=False))
if __name__=="__main__":
    try:main()
    except (ValueError,OSError,subprocess.SubprocessError) as e:sys.exit(str(e))
