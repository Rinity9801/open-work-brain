<img src="docs/media/openwork-logo.svg" width="64" height="64" alt="OpenWork logo">

# OpenWork · Freedom to Earn

OpenWork is a marketplace for paid jobs that need someone on the ground. A requester can prepay for a photo of a shop’s opening hours, for example. Someone nearby can take the job, send back the photo from their phone and collect bitcoin over Lightning once the work is approved.

**[Browse jobs](https://brain.openwork.works/#home)** · **[Add a task](https://brain.openwork.works/#post)** · **[Plan a campaign](https://brain.openwork.works/planner#brief)** · [About OpenWork](https://brain.openwork.works/landing)

<a href="docs/media/openwork-job-board.png"><img src="docs/media/openwork-job-board.png" width="600" alt="OpenWork job board showing a sample job to photograph market hours for 1,500 sats"></a>

*The job board in English, shown with sample listings. Workers can switch to Spanish.*

## Why we built it

OpenWork is our entry into [AI Hack for Freedom IV](https://www.aihackforfreedom.org/), held in San Francisco on December 2–4, 2026. We wanted to explore the jobs AI can help create. A person still has to put up a poster or visit a shop. Software can match them with the request, help check the evidence and get them paid.

## How it works

1. **Post and fund a job.** Describe what you need, where it can be done and what a successful submission should show. Set a reward in whole sats and prepay the Lightning invoice to publish the job. If you leave checkout, reopen the saved draft under **+ → Add a Task → Your posts**. Other requesters’ unpaid invoices do not use your budget.
2. **Do the work.** Browse the board on your phone, open a job to see its reward and instructions, then submit the requested photo or video. Location-based jobs ask for your location when they need to verify a submission.
3. **Collect your earnings.** Approved work adds sats to your balance. Sign in with Nostr, open **You → Earnings**, scan or paste a Lightning invoice from your wallet and withdraw. You can leave part of your balance for later.

## Plan a campaign

Open **+ → Plan a Campaign**, sign in with Nostr, choose a guide and describe the work. Add a total budget if you have one. OpenWork proposes tasks, rewards and an estimate that includes fees. You can edit the list or approve it in one click. Approval saves your private plan. You decide separately which jobs to prepare and prepay. [Read the planner guide](docs/campaign-planner.md).

## Run locally

Use Node.js 24 and npm. These commands start a local copy.

```sh
git clone https://github.com/islandbitcoin/openwork.git
cd openwork
npm ci
npm test
npx wrangler d1 migrations apply open-work-brain --local
npm run dev
```

Open [the local job board](http://localhost:8787/market). The sample configuration disables live payments. The database name `open-work-brain` is retained for compatibility. See the [development guide](docs/development.md) for the source layout and deployment notes.

## License

OpenWork’s application code and documentation on `main` are available under the [MIT License](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled libraries, map data, fonts, campaign media and the archived Stadeum app.
