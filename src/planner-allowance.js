// A planning estimate, never a quote, a payment, or a change to a worker's rate.
// Capture the configured rate on each new automatic plan so older approvals do not drift.
export const defaultFeeBps=250
export function configuredFeeBps(env={}){
 const v=env.PLANNER_FEE_ALLOWANCE_BPS??defaultFeeBps
 if(!/^\d{1,5}$/.test(String(v))||Number(v)>10000)throw Error('Invalid planner fee rate.')
 return Number(v)
}
export function feeEstimate(rewards,cap,bps=defaultFeeBps){
 if(!Number.isSafeInteger(bps)||bps<0||bps>10000)throw Error('Invalid planner fee rate.')
 if(!rewards)return 0
 const basis=cap??rewards
 return Number((BigInt(basis)*BigInt(bps)+9999n)/10000n)
}
