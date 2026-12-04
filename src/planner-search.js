// Only the authenticated organizer sees these supplementary PDF page numbers.
// Text stays in the index. A search match is never promoted to a verified citation.
const groups=[
 ['posters','poster','afiche','cartel','carteles'],['prison','prisoners','presos','presos políticos','prisión'],
 ['resource','resources','recursos'],['contacts','contactos'],['families','familia','familias'],
 ['permission','consent','consentimiento','permiso'],['publicity','communication','comunicación','comunicaciones'],
 ['images','imagen','imágenes'],['funding','fundraising','financiación','recaudación'],['support','apoyo'],
 ['volunteers','voluntarios'],['deadline','schedule','calendario','cronograma']
]
const stop=new Set(('a an the and our for this that some city with from have need want make will about should create campaign neighborhood local please organize one una las los para por con una este esta como queremos quiero hacer organizar necesitamos sobre crear campaña ciudad barrio todo somos nuestro nuestra').split(' '))
export async function supplementaryPages(db,plan){
 const tokens=[...new Set((plan.goal||'').toLowerCase().match(/[\p{L}]{3,36}/gu)||[])].filter(s=>!stop.has(s)).slice(0,20)
 if(!tokens.length)return []
 const variants=[...new Set([...tokens,...groups.filter(g=>g.some(w=>tokens.includes(w))).flat()])].slice(0,44)
 const cited=[...new Set(plan.tasks.flatMap(t=>t.sourcePages||[]))]
 const rows=await db.prepare(`SELECT page,printed,(SELECT count(1) FROM json_each(?2) w WHERE instr(lower(p.body),w.value)>0) hits
 FROM planner_guide_pages p WHERE p.guide_id=?1 AND p.page NOT IN (SELECT value FROM json_each(?3))
 AND length(trim(p.body))>0 AND EXISTS(SELECT 1 FROM json_each(?2) w WHERE instr(lower(p.body),w.value)>0) ORDER BY hits DESC,page LIMIT 4`)
 .bind(plan.guideId,JSON.stringify(variants),JSON.stringify(cited)).all()
 return rows.results.map(({page})=>page)
}
