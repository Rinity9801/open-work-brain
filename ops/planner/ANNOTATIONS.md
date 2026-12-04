# Suggest bilingual annotations for a private guide

Use this optional helper only with a PDF you own or have permission to process locally. It uses Poppler, Python 3 and the already installed Ollama model `llava:7b-v1.6-mistral-q4_K_M`. It sends selected PDF pages to the local Ollama daemon on `127.0.0.1:11434`. It cannot pull models, follow redirects, use proxy settings or contact a cloud provider. Keep request-body logging off in your Ollama installation. The helper never saves page extracts or renders.

From the OpenWork checkout, create a private output directory outside any Git tree. In the commands below, substitute the path to your own guide and the physical PDF page numbers you want reviewed.

```sh
mkdir -m 700 "$HOME/private-guide-review"
python3 -B ops/planner/suggest-annotations.py \
  --pdf "$HOME/private-guide-review/handbook.pdf" --pages 2,5-8 \
  --output "$HOME/private-guide-review/draft.json"
```

Open the original PDF and the draft side by side. For each suggestion, verify the claim, English and Spanish wording, physical page and printed label. Replace `unverified` with the printed label visible on the page, or `unprinted` if the page has no label. Remove private details, direct quotations and unsupported claims. A well-formed suggestion can still be wrong in both languages. A synthetic test, for example, confused a building entrance with a directory. Missing text layers, long pages, invalid translations and model service errors can leave pages without a suggestion. Image-only pages need separate visual review. This helper does not perform OCR.

The draft is deliberately incompatible with the importer. To export **only the pages you personally checked**, provide the original PDF, the draft and a new filename. This step works offline and checks that the PDF still has the same fingerprint.

```sh
python3 -B ops/planner/suggest-annotations.py \
  --confirm-reviewed "$HOME/private-guide-review/draft.json" \
  --pdf "$HOME/private-guide-review/handbook.pdf" --pages 2,6 \
  --output "$HOME/private-guide-review/reviewed.json"
```

Supply the resulting JSON list to the local guide importer with `--annotations`. Files are created with mode 0600. Existing output files are never overwritten, and the helper does not import anything or change an existing guide edition. See [the local import instructions](README.md).

Run the standalone offline checks with `python3 -B ops/planner/test-suggest-annotations.py`. They generate an original two-page PDF, exercise the installed Poppler, and replace the model transport with a local test double.
