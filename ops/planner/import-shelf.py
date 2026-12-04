#!/usr/bin/env python3
"""Build private, local-only SQL for verified publisher editions. Never writes to a checkout or the network."""
import argparse,base64,hashlib,json,os,re,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
def run(*cmd):
 return subprocess.run(cmd,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=150,cwd=ROOT).stdout
def quote(s):return "'"+s.replace("'","''")+"'"
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--pdf',required=True);p.add_argument('--output',required=True);a=p.parse_args()
 file=Path(a.pdf).resolve(strict=True);out=Path(a.output).resolve()
 if any((parent/'.git').exists() for parent in out.parents) or not out.parent.is_dir() or out.parent.stat().st_mode&0o077:raise ValueError('Use a private 0700 output directory outside every Git checkout.')
 if file.stat().st_size>100*1024*1024:raise ValueError('PDF exceeds local import limit')
 h=hashlib.sha256(file.read_bytes()).hexdigest()
 editions=json.loads(run('node','--input-type=module','-e',"import {shelfEditions} from './src/planner-editions.js'; console.log(JSON.stringify(shelfEditions))"))
 original={'id':'wlc-2023-es','sha256':'c35d3faca0a7265f36fbb5c21b17c91a04dcb2968ecfb4c99ceb07ab31f2cfda','pages':116}
 ed=next((e for e in [original,*editions] if e['sha256']==h),None)
 if not ed:raise ValueError('Unknown edition. Verify the publisher PDF before importing.')
 pg=int(re.search(rb'^Pages:\s*(\d+)',run('pdfinfo',str(file)),re.M)[1]);assert pg==ed['pages']
 cover=run('pdftoppm','-f','1','-l','1','-scale-to','480','-singlefile','-jpeg',str(file))
 if not cover.startswith(b'\xff\xd8\xff') or len(cover)>60000:raise ValueError('Invalid thumbnail')
 cover=base64.b64encode(cover).decode();id=quote(ed['id']);sql=[]
 if ed is not original:
  meta=json.dumps({'id':ed['id'],'sha256':h,'pageCount':pg,'owner':None},separators=(',',':'))
  sql.append('INSERT INTO planner_guide_versions(guide_id,metadata) VALUES('+id+','+quote(meta)+') ON CONFLICT(guide_id) DO NOTHING;')
  pages=run('pdftotext','-enc','UTF-8','-layout',str(file),'-').decode().split('\f')
  if len(pages)==pg+1 and not pages[-1].strip():pages.pop()
  if len(pages)!=pg:raise ValueError('Incomplete text index')
  for n,page in enumerate(pages,1):
   body=re.sub(r'[\x00-\x08\x0b-\x1f]','',page).strip();assert len(body.encode())<70000
   sql.append('INSERT INTO planner_guide_pages(guide_id,page,printed,body) SELECT '+id+','+str(n)+','+quote(str(n))+','+quote(body)+' WHERE EXISTS(SELECT 1 FROM planner_guide_versions WHERE guide_id='+id+" AND json_extract(metadata,'$.sha256')="+quote(h)+') ON CONFLICT(guide_id,page) DO NOTHING;')
 sql.append("UPDATE planner_guide_versions SET metadata=json_set(metadata,'$.coverJpeg',"+quote(cover)+") WHERE guide_id="+id+" AND json_extract(metadata,'$.sha256')="+quote(h)+";")
 os.umask(0o077)
 with out.open('x',encoding='utf8') as output:output.write('\n'.join(sql)+'\n')
 print(ed['id'],pg,'verified pages and front cover')
if __name__=='__main__':main()
