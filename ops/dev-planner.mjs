// Private, offline-capable development worker. Uses local D1 and never binds a real wallet or a production service.
import {spawnSync,spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url)),dir=join(root,'.wrangler','private-planner'),config=join(dir,'config.json'),store=join(dir,'state')
mkdirSync(dir,{recursive:true,mode:0o700})
const vars={PLANNER_ENABLED:'1',PLANNER_LOCAL:'1',LIVE_PAYMENTS:'off',PLANNER_PRIVATE_GUIDES:process.env.PRIVATE_WLC==='1'?'1':'0',PLANNER_LOCAL_MODEL:process.env.LOCAL_MODEL==='1'?'1':'0'}
writeFileSync(config,JSON.stringify({name:'openwork-planner-private',main:join(root,'src/worker.js'),compatibility_date:'2026-09-23',workers_dev:false,assets:{directory:join(root,'public'),binding:'ASSETS',run_worker_first:['/api/*']},vars,d1_databases:[{binding:'DB',database_name:'openwork-planner-private',database_id:'00000000-0000-0000-0000-000000000037',migrations_dir:join(root,'migrations')}]}),{mode:0o600})
const wrangler=join(root,'node_modules','.bin','wrangler'),common=['--local','--persist-to',store,'--config',config]
function run(args){const r=spawnSync(wrangler,args,{stdio:'inherit',cwd:root});if(r.status!==0)process.exit(r.status||1)}
run(['d1','migrations','apply','DB',...common])
for(const sql of process.argv.slice(2)){if(!sql.endsWith('.sql'))throw Error('Pass only SQL files produced by the private guide importer.');run(['d1','execute','DB',...common,'--file',resolve(sql)])}
const child=spawn(wrangler,['dev',...common,'--ip','127.0.0.1','--port',process.env.PORT||'8788'],{cwd:root,stdio:'inherit'})
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>child.kill(sig));child.on('exit',code=>process.exit(code||0))
