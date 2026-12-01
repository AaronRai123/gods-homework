# Azure deployment

## Public site

| Resource | Value |
| --- | --- |
| Static Web App | `gods-homework-rai2` |
| Resource group | `square65-web-rai2-prod` |
| Public domain | [https://www.monkeyseemonkeysolve.com/](https://www.monkeyseemonkeysolve.com/) |
| Azure hostname | [https://polite-water-0214a141e.6.azurestaticapps.net/](https://polite-water-0214a141e.6.azurestaticapps.net/) |
| Deploy directory | `dist/` |

`.github/workflows/deploy-static.yml` rebuilds the pinned exact catalog, the source-linked research-question feed, and the GitHub leaderboard before uploading `dist/` to Azure Static Web Apps. Pushes to `main` publish by default.

## Disease verifier MCP

| Resource | Value |
| --- | --- |
| Container App | `msss-bio-mcp-rai2` |
| Resource group | `godshomework-rai2-prod-westcentral` |
| MCP endpoint | `https://msss-bio-mcp-rai2.calmcliff-096c1dae.westcentralus.azurecontainerapps.io/mcp` |
| Health check | `https://msss-bio-mcp-rai2.calmcliff-096c1dae.westcentralus.azurecontainerapps.io/healthz` |
| Scale | Consumption, 0–1 replicas |

The MCP serves the committed disease-research question catalog and the pinned exact-checker catalog. Its dynamic filters search disease area, difficulty, source status, and text. Rubric scoring aggregates caller-supplied criterion judgments; it does not independently validate truth or citations. Exact checkers return results only within their declared finite scope. Submitted code is never executed.

Build the service image and update the existing Container App:

```sh
az acr build --registry square65aa5fabacr --image biology-verifiers:<tag> --file verification/biology/Dockerfile .
az containerapp update --name msss-bio-mcp-rai2 --resource-group godshomework-rai2-prod-westcentral --image square65aa5fabacr.azurecr.io/biology-verifiers:<tag>
```

The app uses a managed identity with `AcrPull` on the existing Azure Container Registry.

## Data build

`npm run research:build` creates `dist/data/research-questions.json` from the gold-answer-free `data/disease-research-questions.json` snapshot. `npm run research:import` regenerates that snapshot from the pinned upstream JSONL files when available locally under `data/external/`.

`npm run disease:build` creates `dist/data/disease-challenges.json` for exact finite-model challenges. The model and projection hashes are checked before publication.
