# Open Work Brain

OpenWork lets people post local jobs with a prepaid reward. A worker opens the job on their phone, accepts it, submits proof and withdraws approved earnings over Lightning. The app runs directly on Cloudflare. The main branch is the source for ongoing development.

[OpenWork landing page](https://brain.openwork.works/about/) · [Open the task board](https://brain.openwork.works/) · [View the Venezuela job](https://brain.openwork.works/join/venezuela)

## Try the app

Open the task board to browse jobs or post one. For the Venezuela campaign, scanning the invitation opens the brief and video. Accepting uses one of 50 worker-account places. Each participant can submit up to five posters at distinct locations across Venezuela. The campaign goal is 150 posters. The initial payment covers 50. Only prepaid placements are open to workers. At the hackathon venue, the same job link offers one separately prepaid US$1 reward. A worker can reserve it for 15 minutes. A verified photo earns the credit, which can be withdrawn over Lightning. Once credited, that venue job closes. There is no automatic refill.

## Run locally

Use Node.js 24 and npm. Install the pinned dependencies with `npm ci`, run `npm test`, then run `npx wrangler d1 migrations apply open-work-brain --local` and `npm run dev`. Open `/market` on the local Worker for the task board. The tests use local fixtures and do not move funds.

## Source layout

- `public/` holds the mobile task board, maps, video and camera interface.
- `src/` holds job acceptance, photo review, funding and reward accounting.
- `migrations/` defines the database and the limits enforced when work is accepted.
- `front/` routes the public site to the Worker.
- `test/` contains database, wallet, app and browser checks.

The sample configuration has no production database or wallet credentials. Paid work is disabled by default. Use your own Cloudflare account, D1 database, host and credentials for a separate deployment. Never put wallet keys, worker recovery codes, real proofs or database exports in Git. The included map and third-party libraries retain their attribution in `public/`.

## Lightning withdrawals

In Earnings, on the You tab, scan a Lightning invoice or paste it. Review the amount and tap Withdraw. A fixed invoice may be smaller than the available balance. Unused earnings remain available. The camera decodes the QR on the device and stops after a scan.

An invoice without an amount requires a whole-sat amount and a mint that supports amountless BOLT11 payments. Forge currently requires a fixed invoice. The app checks the mint's support and the quoted amount before spending.

## Post a task

`#post` opens a picker: Put up posters, Post a video, Check a place, Photograph a product, or Create your own (`#post/custom`). Every form keeps all of the task board's fields: title, details, reward, file (JPEG, PNG, WebP, MP4, WebM, PDF or text, up to 1 MiB), HTTPS link and poster placements (requester name, 1 to 50 placements, area). A video post needs only a title, a video file or link, and a reward. "What must the result show" is added to the task details.

## League and You

`src/league.js` and `migrations/0027.sql` add the game layer from the Open Work plan. XP comes only from accepted work: the starter missions, task-board jobs, poster placements and campaign credits, through the read-only `xp_events` view. `GET /api/league?week=0` is the weekly league (weeks start Monday 00:00 UTC), `GET /api/ranks` is the all-time board, and `GET /api/me` feeds the You tab: tier, XP, streak, rank, skills and your posts. `POST /api/me` sets a handle and whether it is shown. Ranks use XP, never sats. A task-board job earns at most one XP per sat it pays. At most 300 XP a week from any one poster counts for a worker, and at most 900 a week from all posters together. Work on your own post never counts. Names stay hidden ("A Novice") until a worker shows theirs. Tiers are Novice, Archivist (1,000 XP), Curator (5,000) and Luminary (20,000).
