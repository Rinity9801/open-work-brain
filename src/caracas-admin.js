import {completedPosters} from './room.js';

const states = ['checking', 'review', 'pass', 'approved', 'rejected'];
const pageSize = 30;
const results = async statement => (await statement.all()).results;

// Capture rows can only be submitted after the server's area, accuracy and
// capture-time checks. Accuracy survives the scheduled removal of coordinates.
// A pending AI inspection is not an inconclusive result.
export const manualReviewable = `(state='pass' OR (state='review' AND tries>0
 AND checked>0 AND accuracy>0 AND accuracy<=100 AND length(jpeg)>0))`;

export async function campaignDashboard(db, params, campaign, fail, reviewerId=null) {
 const filter = params.get('filter') ?? 'all';
 const page = Number(params.get('page') ?? '1');
 if ((!['all', 'inbox', 'pending', ...states].includes(filter)) || !Number.isSafeInteger(page) || page < 1 || page > 1000) {
  fail(400, 'Invalid dashboard filter or page.');
 }

 const [grouped, participantCount, posters] = await Promise.all([
  results(db.prepare('SELECT state,COUNT(*) AS count FROM caracas_captures GROUP BY state')),
  db.prepare('SELECT COUNT(*) AS n FROM caracas_members').first('n'),
  completedPosters(db)
 ]);
 const counts = Object.fromEntries(states.map(state => [state, 0]));
 for (const row of grouped) counts[row.state] = row.count;
 const submitted = Object.values(counts).reduce((sum, count) => sum + count, 0);
 const pending = counts.review + counts.pass + counts.checking;
 const selection = filter === 'inbox' ? (pending ? 'pending' : 'approved') : filter;
 const total = selection === 'all' ? submitted : selection === 'pending' ? pending : counts[selection];
 const actualPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
 const now = Date.now();
 const rows = await results(db.prepare(`SELECT id,state AS status,uploaded,reason,approval_source AS approvalSource,
   jpeg IS NOT NULL AS hasPhoto,
   (worker!=? AND ? AND ${manualReviewable}) AS canApprove,
   CASE WHEN state NOT IN ('review','checking') THEN NULL
        WHEN state='checking' AND checked>? THEN 'wait'
        WHEN tries>=3 THEN 'exhausted' WHEN checked>? THEN 'wait' ELSE 'ready' END AS retryState
   FROM caracas_captures WHERE ?='all' OR state=? OR (?='pending' AND state IN ('checking','review','pass'))
   ORDER BY CASE WHEN ?='pending' THEN CASE state WHEN 'review' THEN 1 WHEN 'pass' THEN 2 ELSE 3 END END,
   CASE WHEN ?='pending' THEN uploaded END ASC, uploaded DESC,id DESC LIMIT ? OFFSET ?`)
  .bind(reviewerId,Number(campaign.funded>counts.approved),now-120000,now-15000,selection,selection,selection,selection,selection,pageSize,(actualPage-1)*pageSize));
 const creditedSats = posters.reduce((sum, poster) => sum + poster.sats, 0);
 const withdrawnSats = posters.reduce((sum, poster) => sum + poster.withdrawnSats, 0);
 const fullyWithdrawn = posters.filter(poster => poster.status === 'paid').length;
 const partlyWithdrawn = posters.filter(poster => poster.status === 'partial').length;
 return {
  summary: {
   ...campaign, participantCount, claimed: participantCount, submitted, counts, creditedSats, withdrawnSats, fullyWithdrawn, partlyWithdrawn,
   placementsRemaining: Math.max(0, campaign.funded - submitted + counts.rejected)
  },
  activity: {
   page: actualPage, pageSize, filter: selection, total,
   rows: rows.map(row => ({...row, hasPhoto: Boolean(row.hasPhoto), canApprove: Boolean(row.canApprove)}))
  },
  posters
 };
}
