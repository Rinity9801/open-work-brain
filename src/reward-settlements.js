// Each settled wallet withdrawal covers the worker's oldest accepted earnings first.
export const rewardSettlements = `
 ledger AS (
  SELECT id,worker,mission,amount,
   SUM(amount) OVER(PARTITION BY worker ORDER BY coalesce(reviewed,stamp),rowid ROWS UNBOUNDED PRECEDING) AS through
  FROM submissions WHERE state='accepted'
 ),
 settled AS (
  SELECT worker,SUM(amount) AS paid FROM wallet_payouts WHERE state='paid' GROUP BY worker
 ),
 resolved_rewards AS (
  SELECT l.id,l.mission,l.amount,
   MAX(0,MIN(l.amount,COALESCE(s.paid,0)-(l.through-l.amount))) AS withdrawn
  FROM ledger l LEFT JOIN settled s ON s.worker=l.worker
 )
`;
