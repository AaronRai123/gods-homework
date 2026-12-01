# Disease catalog sources and attribution

## OpenBioRQ

The disease research-question catalog is derived from the public 657-record core and its frozen rubrics in [OpenBioRQ](https://huggingface.co/datasets/Minbyul/OpenBioRQ), by Minbyul Jeong. The dataset card specifies [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source snapshot is pinned to revision [`db59a048e16100d9d4709ebabf78c50f0242f321`](https://huggingface.co/datasets/Minbyul/OpenBioRQ/tree/db59a048e16100d9d4709ebabf78c50f0242f321). The reproducible import keeps records with an explicit disease-term match in the question, clinical domain, or taxonomy; the exact expression is recorded in the generated catalog. It retains the upstream open/partially-answered status and maps source difficulty to 1–10. The generated feed omits the upstream gold-answer field.

The dataset's public core has 657 records. Its project reports a 12,553-question construction corpus, but that full corpus is not released; it is not included here. The current disease-term filter retains 415 records from the public core. Upstream status labels are from the June 2026 snapshot and have not been independently rechecked since then. Upstream progress summaries and rubric criteria remain attributed to OpenBioRQ and are not represented as independent review by Monkey See Monkey Solve.

The MCP's rubric tool deterministically computes a weighted score from caller-supplied criterion labels. It does not independently verify those labels, evidence, citations, or scientific claims; rubric scores do not count on the leaderboard. Only exact checker submissions receive verified-solve credit.

The individual primary literature and trial sources are linked on each question. `research:import` creates the tracked, gold-answer-free `data/disease-research-questions.json` snapshot from the pinned files in `data/external/`; `research:build` generates the public site feed.

## Prior economics sources

Earlier economics source collections remain in the repository history and working files. They are not part of the public disease challenge feed.
