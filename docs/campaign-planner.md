# Campaign planner

Open **+ → Plan a Campaign** or go to [the planner](https://brain.openwork.works/planner#brief). Sign in with Nostr. Choose a handbook edition and describe the outcome. Review suggested rewards, quantities, fees, prerequisites and the worker’s deliverable. You can revise the whole plan in a sentence, check the changes and accept them together. Individual tasks remain editable. The hosted shelf offers the two [PPST handbooks](https://www.ppst.app/es/manuales), with reviewed notes and page references, and links to PPST’s other resources: the Liberator assistant and the university diploma course. The HRF guide and the OpenWork sample are no longer offered there, but campaigns already planned with them still open. The full PDFs stay in the local workspace. The two WLC editions link to the corresponding PPST cover. The hosted shelf can also display those two images when WLC has authorized it. A private local import can additionally suggest page numbers from its full text index. If it helps, add the public city or country in the brief.

### Family-support proposals

With *Camino hacia la Libertad*, a broad request to help an imprisoned family member starts with five distinct, editable tasks. Each has a deliverable, a proposed reward and a page reference. Workers can use blank templates and public resources without seeing the family’s case file. A request for a specific piece of work can still produce a shorter plan.

In a saved, unapproved Camino draft with fewer than five tasks and no committed work, choose **Preview a five-task family support plan** to see additions and their cost. The original tasks and budget stay in place. Accepting the changes saves a private draft. Posting and funding are separate steps.

## Run it privately

After installing the repository’s pinned dependencies, run `npm run dev:planner` and open [the local planner](http://127.0.0.1:8788/planner). This starts a loopback-only Worker and creates a separate development database. It binds no live wallet. The starter guide is included. Set `LOCAL_MODEL=1` to use the installed local Ollama model at port 11434. If inference is unavailable, the planner labels its reviewed-template fallback.

To index a handbook you can use privately, run the importer in `ops/planner/import-guide.py` (use `--help` for its supported editions, owner-scoped custom imports and verified page annotations). Keep generated SQL outside the repo and the static site directory. Supply the importer’s SQL paths to `npm run dev:planner -- /path/to/import.sql`. For the locally held 2023 Spanish WLC edition, explicitly set `PRIVATE_WLC=1`. For a new guide, a [local annotation helper](../ops/planner/ANNOTATIONS.md) can suggest bilingual page summaries for the operator to review before import. No handbook, uploaded material, private database or payment credentials belong in source control.

## How stages work

- Approving a plan saves it privately. Choosing **Prepare jobs** reserves the specified units and creates ordinary unpaid OpenWork marketplace drafts. Each completion has its own marketplace checkout. No planner operation pays an invoice.
- The organizer sees the agreed unit rate, total planned reward and fee allowance. An unresolved dollar amount must be confirmed in sats. A fee allowance is a planning amount, not an exchange-rate quote or a wallet fee guarantee.
- Existing work can be marked **supplied by the organizer**. It earns no worker reward and cannot replace work that was already reserved. Marketplace work counts toward the plan only after OpenWork accepts its real submission.
- **Needs you** identifies missing approvals, missing worker materials, jobs awaiting prepayment, and submissions awaiting review. Work advances when an organizer next opens the campaign. There is no polling of individuals or external notification.
- Materials are private unless the organizer explicitly shares a particular file with named tasks. A completed job can supply a curated output to its dependents. Raw proof and private notes never become a handoff file. A worker receives the approved download after claiming the relevant job.
- Hosted campaigns belong to the organizer’s signed-in Nostr account. Sign in with the same key to return to a plan from another browser. The local preview uses its separate local session.

## Hosted configuration

Apply planner migrations 0037, 0041 and 0042 and set `PLANNER_ENABLED=1` and `PLANNER_GUIDE_CATALOG=1`. Leave `PLANNER_LOCAL` and `PLANNER_PRIVATE_GUIDES` off. The hosted app can use its Workers AI binding to help draft suggestions. Hosted inference receives a limited set of topic labels and reviewed source notes. Organizer attachments and raw PDF text are excluded. Guide-based suggestions remain available without hosted inference.

Run `npm test` for domain and integration coverage, including authentic marketplace state transitions using simulated funding. The independent browser flow in `test/planner-browser.mjs` works against a loopback preview and never starts checkout.

## The handbook shelf

The private shelf uses the actual first page of each locally indexed publisher edition as its cover. Swipe the shelf or use the keyboard to choose a handbook. The OpenWork sample has original cover art. To add the two verified example editions, download [After Liberation](https://worldlibertycongress.org/handbook/) from World Liberty Congress and [Bitcoin for Nonprofits](https://hrf.org/wp-content/uploads/2026/05/BFN-Guide-Hyperlinked.pdf) from the Human Rights Foundation into a private directory. For each PDF, run `python3 ops/planner/import-shelf.py --pdf "$PDF" --output "$PRIVATE_DIR/edition.sql"` and apply the resulting SQL only to the local planner database. The importer pins the edition and includes its cover and page index. Run the original WLC importer first for the existing Spanish edition, then the shelf importer for its thumbnail. Nothing is requested from publishers when an organizer opens the shelf.


### Publisher covers

The two [PPST handbooks](https://www.ppst.app/es/manuales) in this catalogue are the 2023 Spanish *Camino hacia la Libertad* and the 2025 English *After Liberation*. The edition determines the cover in either interface language. The HRF guide and OpenWork sample keep their own artwork.

[PPST’s legal notice](https://www.ppst.app/es/aviso-legal) and [WLC’s terms](https://worldlibertycongress.org/terms-conditions/) apply. A link opens the official cover at the reader’s request. For inline display, obtain written permission covering that use. Store the authorized JPEGs outside the repository in the private bucket bound to `IMPRESSION_VIDEOS` at the keys below. Set `PLANNER_PPST_COVERS=1` for the hosted Worker to enable display. With the setting off or absent, the planner uses its own artwork. A missing image also falls back to the original jacket.

| Guide ID | Publisher image | Private object key |
| --- | --- | --- |
| `wlc-2023-es` | [Spanish cover](https://www.ppst.app/recursos/camino-es.jpg) | `planner/ppst/camino-es.jpg` |
| `wlc-after-liberation-en` | [English cover](https://www.ppst.app/recursos/after-en.jpg) | `planner/ppst/after-en.jpg` |

The signed-in planner serves approved covers from its own origin. Opening the shelf sends no request to PPST. The cover setting has no effect on the indexed pages, reviewed notes or generated plans.
