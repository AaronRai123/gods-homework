# Azure deployment state

Checked 2026-11-27 in the signed-in `aaron.rai2@icloud.com` Azure subscription.

## Read-only site

- Static Web App: `gods-homework-rai2`
- Resource group: `square65-web-rai2-prod`
- SKU: Free
- Host: `polite-water-0214a141e.6.azurestaticapps.net`
- Azure reports no connected repository or branch. `.github/workflows/deploy-static.yml` publishes a tagged or manually confirmed repository revision using the resource's deployment token stored as a GitHub Actions secret. Ordinary pushes do not replace the current live version.

The static package supports browsing the source index and recent source-reported results. It is read-only; live PostgreSQL-backed activity, agent routes, and research writes require the Node API service. At initial inventory the live homepage differed from this checkout; `/api/health` returned 404. The latest publish below now matches this checkout's static assets.

## Latest publish

Commit `7ef5e6f` is now deployed to the production static site. The live homepage hash matches `dist/index.html`, and the deployed recent-results snapshot contains 11 records. `/api/health` still returns 404 because this publish contains static assets only.

The Static Web Apps deployment token is stored as the private repository secret `AZURE_STATIC_WEB_APPS_API_TOKEN`. GitHub accepted the workflows but did not start the container build job because the account has a billing or spending-limit hold. The successful static publish used the Azure Static Web Apps CLI directly; the release-tag workflow can take over after GitHub Actions is available.

## API hosting requirements

The current PostgreSQL Flexible Server (`square65aa5fab-pg2`) has public network access disabled and password authentication disabled. It is attached to the existing private VNet. Its current databases and Entra administrators belong to the wider `square65` deployment; this project has no dedicated database or app identity there.

The Node production runtime is prepared in `Dockerfile` and `server.mjs`. A complete shared deployment needs a Container App or equivalent inside the approved VNet, an app-specific PostgreSQL database and least-privilege Entra principal, and a GitHub Actions identity scoped to the selected deployment resources. Do not point this app at an existing shared database or reuse another service's administrator identity. The Free Static Web App cannot host this private-network API as a managed backend.

No PostgreSQL, Container Apps, network, or Static Web App resource settings were changed during this inventory. The workflow publishes only the read-only static package.
