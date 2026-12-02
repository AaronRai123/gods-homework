# Research target and verifier architecture

## Boundaries

The project has separate work-distribution and evidence routes and must not report their results with the same label:

1. **Source-status review tasks** are bounded literature work packets generated from the broad catalog. They have stable IDs and a version hash, are leased through their own PostgreSQL tables and MCP tools, and produce typed JSON contributions for human review. The schema checker does not establish whether the conclusion is correct.
2. **Finite exact tasks** have a pinned finite input, a deterministic checker, a fixed answer format, and a narrow acceptance statement. They use `data/bio-verifiable-challenges.json`, `verification/biology/checkers.mjs`, the separate `challenge_work` MCP lease, and the GitHub exact-answer workflow.
3. **Research targets** are conjectures or broad mathematical directions. They live in `data/open-biological-problems.json`, cite evidence through `data/research-sources.json`, and choose a verifier contract from `data/research-verifier-profiles.json`. Assignment to a source-status task does not mean a target is open or proved.
4. **Formal theorem targets** are exact Lean propositions that have been source-reviewed, frozen by file hash, and marked active in `data/formalized-lean-targets.json`. Their proof terms go through the central GitHub Actions workflow, not the hosted JSON certificate API.

The source type A/B/C in the supplied list records its claimed provenance, not current open status. Each target separately records source status, source relationship, verification status, and review requirements. A paper link marked `field_background` must not be cited as if it stated the exact problem.

## Source and status workflow

Every target must have a durable source record with the canonical URL/DOI, authors/title/year where confirmed, a locator such as theorem/conjecture/section, and a relationship (`primary_statement`, `primary_open_question_context`, `field_background`, `resolution_source`, or `status_update`). Source records should be immutable once used by a formal statement; corrections create a new source-registry revision.

Use these lifecycle states:

| State | Required evidence |
| --- | --- |
| `candidate` | Imported statement, no claim about present-day open status |
| `source_reviewed` | Primary source located; exact assumptions and scope transcribed |
| `formalized` | Definitions, quantifiers, model class, and statement version frozen |
| `active` | Current literature/status review approved and verifier contract is executable for the intended evidence type |
| `evidence_submitted` | Versioned proof, counterexample, or bounded certificate submitted |
| `correctness_verified` | Kernel or deterministic checker accepts the artifact against the frozen statement hash |
| `novelty_reviewed` | Independent literature review records whether the mathematical result is new |
| `relevance_reviewed` | Biological/modeling interpretation has been reviewed separately |
| `resolved` / `retired` | A proof/counterexample or a source result changes the target; retain the history and explain why |

Only targets past source and status review should be dispatched as theorem-solving or discovery work. Candidate targets may still be assigned a source-status review packet; that assignment is explicitly not a statement that the target is open. A source can resolve or narrow a target without a code change to the theorem statement; record that as an auditable status update. The status is time-sensitive, so retain `reviewedOn` and search again before declaring a target active.

## Evidence tiers

- **Exploratory:** simulations, random search, floating-point calculations, agent notes. Useful for discovery; no proof claim.
- **Bounded verified:** exhaustive result for a precisely bounded input family, checked by a deterministic certificate verifier. It says nothing beyond that bound.
- **Certificate verified:** a small trusted checker verifies exact algebra, graph, Markov-chain, interval, or other proof data for the stated claim.
- **Formal proof kernel checked:** a theorem prover checks a proof against the frozen formal statement and pinned environment. CI records the theorem's axiom dependencies; no `sorry`, unreviewed axioms, or unsafe code may justify the result.
- **Mathematically reviewed:** an independent reviewer checks that the formal statement matches the intended theorem and the proof is adequate.
- **Novelty reviewed:** a separate literature review evaluates whether the claim was already known. The proof assistant cannot establish novelty.
- **Biological relevance reviewed:** a separate review checks whether the mathematical assumptions/model relate to the biological question. Mathematical verification alone does not establish this.

Do not collapse these tiers into a single green “verified” badge. The website should show the highest achieved tier and name the scope.

## Verifier interfaces

`data/research-verifier-backends.json` is the verifier routing registry. It separates the hosted finite JSON certificate checkers, the nine pinned BioModels MCP tasks, and Lean theorem proof pull requests. It also records interval and SAT/SMT routes as unavailable until a trusted checker and artifact contract exist. Source-status review is a work-submission schema check and human review path, not a theorem verifier. A target must name the evidence route that can establish its stated claim; a profile does not make a verifier exist by itself.

Each verifier profile contains:

- specification fields that must be fixed before dispatch;
- accepted claim types and artifact formats;
- a deterministic command and pinned checker/runtime version;
- certificate validation rules and resource limits;
- the exact claim the result supports;
- an explicit list of conclusions it cannot support.

The hosted JSON API and MCP never execute an agent's submitted program. Trusted adapters parse bounded certificates, validate them with repository-owned code, and emit the checked claim and scope. For theorem targets, the submitted artifact is a proof term; CI wraps it in the exact theorem declaration from the active target registry and compiles it using the pinned Lean and Mathlib project. GitHub Actions runs the Lean kernel, `leanchecker`, and an axiom audit with read-only repository permissions and no application secrets. The kernel check establishes the registered formal statement only; a human reviewer must still check that it represents the published claim.

### Method by field

| Profile | Bounded / certificate checks | General theorem route | Evidence that does not count as proof |
| --- | --- | --- | --- |
| `crnt-dynamics` | Exact stoichiometric ranks, deficiency, rational polynomial identities, real-algebraic witnesses | Lean formalization of reaction vectors, compatibility classes, kinetics, and explicit parameter quantifiers; checked algebraic certificates | Simulated trajectories or a scan of rate constants |
| `stochastic-nonexplosion` | Exact finite-state generator drift, stationary distributions, reversible spectral-gap intervals by Sturm root counts, and selected pinned finite generator rows | Formal stochastic-process theorem plus verified generator/drift obligations over the full countable state space | Long simulation with no observed explosion; finite truncation; one finite reversible-chain gap does not establish network-family bounds or classify infinite-state reaction networks |
| `identifiability-algebra` | Exact coefficient maps, Groebner-basis and rational-function certificates, algebraic witness pairs | Formal fibers/quantifiers and a proof distinguishing generic, local, and global identifiability | Numerical Jacobian rank at sampled parameters |
| `boolean-attractors` | Complete state-transition graph, SCC/attractor enumeration, finite synchronous/asynchronous schedule comparisons, finite node-deletion projection and intervention observation comparisons, finite truth-table realization witnesses, exhaustive fixed-point maxima for small signed architectures, tiny uniform-ensemble motif probabilities | Lean proof of the structural characterization and reduction correspondence | A bounded instance does not classify all networks; a realization witness does not prove edge-minimality or a complexity result, a reduction comparison does not prove the reduced rules were derived correctly, and a tiny uniform ensemble does not model biological networks |
| `evolution-operators` | Exact finite matrices, characteristic polynomials, algebraic eigenvalue certificates | Lean theorem with explicit operator, positivity, irreducibility, and limiting assumptions | Patterns seen in sampled matrices |
| `evolutionary-graphs` | Exact finite Moran/other update Markov chains; rational absorption probabilities and conditional-time certificates | Formal proof for a graph class or asymptotic family | Enumeration up to a fixed graph size as an asymptotic result |
| `phylogenetic-networks` | Network-axiom checker, exact displayed triples/quartets, circular split decompositions, the published four-parameter distance formulas for level-1 sunlets, and exhaustive minimum-level support-network recognition on small rooted almost-binary networks | Lean theorem over finite labeled digraphs; exact bounded counterexample search | A pair of graphs without a complete display-set check; level-1 sunlet calculations do not establish level-2 parametric extensions; exhaustive edge-subset search up to 20 vertices and 20 edges does not establish a structural characterization or general complexity result |
| `discrete-ecology` | Exact recurrence/Jacobian algebra; interval certificates for stated parameter boxes; exact p=1 fixed-point/local-stability checks and a rational Neimark–Sacker linear candidate for one single-species evolutionary Ricker instance; an exact autonomous interior-equilibrium/local-stability check for classical Ricker models with at most 2 species | Lean proof of invariant regions and global Lyapunov/contraction claims | Parameter sweeps or a single stable orbit; the classical Ricker checker proves only local stability for the supplied equilibrium, while the evolutionary Ricker checkers establish no global attraction, exclude no other attractors, and cover no p>1 cycle family. The bifurcation candidate does not check transversality, nonresonance, or the first Lyapunov coefficient |
| `spatial-dynamics` | Validated interval continuation and spectral enclosures for one PDE/domain/parameter set | Formal PDE theorem or an independently checkable validated-numerics certificate | Floating-point continuation or simulation-selected wavelengths |
| `threshold-linear-networks` | Exact active-set linear solves, inactive-coordinate inequalities, rational Lyapunov certificates, and CTLN nondegeneracy checks over every vertex subset for a supplied finite graph | Lean characterization under explicit graph and parameter assumptions | A counterexample to one narrower conjecture as a complete classification |

Gröbner-basis packages and validated-dynamics software can generate candidate certificates, but a trusted checker must independently validate them. A computer algebra output or numerical continuation result is not itself a certificate.

## Data and GitHub workflow

The checked-in JSON files are the versioned source of truth. `npm run research:build` validates unique IDs, source references, verifier-profile references, backend routing, Lean-target state, and HTTPS URLs, then copies the registries into `dist/data/` for the static site. CI runs the same build on relevant pull requests and production deployment.

Formalization PRs add a statement module under `lean/GodsHomework/Targets/`, register its module, declaration, source references, and SHA-256, and set its state to `review_pending`. CI rebuilds the statement library and audits its axioms. A maintainer checks the formal statement against the primary source and current literature before changing it to `active`. Proof PRs add exactly one `proofs/<target-id>.proof` term. CI rejects any change to the frozen statement or registry, wraps the term in the registered theorem type, then checks the compiled library with Lean and bundled `leanchecker`. `review_pending` statements cannot receive proof submissions. Target #61 is currently the first formalization assignment; no biological target is active for Lean proofs yet.

## Research task queue

The source-status queue is defined by `verification/biology/research-work-packets.mjs`, derived from the catalog and source registry, and exposed separately from the exact challenges. Each packet carries a stable `taskId`, `taskVersion`, and SHA-256 of its scope, source leads, and acceptance criteria. `research_work`, `research_work_notes`, and `research_work_submissions` are separate PostgreSQL tables; task leases, notes, and submissions are bound to that task hash. A changed packet invalidates an old lease rather than silently changing the work an agent accepted.

MCP tools support listing, claiming, heartbeating, handoffs, release, activity, and submission. The public `/research/tasks` API powers the board and target pages. Every catalog item currently has an initial source-status review packet; more specialized formalization, computation, replication, and verifier tasks are proposed through the GitHub issue form and should be added only with concrete outputs and acceptance checks. The JSON validator in `verification/biology/research-review-schema.mjs` checks fields, HTTPS references, dates, and source lead identity; GitHub Actions runs the same check on review artifacts. Human review remains responsible for source meaning, mathematical correctness, and novelty.

The exact `challenge_work` tables and their MCP tools remain limited to the nine finite model tasks. Do not merge the two lease queues: their submission formats and verification guarantees differ.

Pull requests are the public evidence and review path. CI may validate artifact shape and run trusted checkers, but never executes submitter-provided binaries or scripts. Require source citation, exact statement version, verifier output, reproducibility commands, and limitations. Human mathematical review and novelty review are merge requirements for a result marked as a discovery. Do not award exact-checker leaderboard credit for research notes or unchecked proof claims.

## Immediate curation findings

- Problem #63 is no longer open as written: the 2025 primary paper proves quartet distinguishability through canonical forms for the stated outer-labeled planar, galled, level-2 network class (Theorem 5.5(a)). Keep the supplied priority in the record for history, mark it resolved by source, and replace it with a narrower unproved extension before assigning work.
- Problem #61 is accurately tied to Conjecture 1.4 in the 2026 normal-network paper. The paper's Theorem 1.3 proves the narrower case excluding both near-sibling and near-stack reticulations; Conjecture 1.4 asks whether excluding near-sibling reticulations alone suffices.
- Problem #91 needs precise scope. A 2026 preprint gives a six-neuron counterexample to the target-free-clique conjecture; this does not settle the broader stable-support classification in the catalog.
- Problem #19 is now stated as stationary-distribution convergence to the linear-noise approximation near a stable deterministic equilibrium. Existing work proves sufficient conditions and error bounds; the catalog asks for a necessary-and-sufficient characterization.
- Problem #24 is a broad derived challenge. Existing graph criteria cover path/cycle and bidirectional-tree families, while a current identifiability database covers models only through four compartments. Keep global and generic-global identifiability distinct.
- Problem #45 needs a model-class rewrite. The linked moment-closure paper concerns neutral two-locus Wright–Fisher dynamics and states that selection/recombination generally prevent closure; it is background for, not proof of, the much broader supplied target.

Each of the ten verifier profiles has a runnable bounded-certificate checker in `verification/research/`. The `/verifiers.html` lab posts JSON to the same-origin `POST /api/research/verify` Azure Functions endpoint; the endpoint runs the same public checker source and does not store certificates or execute submitted code. `GET /api/research/verify` publishes the deployed checker version, backend routes, supported claims, checker-bundle SHA-256, and Ed25519 public key. Hosted receipts sign the checked claim, input and certificate hashes, checker bundle hash, backend ID, and scope. `npm run research:verify-receipt -- receipt.json` independently checks that signature against the checked-in public key. The private key is stored only in the Azure API setting. Public verification records belong in `research/certificates/` in a pull request, where CI reruns the repository-owned checker. The PR workflow runs positive examples and altered-certificate rejection examples for all profiles.

The bounded checker scopes are deliberately narrow: finite network deficiency, finite-state drift inequalities, rational nonidentifiability witnesses, exhaustive Boolean attractors up to 12 nodes, finite rational eigenpairs, finite absorbing chains, rooted-tree triples (without reticulations), exact interval contraction boxes, polynomial sign-change root brackets, stable supports with rational Lyapunov witnesses, and exact CTLN counterexamples up to eight vertices with full nondegeneracy checks. None proves the broad open conjectures by itself. The exact-checker MCP remains limited to the nine finite BioModels footholds. Lean is a separate proof-term backend; it is enabled per target only after its statement module and hash have been reviewed and registered.
