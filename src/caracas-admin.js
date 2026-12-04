import {completedPosters} from './room.js';

const states = ['checking', 'review', 'pass', 'approved', 'rejected'];
const pageSize = 30;
const results = async statement => (await statement.all()).results;

export async function campaignDashboard(db, params, campaign, fail) {
 const filter = params.get('filter') ?? 'all';
 const page = Number(params.get('page') ?? '1');
 if ((filter !== 'all' && !states.includes(filter)) || !Number.isSafeInteger(page) || page < 1 || page > 1000) {
  fail(400, 'Invalid dashboard filter or page.');
 }

 const selection = filter === 'all' ? null : filter;
 const [grouped, claimed, posters, rows] = await Promise.all([
  results(db.prepare('SELECT state,COUNT(*) AS count FROM caracas_captures GROUP BY state')),
  db.prepare('SELECT COUNT(*) AS n FROM caracas_members').first('n'),
  completedPosters(db),
  results(db.prepare(`SELECT id,state AS status,uploaded,reason,approval_source AS approvalSource,
    jpeg IS NOT NULL AS hasPhoto
    FROM caracas_captures WHERE (? IS NULL OR state=?)
    ORDER BY uploaded DESC,id DESC LIMIT ? OFFSET ?`)
   .bind(selection, selection, pageSize, (page - 1) * pageSize))
 ]);
 const counts = Object.fromEntries(states.map(state => [state, 0]));
 for (const row of grouped) counts[row.state] = row.count;
 const submitted = Object.values(counts).reduce((sum, count) => sum + count, 0);
 const creditedSats = posters.reduce((sum, poster) => sum + poster.sats, 0);
 const withdrawnSats = posters.reduce((sum, poster) => sum + poster.withdrawnSats, 0);
 const fullyWithdrawn = posters.filter(poster => poster.status === 'paid').length;
 const partlyWithdrawn = posters.filter(poster => poster.status === 'partial').length;
 return {
  summary: {
   ...campaign, claimed, submitted, counts, creditedSats, withdrawnSats, fullyWithdrawn, partlyWithdrawn,
   placementsRemaining: Math.max(0, campaign.funded - submitted + counts.rejected),
   seatsRemaining: Math.max(0, campaign.seatCap - claimed)
  },
  activity: {
   page, pageSize, filter, total: selection ? counts[selection] : submitted,
   rows: rows.map(row => ({...row, hasPhoto: Boolean(row.hasPhoto)}))
  },
  posters
 };
}
