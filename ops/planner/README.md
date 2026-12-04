# Private guide planner

The preview stores campaigns and guide pages in a local D1 database. The hosted planner uses original summaries and citations. Keep locally imported page text, cover images and private workspaces on the operator’s Mac. The WLC PDF is copyrighted. The repository contains page references and short original adaptations only. The pilot does not establish permission to redistribute the guide, upload it to a shared service, or send it to a hosted model.

## Import on the operator’s Mac

Install Poppler’s local PDF tools if needed. The importer uses Python 3, Node and Poppler and has no network client. In the OpenWork checkout, after applying the local migrations, run the following commands. Supply a fresh, private destination outside every Git checkout. The importer refuses to overwrite files.

```sh
private_dir="$(mktemp -d)"
python3 ops/planner/import-guide.py --sample --output "$private_dir/sample.sql"
python3 ops/planner/import-guide.py --pdf "$WLC_PDF" --id wlc-2023-es --output "$private_dir/wlc.sql"
./node_modules/.bin/wrangler d1 execute DB --local --config "$LOCAL_CONFIG" --persist-to "$LOCAL_STATE" --file "$private_dir/sample.sql"
./node_modules/.bin/wrangler d1 execute DB --local --config "$LOCAL_CONFIG" --persist-to "$LOCAL_STATE" --file "$private_dir/wlc.sql"
```

Set WLC_PDF to the approved local file, LOCAL_CONFIG to the private Wrangler configuration and LOCAL_STATE to the same state directory as the preview. Never use a remote database with these files. The SQL is sensitive and mode 0600. Imported data stays in the private state directory until the operator removes it.

WLC’s pinned digest is c35d3faca0a7265f36fbb5c21b17c91a04dcb2968ecfb4c99ceb07ab31f2cfda. The importer compares the digest, extracts the text by page, renders all pages locally, records the visual inventory and retains the publisher’s PDF and printed page numbering. In the pinned edition, 112 pages have text, three are blank and PDF page 3 is the visually reviewed title plate. Page renders are discarded. Image-only content in other editions remains identified as unresolved until an operator reviews it. The importer does not do OCR.

To add an organizer-owned PDF, use a different lowercase --id with --owner, --title and --language. Optional --annotations accepts a JSON list of reviewed objects with page (PDF page number), printed (printed label), en and es (short original summaries). An optional --printed-offset sets the difference between page index and printed page when verified. The resulting guide ID includes a hash of the owner and a digest of the PDF, so two editions and two owners can coexist. Without reviewed summaries a custom guide cannot support a generated draft.

```sh
python3 ops/planner/import-guide.py --id public-venue --owner "$ORGANIZER_ID" --title "Public venue handbook" --language en --annotations "$PRIVATE_REVIEWED_SUMMARIES" --pdf "$PRIVATE_PDF" --output "$private_dir/venue.sql"
```

## What planning sends to the local model

PLANNER_LOCAL=1 and PLANNER_LOCAL_MODEL=1 together enable the existing local Ollama model. The only inference destination is the loopback chat endpoint on port 11434. The model is llava:7b-v1.6-mistral-q4_K_M. Redirects are not followed. There is no remote fallback, model download or cloud binding in the planner. Keep PLANNER_PRIVATE_GUIDES=1 limited to the private pilot. Set PLANNER_GUIDE_OWNER to restrict the WLC reference to one organizer in addition to the preview access check.

A custom brief sends the organizer’s goal and up to eight reviewed guide summaries. A text revision also sends the organizer’s requested change and the existing worker-facing draft text for eligible tasks. Private attachments, filenames, separate organizer notes, raw proof, original PDF text and payment records are excluded. Common sensitive patterns in the organizer’s prose disable free-form inference. The filter cannot recognize every identifying detail. Keep case records and private contacts out of the goal and edit boxes.

Custom output is a private draft with one or two small tasks, a proof request and a reviewed source page for each. Each starts with one completion and a proposed reward of 1,500 sats. A task can depend only on a preceding task. The organizer must confirm the draft’s suitability before staging. A custom sentence edit can suggest new instructions, proof requirements or a requested title for one uncommitted task. Existing poster work uses reviewed design and placement templates, rules for cost, timing and dependencies, and an optional local-model quality check. An organizer can give a public city or country explicitly. Poster copy preserves that area while venue permission remains unverified. Do not enter a street address, private home, clinic or identifiable case location. For unsupported or invalid model output the app labels the reviewed fallback. An unrecognized edit leaves the existing plan unchanged.

All suggestions require organizer review. Worker rates, accepted commitments, private files, permissions and payment operations stay outside the model’s authority. Guide references describe the method adapted from the handbook. Proposed local details need independent confirmation.

For an end-to-end check on an isolated local preview, run `node ops/planner/check-local.mjs http://127.0.0.1:8787` with the preview’s actual loopback port. It creates two private synthetic drafts, checks a poster reallocation and a novel accessibility inventory, then verifies that both proposed revisions remain unsaved. It makes no payment, staging or release calls.

## Automatic fee estimates

New plans reserve 2.5% of the all-in cap as an illustrative allowance. Without a cap, the planner uses estimated worker rewards after internally completed work. It rounds up to whole sats and returns zero if there are no worker rewards. The rewards themselves do not change. This estimate cannot create an invoice, authorize spending or predict a Lightning routing fee.

Set the private environment variable `PLANNER_FEE_ALLOWANCE_BPS` to a whole number from 0 through 10,000 to set the rate for new plans (250 means 2.5%). Each automatic plan retains its rate. Saving a budget with `feeMode: "auto"` also converts an older fixed allowance. Reading an older approval preserves its recorded estimate. Clients using the earlier explicit `feeReserveSats` field remain supported.
