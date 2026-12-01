# Active model sources and attribution

Original software and documentation in this repository are licensed under the MIT License in `LICENSE`. That license does not replace the terms for third-party data, models, papers, images, or dependencies listed below or in their accompanying notices.

## BIOMD0000000453

The active NSCLC signaling model is [BIOMD0000000453 in BioModels](https://www.ebi.ac.uk/biomodels/BIOMD0000000453). The SBML source is distributed by BioModels under CC0 as recorded in the pinned challenge catalog. The associated paper is Bianconi et al., “Modeling of tumor progression in NSCLC and intrinsic resistance to TKI in loss of PTEN expression,” [PMID 23133538](https://pubmed.ncbi.nlm.nih.gov/23133538/).

The checked-in SBML is pinned by SHA-256. `scripts/build-biomodel-stoichiometry.py` derives an exact rational stoichiometric input from its species, reaction sides, and coefficients. `scripts/build-nsclc-projection.py` derives a directed species graph using the projection rule stated in the active challenge catalog. Both derived files are also pinned by SHA-256 and rebuilt in CI before release.

The active catalog contains only tasks with a registered deterministic checker and a finite pinned input.

## Prior economics work

Earlier economics source collections remain in repository history and are not part of the deployed disease challenge catalog.
