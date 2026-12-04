# Open Work Brain

OpenWork lets people post local jobs with a prepaid reward. A worker opens the job on their phone, accepts it, submits proof and withdraws approved earnings over Lightning. The app runs directly on Cloudflare. The main branch is the source for ongoing development.

[Open the task board](https://brain.openwork.works/) · [View the Venezuela job](https://brain.openwork.works/join/venezuela)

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

In Earnings, scan a Lightning invoice or paste it. Review the amount and tap Withdraw. A fixed invoice may be smaller than the available balance. Unused earnings remain available. The camera decodes the QR on the device and stops after a scan.

An invoice without an amount requires a whole-sat amount and a mint that supports amountless BOLT11 payments. Forge currently requires a fixed invoice. The app checks the mint's support and the quoted amount before spending.
