# Developing OpenWork

The application on `main` runs on Cloudflare Workers. D1 stores jobs, submissions and reward records. R2 holds private video submissions. Workers AI reviews photos for jobs that use automated checks.

| Directory | Contents |
| --- | --- |
| [public](../public/) | Job board, camera, maps, language switch and landing page |
| [src](../src/) | Job posting, submissions, reviews, Nostr sign-in and Lightning accounting |
| [migrations](../migrations/) | Ordered changes to the D1 database |
| [front](../front/) | Public routes that forward requests to the Worker |
| [test](../test/) | Local tests for jobs, payments, permissions and browser flows |

## Local development

Follow the [quick start](../README.md#run-locally) to install the pinned dependencies, run the tests and apply migrations to a local database. Workers AI calls use Cloudflare even during local development and may incur charges. The test suite uses fixtures instead. A fresh database will not contain production jobs or worker proofs. The [browser checks](../test/browser/) exercise interactions such as browsing jobs, scanning invoices and switching languages.

## Payments and deployment

The sample [Worker configuration](../wrangler.jsonc) contains a placeholder database ID and has live payments turned off. For a separate deployment, configure your own Cloudflare resources, wallet, funding limits and reviewer identity. Keep wallet keys, worker recovery codes, private proof images and database exports out of Git.

Workers withdraw by scanning or pasting a Lightning invoice. A fixed-amount invoice can use part or all of the available balance. Amountless invoices depend on mint support. Use a fixed-amount invoice with Forge.

## Other versions

The [Stadeum worker snapshot](https://github.com/islandbitcoin/openwork/tree/stadeum/open-work-worker) preserves an earlier phone app that relies on the Stadeum host. It has a separate history from the Cloudflare application.
