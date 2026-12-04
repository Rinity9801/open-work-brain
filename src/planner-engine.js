import {defaultFeeBps,feeEstimate} from './planner-allowance.js'
// Private planner calculations. The caller owns authentication, persistence,
// version checks and reconciliation of issued units with accepted marketplace work.
const fail = (code, message) => { throw Object.assign(new Error(message), {code}) }
function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid', 'Invalid '+label+'.')
  return value
}
function str(value, label, max, optional=false) {
  if (optional && value == null) return ''
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) fail('invalid', 'Invalid '+label+'.')
  return value.trim()
}
function integer(value, label, min=0) {
  if (!Number.isSafeInteger(value) || value < min) fail('invalid', 'Invalid '+label+'. Use whole numbers within the supported range.')
  return value
}
function flag(value, label, fallback=false) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') fail('invalid', 'Invalid '+label+'.')
  return value
}
function id(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/.test(value)) fail('invalid', 'Invalid task or material ID.')
  return value
}
function guideId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_@-]{0,119}$/.test(value)) fail('invalid','Invalid guide edition.')
  return value
}
function list(value, each, label, max=128) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) fail('invalid', 'Invalid '+label+'.')
  const result = Array.from(value, each)
  if (new Set(result).size !== result.length) fail('invalid', 'Duplicate '+label+'.')
  return result
}
function index(items, label) {
  const out = new Map(items.map(item => [item.id,item]))
  if (out.size !== items.length) fail('invalid', 'Duplicate '+label+' ID.')
  return out
}
function wholeCost(value) {
  if (!Number.isSafeInteger(value) || value < 0) fail('overflow', 'The total in sats exceeds the supported range.')
  return value
}
function assetsOf(value) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 128) fail('invalid', 'Invalid campaign materials.')
  return Array.from(value, raw => {
    object(raw, 'material')
    const visibility = raw.visibility ?? 'private', kind = raw.kind ?? 'file'
    if (!['private','workers'].includes(visibility) || !['file','note'].includes(kind)) fail('invalid','Invalid material permissions or type.')
    return {...structuredClone(raw), id:id(raw.id), name:str(raw.name,'material name',150), visibility, kind,
      approved:flag(raw.approved,'material approval'), ...(raw.fromTaskId ? {fromTaskId:id(raw.fromTaskId)} : {}),
      ...(raw.taskIds !== undefined ? {taskIds:list(raw.taskIds,id,'material scope')} : {})}
  })
}
function taskOf(raw, trusted=false) {
  object(raw,'task')
  const qty = integer(raw.qty ?? 1,'quantity',1), rewardSats = integer(raw.rewardSats,'reward',1)
  const completed = trusted ? integer(raw.completed ?? 0,'completed units') : 0
  const committed = trusted ? integer(raw.committed ?? 0,'committed units') : 0
  const internalCompleted = trusted ? integer(raw.internalCompleted ?? 0,'internal units') : 0
  const marketCompleted = completed - internalCompleted
  if (marketCompleted < 0 || completed > committed || committed > qty ||
      (trusted && raw.marketCompleted !== undefined && raw.marketCompleted !== marketCompleted))
    fail('commitment','Invalid task progress or quantity below committed units.')
  const agreedRewardSats = trusted ? integer(raw.agreedRewardSats ?? 0,'agreed reward') : 0
  if (rewardSats < agreedRewardSats) fail('agreed_rate','An agreed reward cannot be reduced. Change the number of uncommitted units instead.')
  wholeCost(qty * rewardSats)
  return {id:id(raw.id),title:str(raw.title,'task title',120),instructions:str(raw.instructions,'task instructions',4000),
    proof:str(raw.proof,'proof requirements',4000),qty,rewardSats,deps:list(raw.deps,id,'task dependencies'),
    assetIds:list(raw.assetIds,id,'task material IDs'),sourcePages:list(raw.sourcePages,p=>integer(p,'source page',1),'source pages'),
    requiresAsset:flag(raw.requiresAsset,'required worker material'),needsConfirmation:flag(raw.needsConfirmation,'confirmation requirement'), committed,completed,internalCompleted,marketCompleted,agreedRewardSats,
    ...(trusted && raw.agreedDeadline !== undefined ? {agreedDeadline:str(raw.agreedDeadline,'agreed deadline',160,true)} : {}),
    ...(trusted && raw.agreedProofPrivacy !== undefined ? {agreedProofPrivacy:privacy(raw.agreedProofPrivacy)} : {})}
}
function tasksOf(rows, trusted=false) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 64) fail('invalid','Choose between 1 and 64 tasks.')
  return Array.from(rows, row => taskOf(row,trusted))
}
function usd(value) {
  if (value == null || value === '') return ''
  if (!['number','string'].includes(typeof value) || !/^\d{1,15}(?:\.\d{1,2})?$/.test(String(value)) || Number(value)<=0)
    fail('invalid','Use a positive USD amount with at most two decimal places.')
  return String(value)
}
function privacy(value) {
  if (!['public','private'].includes(value)) fail('invalid','Invalid proof privacy.')
  return value
}
// Topological order is also used for the budget suggestion so a downstream line
// cannot survive a suggestion to defer its unfunded prerequisite.
function order(tasks) {
  const lookup=index(tasks,'task'), sorted=[], done=new Set(), visiting=new Set()
  function visit(t) {
    if (done.has(t.id)) return
    if (visiting.has(t.id)) fail('dependency','Task dependencies contain a cycle.')
    visiting.add(t.id)
    for (const dep of t.deps) {
      if (!lookup.has(dep)) fail('dependency','A prerequisite task is missing.')
      visit(lookup.get(dep))
    }
    visiting.delete(t.id); done.add(t.id); sorted.push(t)
  }
  tasks.forEach(visit)
  return sorted
}
function validate(plan) {
  const tasks=order(plan.tasks), files=index(plan.assets,'material')
  for (const t of tasks) for (const key of t.assetIds) {
    if (!files.has(key)) fail('asset','A referenced campaign material is missing.')
    const a=files.get(key), producer=a.fromTaskId || a.outputFor?.find(x=>x.taskId===t.id)?.fromTaskId
    if (producer && !t.deps.includes(producer)) fail('asset','A result file must come from a direct prerequisite.')
  }
  const e=calculate(plan,tasks)
  if(plan.feeMode==='auto')plan.feeReserveSats=e.feeReserveSats
  return plan
}
function clean(plan) {
  object(plan,'plan')
  return validate({...plan,tasks:tasksOf(plan.tasks,true),assets:assetsOf(plan.assets),
    budgetSats:plan.budgetSats == null ? null : integer(plan.budgetSats,'budget'),
    feeReserveSats:integer(plan.feeReserveSats ?? 0,'fee reserve'),requestedUsd:usd(plan.requestedUsd),
    approved:flag(plan.approved,'plan approval'),proofPrivacy:privacy(plan.proofPrivacy ?? 'private'),
    deadline:str(plan.deadline,'deadline',160,true)})
}
export function normalizePlan(model,context={}) {
  object(model,'proposal'); object(context,'campaign context')
  // No model authority over budget, materials, approvals or prior progress.
  return clean({goal:str(context.goal ?? model.goal,'goal',4000),guideId:guideId(context.guideId ?? model.guideId),
    locale:str(context.locale ?? model.locale ?? 'en','language',32),
    deadline:str(context.deadline ?? model.deadline,'deadline',160,true),
    proofPrivacy:privacy(context.proofPrivacy ?? 'private'),requestedUsd:usd(context.requestedUsd),
    fundingNote:str(context.fundingNote ?? model.fundingNote,'funding note',1000,true),
    budgetSats:context.budgetSats ?? null,feeReserveSats:context.feeReserveSats ?? 0,
    ...(context.feeMode==='auto'||(context.feeMode==null&&context.feeReserveSats==null)
      ? {feeMode:'auto',feeRateBps:context.feeRateBps??defaultFeeBps} : {feeMode:'legacy'}),
    approved:false,assets:assetsOf(context.assets),tasks:tasksOf(model.tasks)})
}
function equalTerms(a,b) {
  return ['title','instructions','proof','rewardSats','needsConfirmation','requiresAsset'].every(k=>a[k]===b[k]) &&
    ['deps','assetIds','sourcePages'].every(k=>a[k].length===b[k].length && a[k].every(v=>b[k].includes(v)))
}
export function patchPlan(plan,proposal) {
  const p=clean(plan)
  object(proposal,'revision')
  const byId=index(p.tasks,'task')
  let tasks=p.tasks
  if (proposal.tasks !== undefined) {
    if (!Array.isArray(proposal.tasks) || !proposal.tasks.length || proposal.tasks.length > 64) fail('invalid','Choose between 1 and 64 tasks.')
    tasks=Array.from(proposal.tasks, row=>{
      object(row,'revised task')
      const old=byId.get(id(row.id))
      if (!old) return taskOf(row)
      const revised=taskOf({...old,...row,agreedRewardSats:Math.max(old.agreedRewardSats,p.approved?old.rewardSats:0),
        requiresAsset:old.requiresAsset || flag(row.requiresAsset,'required worker material',old.requiresAsset),
        needsConfirmation:old.needsConfirmation || flag(row.needsConfirmation,'confirmation requirement',old.needsConfirmation),
        agreedDeadline:old.agreedDeadline,agreedProofPrivacy:old.agreedProofPrivacy,
        committed:old.committed,completed:old.completed,marketCompleted:old.marketCompleted,internalCompleted:old.internalCompleted},true)
      if (old.completed===old.qty && revised.qty!==old.qty) fail('commitment','Completed work stays complete. Add a new task for additional units.')
      if (old.committed && !equalTerms(old,revised)) fail('commitment','The terms of already committed work cannot change.')
      return revised
    })
    const ids=new Set(tasks.map(t=>t.id))
    if (p.tasks.some(t=>t.committed && !ids.has(t.id))) fail('commitment','Committed work cannot be removed.')
  }
  const next={...p,tasks,deadline:proposal.deadline === undefined ? p.deadline : str(proposal.deadline,'deadline',160,true),
    fundingNote:proposal.fundingNote === undefined ? p.fundingNote : str(proposal.fundingNote,'funding note',1000,true)}
  if (proposal.proofPrivacy !== undefined) {
    const mode=privacy(proposal.proofPrivacy)
    if (p.proofPrivacy==='private' && mode==='public') fail('privacy','Only the organizer can make proof less private.')
    next.proofPrivacy=mode
  }
  if (next.deadline !== p.deadline || next.proofPrivacy !== p.proofPrivacy) {
    next.tasks=tasks.map(t=>t.committed ? {...t,agreedDeadline:t.agreedDeadline ?? p.deadline,
      agreedProofPrivacy:t.agreedProofPrivacy ?? p.proofPrivacy} : t)
  }
  if (JSON.stringify(next)!==JSON.stringify(p)) next.approved=false
  return validate(next)
}
function calculate(plan,sorted) {
  let gross=0, committed=0, completed=0, saved=0
  for (const t of sorted) {
    gross=wholeCost(gross+wholeCost(t.qty*t.rewardSats))
    saved=wholeCost(saved+t.internalCompleted*t.rewardSats)
    committed=wholeCost(committed+(t.committed-t.internalCompleted)*t.rewardSats)
    completed=wholeCost(completed+t.marketCompleted*t.rewardSats)
  }
  const rewardTotalSats=gross-saved, auto=plan.feeMode==='auto'
  const reserve=auto?feeEstimate(rewardTotalSats,plan.budgetSats,plan.feeRateBps):plan.feeReserveSats
  const totalSats=wholeCost(rewardTotalSats+reserve)
  const cap=plan.budgetSats, shortfallSats=cap===null ? 0 : Math.max(0,totalSats-cap)
  const needsConversion=!!plan.requestedUsd && cap===null
  const suggestions=[]
  if (shortfallSats && committed+reserve<=cap) {
    let free=cap-reserve-committed
    const keep=new Map(sorted.map(t=>[t.id,t.committed]))
    for (const t of sorted) {
      if (!keep.get(t.id) && t.deps.every(key=>keep.get(key)>0) && free>=t.rewardSats) {
        keep.set(t.id,1); free-=t.rewardSats
      }
    }
    for (const t of sorted) {
      let n=keep.get(t.id)
      if (n && n<t.qty) {
        const extra=Math.min(t.qty-n,Number(BigInt(free)/BigInt(t.rewardSats)))
        n+=extra; free-=extra*t.rewardSats
      }
      if (n<t.qty) suggestions.push({id:t.id,qty:n,previousQty:t.qty,rewardSats:t.rewardSats,
        savingsSats:(t.qty-n)*t.rewardSats,action:n?'reduce':'defer'})
    }
  }
  return {budgetSats:cap,feeReserveSats:reserve,feeMode:auto?'auto':'legacy',feeRateBps:auto?(plan.feeRateBps??defaultFeeBps):null,feeBasis:auto?(cap==null?'rewards':'cap'):null,rewardTotalSats,totalSats,remainingSats:cap===null?null:Math.max(0,cap-totalSats),
    shortfallSats,committedSats:committed,completedSats:completed,uncommittedSats:rewardTotalSats-committed,
    internalSavingsSats:saved,needsConversion,fits:!shortfallSats && !needsConversion,suggestions}
}
export function economics(plan) {
  const p=clean(plan)
  return calculate(p,order(p.tasks))
}
export function approvePlan(plan) {
  const p=clean(plan), e=calculate(p,order(p.tasks))
  if (e.needsConversion) fail('conversion','Confirm the budget in sats before approving this plan.')
  if (!e.fits) fail('budget','The proposed rewards and fee reserve exceed your budget.')
  return {...p,approved:true,tasks:p.tasks.map(t=>({...t,agreedRewardSats:t.rewardSats}))}
}
function shareable(a,t,byId) {
  const producer=a.fromTaskId || a.outputFor?.find(x=>x.taskId===t.id)?.fromTaskId
  return a.kind==='file' && a.visibility==='workers' && a.approved===true && !a.rawEvidence &&
    !['evidence','raw-evidence','submission'].includes(a.purpose) &&
    (!a.taskIds || a.taskIds.includes(t.id)) && (!producer || (t.deps.includes(producer) &&
      byId.get(producer)?.completed===byId.get(producer)?.qty))
}
const reasonsEs={
  'All units are complete.':'Todas las unidades están terminadas.',
  'Awaiting private plan approval.':'Pendiente de la aprobación privada del plan.',
  'Confirm the budget in sats.':'Confirma el presupuesto en sats.',
  'The proposed rewards and fee reserve exceed the budget.':'Las recompensas propuestas y la reserva para comisiones superan el presupuesto.',
  'All units are committed. Awaiting accepted work.':'Todas las unidades están reservadas. Falta aceptar las entregas.',
  'Organizer confirmation is required.':'La organización debe confirmar los datos locales.',
  'A prerequisite is incomplete.':'Falta terminar una tarea previa.',
  'Required worker material is unavailable or unapproved.':'Falta un archivo disponible y autorizado para esta tarea.',
  'Eligible for private staging.':'Lista para preparar un borrador privado.'
}
export function stageStatus(plan) {
  const p=clean(plan), byId=index(p.tasks,'task'), files=index(p.assets,'material'), e=calculate(p,order(p.tasks))
  return p.tasks.map(t=>{
    let state='blocked',reason
    if (t.completed===t.qty) { state='done'; reason='All units are complete.' }
    else if (!p.approved) { state='draft'; reason='Awaiting private plan approval.' }
    else if (e.needsConversion) reason='Confirm the budget in sats.'
    else if (!e.fits) reason='The proposed rewards and fee reserve exceed the budget.'
    else if (t.committed===t.qty) reason='All units are committed. Awaiting accepted work.'
    else if (t.needsConfirmation) reason='Organizer confirmation is required.'
    else if (t.deps.some(k=>byId.get(k).completed!==byId.get(k).qty)) reason='A prerequisite is incomplete.'
    else if ((t.requiresAsset && !t.assetIds.length) || t.assetIds.some(k=>!shareable(files.get(k),t,byId))) reason='Required worker material is unavailable or unapproved.'
    else { state='ready'; reason='Eligible for private staging.' }
    return {id:t.id,state,reason:p.locale==='es'?reasonsEs[reason]:reason}
  })
}
export function workerView(plan,taskId) {
  const p=clean(plan), byId=index(p.tasks,'task'), t=byId.get(id(taskId))
  if (!t) fail('missing','Task not found.')
  const files=index(p.assets,'material')
  return {id:t.id,title:t.title,instructions:t.instructions,proof:t.proof,rewardSats:t.rewardSats,
    deadline:t.agreedDeadline ?? p.deadline,proofPrivacy:t.agreedProofPrivacy ?? p.proofPrivacy,
    assets:t.assetIds.map(k=>files.get(k)).filter(a=>shareable(a,t,byId)).map(a=>({id:a.id,name:a.name}))}
}
export function recordCompletion(plan,taskId,event) {
  const p=clean(plan), tasks=index(p.tasks,'task'), t=tasks.get(id(taskId))
  object(event,'completion')
  if (!t) fail('missing','Task not found.')
  const units=integer(event.units ?? 1,'units',1), internal=event.kind==='internal'
  if (!internal && event.kind!=='market') fail('invalid','Unknown completion type.')
  if (units>(internal?t.qty-t.committed:t.committed-t.completed)) fail('commitment',
    internal?'Only unissued units can be supplied internally.':'No outstanding issued units match this completion.')
  if (internal && t.deps.some(k=>tasks.get(k).completed!==tasks.get(k).qty)) fail('dependency','Complete the prerequisites first.')
  if (internal) { t.committed+=units; t.internalCompleted+=units } else t.marketCompleted+=units
  t.completed+=units
  const recipients=list(event.shareWith,id,'downstream recipients')
  if (!event.outputAsset && recipients.length) fail('asset','Choose an approved output file to share.')
  if (event.outputAsset) {
    if (!internal) fail('asset','Marketplace evidence cannot become a worker asset automatically.')
    const existing=p.assets.find(a=>a.id===id(event.outputAsset.id))
    // Use stored permissions for a previously uploaded file. A client-supplied
    // replacement of the metadata cannot make a private file shareable.
    const file=existing ?? assetsOf([{...event.outputAsset,fromTaskId:t.id,taskIds:recipients}])[0]
    if (existing?.fromTaskId && existing.fromTaskId!==t.id) fail('asset','This result file belongs to a different producing task.')
    for (const key of recipients) {
      const child=tasks.get(key)
      if (!child || !child.deps.includes(t.id)) fail('asset','Only a direct downstream task may receive this result.')
      if (child.committed) fail('commitment','Cannot change materials for work already committed.')
      if (file.kind!=='file' || !file.approved || file.visibility!=='workers' || file.rawEvidence || ['evidence','raw-evidence','submission'].includes(file.purpose))
        fail('asset','Choose a reviewed, worker-approved result file.')
      if (existing && (!file.taskIds?.includes(key) || file.outputFor?.some(x=>x.taskId===key && x.fromTaskId!==t.id)))
        fail('asset','The file has not been approved for this downstream task.')
      if (!child.assetIds.includes(file.id)) child.assetIds.push(file.id)
      if (existing && !file.outputFor?.some(x=>x.taskId===key))
        file.outputFor=[...(file.outputFor||[]),{taskId:key,fromTaskId:t.id}]
    }
    if (!existing) p.assets.push(file)
  }
  return validate(p)
}
