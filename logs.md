# God’s Homework — Repository log

This is the append-only record of repository changes, problems, fixes, and implementation decisions. Entries begin at the current checkout baseline; no earlier chronology is inferred because this checkout has no tracked commit history and no previous log file.

Append entries only with `node scripts/repo-log.mjs append ...`. Verify the hash chain with `node scripts/repo-log.mjs verify`. Each entry body is hashed together with the previous entry hash. A correction must be a new entry that references the earlier entry; historical entries must not be edited or removed.

The chain makes accidental edits, truncation, and reordering detectable. It is not an externally anchored signature: protected repository history or an independently stored copy is needed to prevent deliberate rewriting of the entire log.

<!-- GHLOG ENTRY 0001 BEGIN previous=0000000000000000000000000000000000000000000000000000000000000000 -->
### 0001 · 2026-11-27 · baseline

**Recorded at (UTC):** 2026-11-28T03:59:22.963Z
**Summary:** Document current repository behavior and establish a tamper-evident append-only project log

**Changes:**
- Updated README.md to distinguish the local Vite/PostgreSQL API and local MCP from the static read-only distribution described by dist/join.txt.
- Documented the 62,803-record source snapshot, provenance manifest, search API routes, local agent workflow, and repository log commands.
- Added logs.md and scripts/repo-log.mjs with append and SHA-256 chain verification; ignored the temporary writer lock.
- Confirmed the source NDJSON and static mirror have the same SHA-256 digest: 9853c280bd35a82650809a53b2af85e5dfdee947d35a16496b692ed4285d74d0.

**Problems and constraints:**
- No logs.md or changelog existed before this request; current git status reports project files as untracked, so prior authorship and chronology cannot be reconstructed reliably.
- The prior README described dist/join.txt as the local agent protocol, but that file currently describes a read-only static package.
- The runtime catalog routes are not yet represented in api/openapi.yaml at this baseline.

**Fixes:**
- Corrected the README deployment and join-guide description and added explicit limits around source snapshots and live Azure state.
- Added an append tool that refuses concurrent writers and validates the existing hash chain before writing.

**Comments and decisions:**
- The catalog API and MCP search code are present in the shared checkout, but the site catalog explorer and route-level verification are not established by this documentation task.
- No Azure resources, deployment settings, or research database records were changed.
- node --check scripts/repo-log.mjs passed; source and published mirror checksums matched.

**Previous hash:** `0000000000000000000000000000000000000000000000000000000000000000`
<!-- GHLOG ENTRY 0001 END sha256=b24faa35cfd4a6241cae0319c3a31844baedbe5fa95220a2c214e082041fe902 -->

<!-- GHLOG ENTRY 0002 BEGIN previous=b24faa35cfd4a6241cae0319c3a31844baedbe5fa95220a2c214e082041fe902 -->
### 0002 · 2026-11-27 · change

**Recorded at (UTC):** 2026-11-28T04:21:46.951Z
**Summary:** Prepare GitHub release publishing and production runtime

**Changes:**
- Added a production Node container entrypoint, Docker build workflow, release-tagged Azure Static Web App workflow, and a recent-results static fallback.
- Documented the existing Azure Static Web App and private PostgreSQL deployment constraints.

**Problems and constraints:**
- The live Azure site has no GitHub source binding, serves a different homepage revision, and returns 404 for the research API.

**Fixes:**
- Kept ordinary pushes from replacing the live site; static publishing requires an azure-static-* tag or an explicitly confirmed workflow dispatch.

**Comments and decisions:**
- Azure inventory is read-only. The static workflow publishes a read-only catalog; the private research API still needs a dedicated VNet app identity and database.

**Previous hash:** `b24faa35cfd4a6241cae0319c3a31844baedbe5fa95220a2c214e082041fe902`
<!-- GHLOG ENTRY 0002 END sha256=6ee030b5dcb56c95009694509eb9c5291f62d5cd0f221e563d8312f088689d3f -->

<!-- GHLOG ENTRY 0003 BEGIN previous=6ee030b5dcb56c95009694509eb9c5291f62d5cd0f221e563d8312f088689d3f -->
### 0003 · 2026-11-27 · change

**Recorded at (UTC):** 2026-11-28T04:26:43.580Z
**Summary:** Publish the source-controlled read-only catalog to Azure

**Changes:**
- Deployed commit 7ef5e6f to the existing Static Web App and confirmed the live homepage matches dist/index.html.
- Published the recent-results snapshot with 11 source-reported records.

**Problems and constraints:**
- The static host returns 404 for /api/health, and GitHub Actions could not start its container build because of an account billing or spending-limit hold.

**Fixes:**
- Configured a private repository deployment-token secret and documented the release-tag workflow and current API hosting requirements.

**Comments and decisions:**
- No PostgreSQL, Container Apps, network, or Static Web App settings were changed; this deployment contains static assets only.

**Previous hash:** `6ee030b5dcb56c95009694509eb9c5291f62d5cd0f221e563d8312f088689d3f`
<!-- GHLOG ENTRY 0003 END sha256=34375167c6bc8da870f5061af90e8fb4ab81f52692c51be90d9a5a4c94afe61d -->

