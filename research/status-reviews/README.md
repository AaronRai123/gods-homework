# Source-status review artifacts

Add one JSON file per reviewed target at `research/status-reviews/<problem-id>.json`, for example `bio-open-061.json`. Follow [`data/research-status-review.schema.json`](../../data/research-status-review.schema.json) and run:

```sh
npm run research:status-reviews:check
```

The CI check validates the artifact structure, registered primary-source identity, dates, and HTTPS citations. It does not validate the scientific conclusion, source interpretation, mathematical correctness, novelty, or biological relevance. Those require human review of the pull request.

For target #61, a new artifact starts like this; replace the placeholders with reviewed evidence and current literature:

```json
{
  "schemaVersion": 1,
  "problemId": "bio-open-061",
  "reviewedThrough": "YYYY-MM-DD",
  "verdict": "uncertain",
  "primarySource": {
    "sourceId": "normal-networks-rooted-triples-2026",
    "title": "Binary normal networks without near reticulations can be reconstructed from their rooted triples",
    "url": "https://doi.org/10.1007/s00285-026-02483-2",
    "locator": "Conjecture 1.4",
    "statementEvidence": "Replace with source-grounded statement evidence of at least 30 characters."
  },
  "literatureSearch": {
    "searchedThrough": "YYYY-MM-DD",
    "databases": ["Crossref"],
    "queries": ["binary normal networks rooted triples near-sibling reticulations"],
    "results": []
  },
  "currentAssessment": {
    "status": "uncertain",
    "reasoning": "Replace with an evidence-based assessment of at least 80 characters."
  },
  "recommendedNextStep": "needs_more_research"
}
```
