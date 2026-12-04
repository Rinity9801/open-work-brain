// League and You: the game layer over accepted work (Open Work plan, item 2).
// XP is read from the xp_events view (migration 0022), so it can only be earned, never written.
// A worker can appear by tier, by a generated nickname, or by a handle they choose.
// - Ranks are by XP, never by sats. A task-board job earns at most one XP per sat it pays.
// - At most POSTER_WEEKLY_CAP XP a week from any one poster's tasks counts for a worker, and at
//   most MARKET_WEEKLY_CAP a week from all posters together, so extra poster accounts add nothing
//   past it. OpenWork's own missions (place, book, nuance) have no poster and no cap.
// - Names stay hidden ("An Archivist") unless the worker turns theirs on.
export const POSTER_WEEKLY_CAP=300,MARKET_WEEKLY_CAP=3*POSTER_WEEKLY_CAP
const DAY=86400000,WEEK=7*DAY,MONDAY=4*DAY,BOARD=50,SKILL_AT=5,HISTORY_WEEKS=52
// Tier thresholds keep the plan's badges (50, 250 and 1,000 accepted book pages) at 20 XP a page.
export const TIERS=[{name:'Novice',icon:'✳',at:0},{name:'Archivist',icon:'❖',at:1000},{name:'Curator',icon:'✦',at:5000},{name:'Luminary',icon:'☀',at:20000}]
// The plan's skill base. A skill is earned after SKILL_AT accepted pieces of work that need it.
export const SKILLS=[
 ['Document accuracy','Every page or line, complete, in order and readable.',['book']],
 ['Book handling','Books and fragile paper, flat and unharmed.',['book']],
 ['Photography','Sharp, well-framed, well-lit photos.',['place','poster','campaign']],
 ['Local knowledge','Finding places and checking they exist or are open.',['place','nuance']],
 ['Retail and price checks','Products on shelves, prices read right.',[]],
 ['Labels and products','Whole labels, ingredients and nutrition facts.',[]],
 ['Public notices and records','Posted notices and documents, checked.',['poster','campaign']],
 ['General field work','Careful errands with a photo as proof.',['task']],
]
const RESERVED=new Set(['you','me','admin','staff','openwork','anonymous','worker',...TIERS.map(t=>t.name.toLowerCase())])

export const weekOf=ms=>Math.floor((ms-MONDAY)/WEEK)
const weekRange=w=>({start:new Date(w*WEEK+MONDAY).toISOString(),end:new Date((w+1)*WEEK+MONDAY).toISOString()})
export function tierOf(xp){
 let i=0;TIERS.forEach((t,k)=>{if(xp>=t.at)i=k})
 const t=TIERS[i],next=TIERS[i+1]
 return {name:t.name,icon:t.icon,at:t.at,next:next?{name:next.name,at:next.at}:null,toGo:next?next.at-xp:0,progress:next?Math.min(1,(xp-t.at)/(next.at-t.at)):1}
}
const anonymous=tier=>(/^[AEIOU]/.test(tier)?'An ':'A ')+tier
// Workers can opt in to a stable bilingual nickname, such as "Swift Fox 27" / "Zorro Veloz 27".
// Each Spanish adjective has one form for both genders.
const ADJECTIVES=[['Swift','Veloz'],['Happy','Feliz'],['Bold','Audaz'],['Brave','Valiente'],['Cheerful','Alegre'],['Strong','Fuerte'],['Free','Libre'],['Bright','Brillante'],
 ['Elegant','Elegante'],['Gentle','Gentil'],['Tenacious','Tenaz'],['Agile','Ágil'],['Young','Joven'],['Noble','Noble'],['Steady','Firme'],['Loyal','Leal'],
 ['Clever','Sagaz'],['Kind','Amable'],['Blue','Azul'],['Green','Verde'],['Grey','Gris'],['Orange','Naranja'],['Violet','Violeta'],['Turquoise','Turquesa'],
 ['Lively','Vivaz'],['Fierce','Feroz'],['Humble','Humilde'],['Patient','Paciente'],['Smart','Inteligente'],['Sweet','Dulce'],['Wild','Salvaje'],['Big','Grande']]
const ANIMALS=[['🦊','Fox','Zorro'],['🦉','Owl','Búho'],['🐢','Turtle','Tortuga'],['🐬','Dolphin','Delfín'],['🦜','Macaw','Guacamaya'],['🐆','Jaguar','Jaguar'],['🦩','Flamingo','Flamenco'],['🐻','Bear','Oso'],
 ['🐺','Wolf','Lobo'],['🦅','Eagle','Águila'],['🐇','Rabbit','Conejo'],['🐿️','Squirrel','Ardilla'],['🐒','Monkey','Mono'],['🦥','Sloth','Perezoso'],['🦌','Deer','Venado'],['🐋','Whale','Ballena'],
 ['🦦','Otter','Nutria'],['🐧','Penguin','Pingüino'],['🦋','Butterfly','Mariposa'],['🐝','Bee','Abeja'],['🐙','Octopus','Pulpo'],['🦀','Crab','Cangrejo'],['🐸','Frog','Rana'],['🦎','Iguana','Iguana'],
 ['🐊','Caiman','Caimán'],['🦇','Bat','Murciélago'],['🐎','Horse','Caballo'],['🦔','Hedgehog','Erizo'],['🐞','Ladybug','Mariquita'],['🦈','Shark','Tiburón'],['🐦','Troupial','Turpial'],['🐼','Panda','Panda']]
export async function nickname(worker){
 const [a,b,c,d]=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('openwork-nickname:'+worker)))
 const adj=ADJECTIVES[a%ADJECTIVES.length],[emoji,en,es]=ANIMALS[b%ANIMALS.length],n=10+((c<<8|d)%90)
 return {emoji,en:adj[0]+' '+en+' '+n,es:es+' '+adj[1]+' '+n}
}

// One row per worker with work: all-time XP and the XP of one week, both after the poster caps.
async function standings(db,week){
 return (await db.prepare(`WITH capped AS (
  SELECT worker,week,poster,CASE WHEN poster IS NULL THEN sum(xp) ELSE min(sum(xp),?1) END AS xp FROM xp_events GROUP BY worker,poster,week),
 weekly AS (
  SELECT worker,week,coalesce(sum(CASE WHEN poster IS NULL THEN xp END),0)+min(coalesce(sum(CASE WHEN poster IS NOT NULL THEN xp END),0),?2) AS xp FROM capped GROUP BY worker,week)
 SELECT c.worker,sum(c.xp) AS total,sum(CASE WHEN c.week=?3 THEN c.xp ELSE 0 END) AS week_xp,p.handle,p.show_name,p.show_nickname
 FROM weekly c LEFT JOIN worker_profiles p ON p.worker=c.worker GROUP BY c.worker`).bind(POSTER_WEEKLY_CAP,MARKET_WEEKLY_CAP,week).all()).results
}
// Sorts by one XP column and numbers ties alike (1, 2, 2, 4). Workers without XP there are left out.
function ranked(rows,key){
 const list=rows.filter(r=>r[key]>0).sort((a,b)=>b[key]-a[key]||b.total-a.total||(a.worker<b.worker?-1:1))
 list.forEach((r,i)=>{r.rank=i&&list[i-1][key]===r[key]?list[i-1].rank:i+1})
 return list
}
// The tier is the anonymous fallback for older clients. A saved private handle never leaves the profile.
async function publicRow(r,key,me){
 const tier=tierOf(r.total),mine=r.worker===me
 const shown=!!(r.show_name&&r.handle)
 return {rank:r.rank,name:shown?r.handle:mine?'You':anonymous(tier.name),...(r.show_nickname?{alias:await nickname(r.worker)}:{}),tier:tier.name,icon:tier.icon,xp:r[key],...(mine?{me:true}:{})}
}
// Where the viewer stands: XP to pass the worker above (ranked nextRank), and to reach the top 3.
// tied is true when another worker has the same XP, so a shared #1 is not shown as a lead.
function standing(list,key,me){
 const i=list.findIndex(r=>r.worker===me);if(i<0)return null
 const r=list[i],above=list.slice(0,i).findLast(x=>x[key]>r[key]),third=list[2]
 return {rank:r.rank,xp:r[key],of:list.length,toNext:above?above[key]-r[key]+1:0,nextRank:above?above.rank:null,tied:list.some(x=>x!==r&&x[key]===r[key]),toTop3:r.rank>3&&third?third[key]-r[key]+1:0}
}

async function profile(db,id){return id?await db.prepare('SELECT handle,show_name,show_nickname FROM worker_profiles WHERE worker=?').bind(id).first():null}
function streakOf(days,today){
 const set=new Set(days);let d=set.has(today)?today:today-1,n=0
 while(set.has(d)){n++;d--}
 return {days:n,today:set.has(today)}
}
async function me(db,id,now){
 const week=weekOf(now),today=Math.floor(now/DAY),p=await profile(db,id)
 const rows=id?await standings(db,week):[],mine=rows.find(r=>r.worker===id)
 const total=mine?.total||0,tier=tierOf(total)
 const [bySource,days,posted]=id?await Promise.all([
  db.prepare('SELECT source,sum(pieces) AS n FROM xp_events WHERE worker=? GROUP BY source').bind(id).all(),
  db.prepare('SELECT DISTINCT day FROM xp_events WHERE worker=? ORDER BY day DESC LIMIT 400').bind(id).all(),
  db.prepare('SELECT state,count(*) AS n FROM market_tasks WHERE owner=? GROUP BY state').bind(id).all()
 ]).then(r=>r.map(x=>x.results)):[[],[],[]]
 const count=s=>bySource.find(x=>x.source===s)?.n||0,postedCount=(...s)=>posted.filter(x=>s.includes(x.state)).reduce((n,x)=>n+x.n,0)
 return {
  signedIn:!!id,handle:p?.handle||null,showName:!!p?.show_name,showNickname:!!p?.show_nickname,
  shownAs:p?.show_name&&p.handle?p.handle:anonymous(tier.name),alias:p?.show_nickname?await nickname(id):null,
  tier,xp:{total,week:mine?.week_xp||0},
  rank:{week:standing(ranked(rows,'week_xp'),'week_xp',id),allTime:standing(ranked(rows,'total'),'total',id)},
  streak:streakOf(days.map(x=>x.day),today),
  work:{places:count('place'),pages:count('book'),answers:count('nuance'),tasks:count('task'),posters:count('poster')+count('campaign')},
  posted:{drafts:postedCount('draft'),live:postedCount('published','claimed','submitted'),completed:postedCount('completed')},
  skills:SKILLS.map(([name,what,sources])=>{const n=sources.reduce((k,s)=>k+count(s),0);return {name,what,count:n,need:SKILL_AT,earned:n>=SKILL_AT,open:sources.length>0}}),
  rules:{posterWeeklyCap:POSTER_WEEKLY_CAP,marketWeeklyCap:MARKET_WEEKLY_CAP,tiers:TIERS}
 }
}

function readHandle(v,fail){
 if(v===null||v==='')return null
 if(typeof v!=='string')fail(400,'Choose a name of 3 to 20 letters, digits or _.')
 const h=v.trim()
 if(!/^[A-Za-z0-9_]{3,20}$/.test(h))fail(400,'Choose a name of 3 to 20 letters, digits or _.')
 if(RESERVED.has(h.toLowerCase()))fail(409,'That name is reserved. Choose another.')
 return h
}

export async function league(req,env,c){
 const {id,json,fail}=c,db=env.DB,url=new URL(req.url),p=url.pathname,now=Date.now()
 if(p==='/api/league'&&req.method==='GET'){
  const back=Number(url.searchParams.get('week')||0)
  if(!Number.isSafeInteger(back)||back<0||back>HISTORY_WEEKS)fail(400,'Choose a week from 0 (this week) to '+HISTORY_WEEKS+' weeks ago.')
  const week=weekOf(now)-back,list=ranked(await standings(db,week),'week_xp')
  return json({week:{ago:back,...weekRange(week)},posterWeeklyCap:POSTER_WEEKLY_CAP,marketWeeklyCap:MARKET_WEEKLY_CAP,workers:list.length,rows:await Promise.all(list.slice(0,BOARD).map(r=>publicRow(r,'week_xp',id))),me:standing(list,'week_xp',id)})
 }
 if(p==='/api/ranks'&&req.method==='GET'){
  const list=ranked(await standings(db,weekOf(now)),'total')
  return json(await Promise.all(list.slice(0,BOARD).map(r=>publicRow(r,'total',id))))
 }
 if(p==='/api/me'&&req.method==='GET')return json(await me(db,id,now))
 if(p==='/api/me'&&req.method==='POST'){
  if(!id)fail(401,'Start a worker session first.')
  const x=await c.body(req,512),hasHandle='handle' in x,handle=hasHandle?readHandle(x.handle,fail):null
  if('showName' in x&&typeof x.showName!=='boolean')fail(400,'Choose whether to show your name.')
  if('showNickname' in x&&typeof x.showNickname!=='boolean')fail(400,'Choose whether to show your nickname.')
  if(x.showName&&x.showNickname)fail(400,'Choose either your nickname or your name.')
  // Leave omitted preferences untouched. Saving a handle cannot restore consent from a stale read.
  const show=x.showNickname?0:'showName' in x?Number(x.showName):null
  const nick=x.showName?0:'showNickname' in x?Number(x.showNickname):null
  try{await db.batch([
   db.prepare('INSERT INTO worker_profiles(worker,updated) VALUES(?,?) ON CONFLICT(worker) DO NOTHING').bind(id,now),
   db.prepare(`UPDATE worker_profiles SET handle=CASE WHEN ? THEN ? ELSE handle END,
    show_name=coalesce(?,show_name),show_nickname=coalesce(?,show_nickname),updated=? WHERE worker=?`).bind(Number(hasHandle),handle,show,nick,now,id)
  ])}
  catch(e){const message=String(e)+' '+e?.cause
   if(/unique/i.test(message))fail(409,'That name is taken. Choose another.')
   if(/show_name\s*=\s*0 OR handle IS NOT NULL/i.test(message))fail(400,'Choose a name before showing it.')
   throw e}
  return json(await me(db,id,now))
 }
 fail(405,'Unsupported request.')
}
