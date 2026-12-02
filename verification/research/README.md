# Research certificate checkers

The checker accepts JSON data only. It never imports a submitter's program, invokes a shell, reaches the network, or trusts a claimed result. The same checked-in source runs in the hosted Azure Functions endpoint, the Node CLI, and GitHub Actions.

## Run a certificate

```sh
npm run research:check-verifiers
npm run research:verify -- path/to/certificate.json
npm run research:verify-receipt -- path/to/receipt.json
```

The outer envelope has this shape:

```json
{
  "schemaVersion": 1,
  "profileId": "crnt-dynamics",
  "claimType": "deficiency",
  "statement": "Compute the exact deficiency of the supplied finite reaction network.",
  "input": {},
  "certificate": {}
}
```

The complete valid examples for each implemented claim type are in `data/research-verifier-examples.json`. Their input shapes are executable examples rather than prose schemas; generated capabilities in `data/research-verifier-capabilities.json` list supported claim types and checker version.

## Claim scope

| Profile | Checked claim | Hard limit |
| --- | --- | --- |
| `crnt-dynamics` | Exact complex count, linkage classes, stoichiometric rank, and deficiency | No equilibrium or stability theorem |
| `stochastic-nonexplosion` | Exact generator drift, stationary-distribution, and reversible finite-chain spectral-gap checks; pinned finite generator-row checks | Finite-state data only; no infinite-state nonexplosion result, reaction-network product-form classification, network-family spectral bound, or asymptotic convergence claim |
| `identifiability-algebra` | Two distinct rational points with equal sparse-polynomial outputs; exact similarity witnesses between continuous-time linear state-space models | Concrete finite witnesses only; the linear checker is limited to 8 states and does not establish minimality, classify nonlinear realizations, or construct a complete invariant |
| `boolean-attractors` | All closed SCCs of the asynchronous or synchronous state graph; finite schedule, deletion-projection, and intervention-observation comparisons; exact finite realization witnesses; exhaustive fixed-point maxima for a supplied signed architecture; sign-consistent asynchronous attractor/SCC and simple-cycle checks; exact motif-avoidance probabilities for tiny uniform ensembles | At most 12 nodes for attractors/schedule comparisons, 8 for reduction/intervention/realization, 5 nodes/indegree 3/50,000 candidates for fixed-point maxima, 4 nodes for signed asynchronous cycle checks, and 2 nodes for uniform ensemble probabilities; these checks do not classify general network families or model biological distributions |
| `evolution-operators` | Exact rational eigenpairs; one pointwise derivative sign for a 2×2 mixed transmission operator; exact closure of a finite monomial basis under a supplied rational polynomial differential operator; finite Wright–Fisher spectra and hitting times; adaptive-walk accessibility and hit probabilities; binary peak counts, reciprocal sign epistasis, and Möbius interaction order | The mixed-operator checker covers one rational intensity and one 2×2 instance; it proves no interval monotonicity or two-intensity product result. The moment-closure checker is limited to 6 variables and a 32-monomial basis, trusts the submitted operator, and proves no Wright–Fisher model derivation or general selected-multilocus closure theorem. Landscape checkers are limited to complete spaces of 256 genotypes (accessibility) or 8 binary loci (peak/epistasis); all such checks establish no asymptotic or general classification |
| `evolutionary-graphs` | Exact fixation probability and absorption time; conditional-on-fixation mean time; or unique stationary distribution for a finite rational chain | At most 32 states; no graph-family limit. The submitter supplies the transition matrix, so the checker does not validate how it was derived from a graph or mutation-selection model. |
| `phylogenetic-networks` | Rooted-triple checks, finite counterexample pairs, circular split decompositions, exact NANUQ+ four-parameter distances for unrooted level-1 sunlets, and exhaustive minimum-level support-network recognition | Existing network checks have their documented size limits; sunlets are limited to 64 leaves. The new level-k-based checker exhausts every nonempty spanning edge subset for rooted almost-binary networks with at most 20 vertices and 20 edges. These finite checks do not compute level-2 NANUQ+ distances, establish a structural characterization, or prove a general complexity result. |
| `discrete-ecology` | Invariant rational box and strict sup-norm contraction for a polynomial map; exact p=1 fixed-point/local-stability checks and a rational Neimark–Sacker linear candidate for the single-species evolutionary Ricker map; exact autonomous p=1 equilibrium/local-stability check for classical Ricker models with at most 2 species | Polynomial claims cover only the supplied recurrence and box; Ricker checks use one rational instance. The classical Ricker check proves only local stability of the supplied equilibrium. The bifurcation candidate omits transversality, nonresonance, and the first Lyapunov coefficient; none prove global attraction or classify periodic forcing |
| `spatial-dynamics` | A root bracket proved by exact endpoint signs for a rational polynomial | No PDE or continuation claim |
| `threshold-linear-networks` | Exact equilibrium support and Lyapunov stability certificate; for CTLN counterexamples, reconstructs the network from its graph and parameters and checks legality plus nondegeneracy for every vertex subset | One supplied finite system; the target-free-clique counterexample checker is limited to 8 vertices and proves no general support classification |

All rational inputs must be JSON integers or quoted fractions such as `"-7/12"`. JSON floating-point values are rejected. Per-input structural limits are enforced before expensive loops or matrix operations.

## Public record workflow

The verifier lab sends JSON to `POST /api/research/verify` on the same domain. The endpoint runs the repository-owned checker and returns an Ed25519-signed receipt with SHA-256 hashes, checker bundle hash, and exact checked scope. The public signing key is in `data/research-verifier-key.json` and is also served by the API. Verify a downloaded receipt independently with `npm run research:verify-receipt -- receipt.json`. The signature attests that this verifier deployment accepted the bounded certificate; it does not establish discovery or authorship. Anyone can reproduce the result with `npm run research:verify -- certificate.json`; submit an unchanged JSON envelope under `research/certificates/` in a GitHub pull request for a durable CI record. The checked claim and explicit scope are the acceptance boundary; neither the envelope's prose nor a green check converts a bounded result into a theorem about a broader class.

The API also serves `GET /api/research/verify`, which reports its version, supported claim types, checker bundle hash, and Ed25519 public key. Certificate bodies are limited to 128 KB and are never stored by the endpoint. Its private signing key is stored only in the Azure Static Web Apps API setting and must match the checked-in public key.
