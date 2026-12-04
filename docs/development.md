# Developing OpenWork

The application on `main` runs on Cloudflare Workers. D1 stores jobs, submissions and reward records. R2 holds private video submissions and new task attachments. Workers AI reviews photos for jobs that use automated checks.

| Directory | Contents |
| --- | --- |
| [public](../public/) | Job board, camera, maps, language switch and landing page |
| [src](../src/) | Job posting, submissions, reviews, Nostr sign-in and Lightning accounting |
| [migrations](../migrations/) | Ordered changes to the D1 database |
| [front](../front/) | Public routes that forward requests to the Worker |
| [test](../test/) | Local tests for jobs, payments, permissions and browser flows |

### Files attached by a job poster

A requester can attach one original video up to 900 MB (900,000,000 bytes). Photos, PDFs and plain text have a 64 MiB limit (67,108,864 bytes). An HTTPS link is also supported. On phones the form shows upload progress and keeps the selected file available for a retry while the form stays open.

Videos above 64 MiB travel in separate requests. The server checks the completed video before saving a draft that can proceed to checkout. Only the requester can download the file while the job is a draft. It can be downloaded from the published job after payment. Older task attachments in D1 still work. The testimonial job has its own submission and payment flow.

Apply migrations through `0044.sql` before deploying the new upload handler. Keep the existing `IMPRESSION_VIDEOS` R2 binding.

## Local development

Follow the [quick start](../README.md#run-locally) to install the pinned dependencies, run the tests and apply migrations to a local database. Workers AI calls use Cloudflare even during local development and may incur charges. The test suite uses fixtures instead. A fresh database will not contain production jobs or worker proofs. The [browser checks](../test/browser/) exercise interactions such as browsing jobs, scanning invoices and switching languages.

## Payments and deployment

The sample [Worker configuration](../wrangler.jsonc) contains a placeholder database ID and has live payments turned off. For a separate deployment, configure your own Cloudflare resources, wallet, funding limits and reviewer identity. Keep wallet keys, worker recovery codes, private proof images and database exports out of Git.

Workers withdraw by scanning or pasting a Lightning invoice. A fixed-amount invoice can use part or all of the available balance. Amountless invoices depend on mint support. Use a fixed-amount invoice with Forge.

## Testimonial activity

Open [Jobs admin → Video testimonials](https://brain.openwork.works/#admin/first-impressions) with the authorized Nostr reviewer account. The activity panel counts attempts at each step over the past seven days. One attempt can reach several steps. The waiting count comes from private video submissions still pending review, regardless of age.

A tap on **Record a video** opens the native picker. OpenWork can tell when a file comes back and when the server receives it. Some phones never tell the page why a picker closed, and an offline phone may be unable to report a failure. A gap between steps alone does not establish that an upload failed. Activity collection is separate from the paid job and cannot reserve a spot. The service limits diagnostic writes during bursts and removes attempt records after seven days. Confirmed receipts and the review queue come from the submission records.

## Completed poster map

The Venezuela campaign reviewer signs in with Nostr and opens **You → Completed poster map**. The [direct map link](https://brain.openwork.works/#poster-map) returns to the map after sign-in. The assigned account is configured with `CARACAS_REVIEWER_NPUB`. It can read approximate locations of credited campaign posters and see which have been fully withdrawn. Nearby posters share a marker. Room rewards and work for other requesters are excluded. This access does not grant worldwide map access, Jobs admin access, or permission to approve submissions.

## Other versions

The [Stadeum worker snapshot](https://github.com/islandbitcoin/openwork/tree/stadeum/open-work-worker) preserves an earlier phone app that relies on the Stadeum host. It has a separate history from the Cloudflare application.

See the [campaign planner](campaign-planner.md) for organizer access, local development, guide sources and job preparation.
