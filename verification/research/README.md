# Research certificate checkers

The checker accepts JSON data only. It never imports a submitter's program, invokes a shell, reaches the network, or trusts a claimed result. The same source runs on the verifier lab page and in the Node CLI.

## Run a certificate

```sh
npm run research:check-verifiers
npm run research:verify -- path/to/certificate.json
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

The complete valid examples for the ten implemented claim types are in `data/research-verifier-examples.json`. Their input shapes are executable examples rather than prose schemas; generated capabilities in `data/research-verifier-capabilities.json` list supported claim types and checker version.

## Claim scope

| Profile | Checked claim | Hard limit |
| --- | --- | --- |
| `crnt-dynamics` | Exact complex count, linkage classes, stoichiometric rank, and deficiency | No equilibrium or stability theorem |
| `stochastic-nonexplosion` | Exact generator drift for every listed state outside a target set | Finite-state data only; no infinite-state nonexplosion conclusion |
| `identifiability-algebra` | Two distinct rational points with equal sparse-polynomial outputs | Concrete noninjectivity only; no generic/local classification |
| `boolean-attractors` | All closed SCCs of the asynchronous or synchronous state graph | At most 12 nodes and the supplied truth tables only |
| `evolution-operators` | Exact rational eigenpair, optionally a positive eigenvector | Finite matrix only |
| `evolutionary-graphs` | Exact fixation probability and absorption time for a finite absorbing chain | At most 32 states; no graph-family limit |
| `phylogenetic-networks` | All rooted triples in a labeled rooted tree | Tree input only; no reticulations or network axioms |
| `discrete-ecology` | Invariant rational box and strict sup-norm contraction for a polynomial map | Supplied recurrence and box only |
| `spatial-dynamics` | A root bracket proved by exact endpoint signs for a rational polynomial | No PDE or continuation claim |
| `threshold-linear-networks` | Exact equilibrium support and Hurwitz certificate from a rational Lyapunov matrix | Supplied finite threshold-linear system only |

All rational inputs must be JSON integers or quoted fractions such as `"-7/12"`. JSON floating-point values are rejected. Per-input structural limits are enforced before expensive loops or matrix operations.

## Public record workflow

Browser receipts contain SHA-256 hashes of the exact claim statement, input, and certificate. They are unsigned and are not evidence on their own. Submit an unchanged JSON envelope under `research/certificates/` in a GitHub pull request. `Verify submitted research certificates` reruns the repository checker and records the result in GitHub Actions. The checked claim and explicit scope are the acceptance boundary; neither the envelope's prose nor a green check converts a bounded result into a theorem about a broader class.
