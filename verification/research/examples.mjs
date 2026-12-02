function publishedComparableNearSiblingPair() {
  const leafGroups = [["w1", "a", "b"], ["w2", "c", "d"], ["w3", "e", "f"], ["w4", "g", "h"]];
  const network = (internalEdges) => {
    const leafEdges = leafGroups.flatMap(([parent, ...leaves]) => leaves.map((leaf) => [parent, leaf]));
    const edges = [...internalEdges, ...leafEdges];
    return {
      nodes: [...new Set(["r", ...edges.flat()])],
      root: "r",
      edges,
      taxa: leafGroups.flatMap(([, ...leaves]) => leaves.map((leaf) => ({ node: leaf, label: leaf })))
    };
  };
  return [
    network([["r", "pVL"], ["r", "pVR"], ["pVL", "w1"], ["pVL", "v"], ["pVR", "v"], ["pVR", "pU"], ["v", "qU"], ["qU", "w2"], ["qU", "u"], ["pU", "w4"], ["pU", "u"], ["u", "w3"]]),
    network([["r", "pVp"], ["r", "pU"], ["pVp", "qV"], ["pVp", "vp"], ["pU", "vp"], ["pU", "w4"], ["vp", "pUp"], ["qV", "w1"], ["qV", "up"], ["pUp", "w3"], ["pUp", "up"], ["up", "w2"]])
  ];
}

export const examples = [
  {
    schemaVersion: 1, profileId: "crnt-dynamics", claimType: "deficiency",
    statement: "Compute the exact deficiency of the reversible two-species reaction network A ⇌ B.",
    input: { species: ["A", "B"], reactions: [{ reactants: [1, 0], products: [0, 1] }, { reactants: [0, 1], products: [1, 0] }] },
    certificate: { complexCount: 2, linkageClasses: 1, stoichiometricRank: 1, deficiency: 0 }
  },
  {
    schemaVersion: 1, profileId: "crnt-dynamics", claimType: "deficiency-zero-uniqueness-guarantee",
    statement: "Apply the deficiency-zero theorem to the reversible network A ⇌ B.",
    input: { species: ["A", "B"], reactions: [{ reactants: [1, 0], products: [0, 1] }, { reactants: [0, 1], products: [1, 0] }] },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "crnt-dynamics", claimType: "weakly-reversible-existence-guarantee",
    statement: "Apply the weakly reversible existence theorem to the reversible network A ⇌ B.",
    input: { species: ["A", "B"], reactions: [{ reactants: [1, 0], products: [0, 1] }, { reactants: [0, 1], products: [1, 0] }] },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "crnt-dynamics", claimType: "deficiency-zero-stability-guarantee",
    statement: "Apply the deficiency-zero theorem's stability conclusion to the reversible network A ⇌ B.",
    input: { species: ["A", "B"], reactions: [{ reactants: [1, 0], products: [0, 1] }, { reactants: [0, 1], products: [1, 0] }] },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "crnt-dynamics", claimType: "deficiency-zero-no-periodic-orbits",
    statement: "Apply the deficiency-zero theorem's no-periodic-orbits conclusion to the reversible network A ⇌ B.",
    input: { species: ["A", "B"], reactions: [{ reactants: [1, 0], products: [0, 1] }, { reactants: [0, 1], products: [1, 0] }] },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "finite-generator-drift",
    statement: "Check the supplied Lyapunov drift inequality outside the target state in a two-state CTMC.",
    input: { states: ["a", "b"], transitions: [{ from: "a", to: "b", rate: "1" }, { from: "b", to: "a", rate: "1" }] },
    certificate: { targetStates: ["b"], lyapunovValues: ["1", "0"], driftMargin: "1" }
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "finite-generator-stationary-distribution",
    statement: "Verify the exact stationary distribution of an irreducible two-state continuous-time reaction-chain instance.",
    input: { states: ["A", "B"], transitions: [{ from: "A", to: "B", rate: "1" }, { from: "B", to: "A", rate: "2" }] },
    certificate: { stationaryDistribution: ["2/3", "1/3"] }
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "finite-reversible-generator-spectral-gap",
    statement: "Isolate the L2 spectral gap of a finite reversible two-state CTMC by exact root counting.",
    input: { states: ["A", "B"], transitions: [{ from: "A", to: "B", rate: "1" }, { from: "B", to: "A", rate: "2" }] },
    certificate: { stationaryDistribution: ["2/3", "1/3"], gapInterval: ["2", "4"] }
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "finite-reversible-generator-spectral-gap",
    statement: "Isolate a repeated smallest-positive eigenvalue in a three-state reversible CTMC.",
    input: { states: ["A", "B", "C"], transitions: [{ from: "A", to: "B", rate: "1" }, { from: "B", to: "A", rate: "1" }, { from: "A", to: "C", rate: "1" }, { from: "C", to: "A", rate: "1" }, { from: "B", to: "C", rate: "1" }, { from: "C", to: "B", rate: "1" }] },
    certificate: { stationaryDistribution: ["1/3", "1/3", "1/3"], gapInterval: ["2", "4"] }
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "compartment-model-7-generator-row",
    statement: "Recompute the complete exact generator row for one enzyme and one substrate under empty-budding fragmentation.",
    input: {
      compartments: [[1, 1]],
      kernel: [{ parent: [1, 1], outcomes: [{ daughter: [0, 0], probability: "1/2" }, { daughter: [1, 1], probability: "1/2" }] }]
    },
    certificate: {
      transitions: [
        { to: [[0, 0], [1, 1]], rate: "1" },
        { to: [[1, 2]], rate: "1" },
        { to: [[2, 1]], rate: "1" }
      ]
    }
  },
  {
    schemaVersion: 1, profileId: "stochastic-nonexplosion", claimType: "critical-one-catalyst-projection-row",
    statement: "Check the exact one-catalyst projected birth and binomial-fragmentation row at the critical parameter for p=1/2 and s=4.",
    input: { substrate: 4, retentionProbability: "1/2" },
    certificate: {
      criticalBirthRate: { constant: "1", logInverseRetentionCoefficient: "12" },
      fragmentationMarkRates: [
        { retained: 0, rate: "1/4" },
        { retained: 1, rate: "1" },
        { retained: 2, rate: "3/2" },
        { retained: 3, rate: "1" },
        { retained: 4, rate: "1/4" }
      ]
    }
  },
  {
    schemaVersion: 1, profileId: "identifiability-algebra", claimType: "nonidentifiability-witness",
    statement: "Exhibit two positive parameter points with the same output under the map (x,y) ↦ x+y.",
    input: { parameters: ["x", "y"], parameterDomain: "positive", outputs: [[{ coefficient: "1", exponents: [1, 0] }, { coefficient: "1", exponents: [0, 1] }]] },
    certificate: { parameterPointA: ["1", "2"], parameterPointB: ["2", "1"] }
  },
  {
    schemaVersion: 1, profileId: "identifiability-algebra", claimType: "mammillary-unidentifiability-finite-witness",
    statement: "Verify one positive n=5 leak-free mammillary coefficient-map fiber pair where every parameter named in Conjecture 3.18 changes.",
    input: { model: "leak-free-bidirected-mammillary", compartmentCount: 5, centerCompartment: 1, inputCompartment: 2, outputCompartment: 3, leaks: [] },
    certificate: {
      pointA: { a: ["1", "2", "3", "4"], b: ["1", "1", "1", "1"] },
      pointB: {
        a: ["395990100/392960599", "201/100", "3", "4"],
        b: ["8800898220654314042362639075/9088862561627494571437837311", "392960599/395990100", "78592119800/77506278003", "29472044925/29249325863"]
      }
    }
  },
  {
    schemaVersion: 1, profileId: "identifiability-algebra", claimType: "linear-realization-similarity-witness",
    statement: "Verify exact input-output equivalence of two finite linear systems under a supplied invertible state transformation.",
    input: {
      systems: [
        { A: [["-1", "0"], ["0", "-2"]], B: [["1"], ["0"]], C: [["1", "1"]], D: [["0"]] },
        { A: [["-1", "0"], ["0", "-2"]], B: [["2"], ["0"]], C: [["1/2", "1"]], D: [["0"]] }
      ]
    },
    certificate: { stateTransform: [["2", "0"], ["0", "1"]] }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-attractors",
    statement: "Enumerate all asynchronous attractors of two Boolean nodes where node 0 toggles and node 1 holds.",
    input: { nodes: ["x", "y"], truthTables: ["1010", "0011"], updateSemantics: "asynchronous" },
    certificate: { attractors: [["00", "01"], ["10", "11"]] }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-signed-async-attractors",
    statement: "For bio-open-035, verify the finite asynchronous attractor and simple-cycle result for a one-node negative-feedback Boolean network.",
    input: {
      nodes: ["x"], edges: [["x", "x", "negative"]], ruleClass: "essential-signed-monotone",
      truthTables: ["10"], updateSemantics: "asynchronous"
    },
    certificate: {
      attractors: [["0", "1"]], maxSimpleCycleLengthsByAttractor: [2],
      cyclicAttractorCount: 1, maximumSimpleCycleLength: 2
    }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-realization-witness",
    statement: "Verify that a two-node Boolean network realizes this complete asynchronous transition graph under a one-input-per-node limit.",
    input: {
      nodes: ["x", "y"], nodeBudget: 2, maxIndegree: 1, updateSemantics: "asynchronous", fixedPointConvention: "self-loop",
      targetEdges: [["00", "00"], ["01", "11"], ["10", "00"], ["11", "11"]]
    },
    certificate: { truthTables: ["0101", "0101"] }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-update-schedule-attractor-comparison",
    statement: "Compare synchronous and single-node asynchronous attractors for the supplied two-node XNOR network.",
    input: {
      nodes: ["x", "y"], truthTables: ["1001", "1001"],
      truthTableIndexing: "binary-state-number-node-0-least-significant", fixedPointConvention: "self-loop"
    },
    certificate: {
      asynchronousAttractors: [["00", "01", "10"], ["11"]],
      synchronousAttractors: [["11"]],
      sameAttractorStateSet: false,
      sharedFixedPoints: ["11"],
      sharedCyclicAttractors: []
    }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-node-deletion-attractor-comparison",
    statement: "Compare the asynchronous attractors before and after deleting x, using the stated projection onto y.",
    input: {
      nodes: ["x", "y"], removedNode: "x", truthTables: ["1001", "1001"], reducedTruthTables: ["01"],
      updateSemantics: "asynchronous", fixedPointConvention: "self-loop",
      truthTableIndexing: "binary-state-number-node-0-least-significant"
    },
    certificate: {
      originalAttractors: [["00", "01", "10"], ["11"]],
      projectedOriginalAttractors: [["0", "1"], ["1"]],
      reducedAttractors: [["0"], ["1"]],
      projectionIsBijection: false
    }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-signed-architecture-fixed-point-extrema",
    statement: "Find the exact maximum number of fixed points over all essential positive-monotone rules on this two-node mutual-activation architecture.",
    input: { nodes: ["x", "y"], ruleClass: "essential-signed-monotone", edges: [["x", "y", "positive"], ["y", "x", "positive"]] },
    certificate: { candidateNetworkCount: 1, maxFixedPoints: 2, witnessTruthTables: ["0011", "0101"] }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-uniform-motif-avoidance-probability",
    statement: "Compute the exact motif-avoidance probability for the uniform ensemble of all two-node Boolean networks.",
    input: { nodes: ["x", "y"], ensemble: "uniform-independent-truth-tables", updateSemantics: "asynchronous", fixedPointConvention: "self-loop" },
    certificate: { networkCount: 256, networksWithMotifAvoidance: 4, probabilityFraction: "4/256" }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "finite-intervention-observational-equivalence",
    statement: "Compare observed terminal-attractor data under two knockout experiments for these finite asynchronous networks.",
    input: {
      nodes: ["x", "y"], networkATruthTables: ["0000", "0011"], networkBTruthTables: ["0011", "0011"],
      observedNodes: ["y"], updateSemantics: "asynchronous", fixedPointConvention: "self-loop",
      truthTableIndexing: "binary-state-number-node-0-least-significant",
      experiments: [
        { name: "x-off", interventions: [{ node: "x", value: 0 }] },
        { name: "x-on", interventions: [{ node: "x", value: 1 }] }
      ]
    },
    certificate: {
      experimentResults: [
        { name: "x-off", responseA: [["0"], ["1"]], responseB: [["0"], ["1"]], equivalent: true },
        { name: "x-on", responseA: [["0"], ["1"]], responseB: [["0"], ["1"]], equivalent: true }
      ],
      allExperimentsEquivalent: true
    }
  },
  {
    schemaVersion: 1, profileId: "boolean-attractors", claimType: "motif-avoidant-attractors",
    statement: "Exhaustively identify motif-avoidant attractors for the supplied two-node asynchronous Boolean network.",
    input: { nodes: ["A", "B"], truthTables: ["1001", "1001"], updateSemantics: "asynchronous" },
    certificate: {
      attractors: [["00", "01", "10"], ["11"]],
      minimalTrapSpaces: ["11"],
      motifAvoidantAttractors: [["00", "01", "10"]]
    }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "positive-eigenpair",
    statement: "Verify a strictly positive eigenvector of the supplied scalar rational operator.",
    input: { matrix: [["3", "0"], ["0", "3"]] },
    certificate: { eigenvalue: "3", eigenvector: ["1", "1"] }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "eigenpair",
    statement: "Verify an exact eigenpair of the supplied one-dimensional rational operator.",
    input: { matrix: [["-2"]] },
    certificate: { eigenvalue: "-2", eigenvector: ["3"] }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-mixed-operator-derivative",
    statement: "Check the pointwise Perron spectral-radius derivative for one two-state mixed-operator instance.",
    input: {
      operatorA: [["1/2", "1/2"], ["1/2", "1/2"]],
      operatorB: [["3/4", "1/4"], ["1/4", "3/4"]],
      fitnessWeights: ["2", "1"],
      intensity: "0"
    },
    certificate: { derivativeSign: "positive" }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-mixed-operator-derivative",
    statement: "Check a negative pointwise Perron spectral-radius derivative for one two-state mixed-operator instance.",
    input: {
      operatorA: [["3/4", "1/4"], ["1/4", "3/4"]],
      operatorB: [["1/2", "1/2"], ["1/2", "1/2"]],
      fitnessWeights: ["2", "1"],
      intensity: "0"
    },
    certificate: { derivativeSign: "negative" }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-mixed-operator-derivative",
    statement: "Check a zero pointwise Perron spectral-radius derivative when the two supplied operators are equal.",
    input: {
      operatorA: [["1/2", "1/2"], ["1/2", "1/2"]],
      operatorB: [["1/2", "1/2"], ["1/2", "1/2"]],
      fitnessWeights: ["2", "1"],
      intensity: "1/2"
    },
    certificate: { derivativeSign: "zero" }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-polynomial-generator-moment-closure",
    statement: "Verify closure of the first three monomial moments for one supplied one-locus Wright–Fisher generator with symmetric mutation.",
    input: {
      variables: ["x"],
      drift: [[{ exponents: [0], coefficient: "1" }, { exponents: [1], coefficient: "-2" }]],
      diffusion: [{ i: 0, j: 0, terms: [{ exponents: [1], coefficient: "1" }, { exponents: [2], coefficient: "-1" }] }],
      basis: [[0], [1], [2]]
    },
    certificate: {
      images: [
        { terms: [] },
        { terms: [{ exponents: [0], coefficient: "1" }, { exponents: [1], coefficient: "-2" }] },
        { terms: [{ exponents: [1], coefficient: "3" }, { exponents: [2], coefficient: "-5" }] }
      ]
    }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-wright-fisher-hitting-time-comparison",
    statement: "Compare exact expected times for three supplied transmission operators to produce a globally fittest genotype.",
    input: {
      genotypes: ["A", "B"], fitnesses: ["1", "2"], populationSize: 2, initialPopulation: [2, 0],
      operators: [
        { name: "no-mutation", transmissionMatrix: [["1", "0"], ["0", "1"]] },
        { name: "symmetric-mutation", transmissionMatrix: [["1/2", "1/2"], ["1/2", "1/2"]] },
        { name: "always-B", transmissionMatrix: [["0", "0"], ["1", "1"]] }
      ]
    },
    certificate: {
      expectedHittingTimes: [
        { operator: "no-mutation", expectedSteps: null },
        { operator: "symmetric-mutation", expectedSteps: "4/3" },
        { operator: "always-B", expectedSteps: "1" }
      ],
      bestOperators: ["always-B"]
    }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-wright-fisher-spectrum-comparison",
    statement: "Compare the exact spectra of a two-genotype deterministic operator and its finite Wright-Fisher chain.",
    input: { genotypes: ["A", "B"], fitnesses: ["1", "2"], populationSize: 2, transmissionMatrix: [["1/2", "1/2"], ["1/2", "1/2"]] },
    certificate: { operatorCharacteristicPolynomial: ["1", "-3/2", "0"], populationCharacteristicPolynomial: ["1", "-1", "0", "0"] }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-adaptive-walk-accessibility",
    statement: "Compute path accessibility and the exact random-start optimum hit probability under uniform choice among improving mutations.",
    input: {
      genotypes: ["000", "001", "010", "011", "100", "101", "110", "111"],
      fitnesses: ["8", "3", "4", "7", "7", "9", "8", "10"]
    },
    certificate: {
      accessibleGenotypes: ["001", "010", "011", "100", "101", "110", "111"],
      accessibilityFraction: "7/8",
      meanUniformImprovingWalkHitProbability: "3/4",
      perGenotypeUniformHitProbabilities: ["0", "2/3", "2/3", "1", "2/3", "1", "1", "1"]
    }
  },
  {
    schemaVersion: 1, profileId: "evolution-operators", claimType: "finite-binary-landscape-epistasis-peak-bound",
    statement: "Count peaks and reciprocal sign-epistatic pairs and check the corrected bound on a two-locus landscape.",
    input: { genotypes: ["00", "01", "10", "11"], fitnesses: ["3", "1", "1", "2"] },
    certificate: {
      localPeakCount: 2,
      reciprocalSignInteractionCount: 1,
      maxEpistasisOrder: 2,
      mobiusCoefficients: ["3", "-2", "-2", "3"]
    }
  },
  {
    schemaVersion: 1, profileId: "evolutionary-graphs", claimType: "finite-fixation-chain",
    statement: "Compute fixation probability and expected absorption time for each state in the supplied three-state chain.",
    input: { states: ["fix", "transient", "ext"], transitionMatrix: [["1", "0", "0"], ["1/2", "0", "1/2"], ["0", "0", "1"]], fixationStates: ["fix"], extinctionStates: ["ext"] },
    certificate: { fixationProbabilities: ["1", "1/2", "0"], expectedAbsorptionSteps: ["0", "1", "0"] }
  },
  {
    schemaVersion: 1, profileId: "evolutionary-graphs", claimType: "finite-fixation-conditional-time",
    statement: "Compute exact fixation probability, absorption time, and conditional fixation time for a three-state chain.",
    input: { states: ["fix", "transient", "ext"], transitionMatrix: [["1", "0", "0"], ["1/2", "0", "1/2"], ["0", "0", "1"]], fixationStates: ["fix"], extinctionStates: ["ext"] },
    certificate: { fixationProbabilities: ["1", "1/2", "0"], expectedAbsorptionSteps: ["0", "1", "0"], expectedConditionalFixationSteps: ["0", "1", null] }
  },
  {
    schemaVersion: 1, profileId: "evolutionary-graphs", claimType: "finite-stationary-distribution",
    statement: "Verify the exact stationary distribution of a finite irreducible mutation-selection chain.",
    input: { states: ["A", "B"], transitionMatrix: [["3/4", "1/4"], ["1/2", "1/2"]] },
    certificate: { stationaryDistribution: ["2/3", "1/3"] }
  },
  {
    schemaVersion: 1, profileId: "evolutionary-graphs", claimType: "finite-uniform-single-mutant-fixation-curve-equivalence",
    statement: "Show that the directed 3-cycle and complete directed graph have the same exact uniform-single-mutant Birth-death fixation curve, despite not being isomorphic.",
    input: {
      updateRule: "birth-death", mutantFitness: "r", residentFitness: "1", initialization: "uniform-single-mutant",
      graphs: [
        { id: "directed-3-cycle", replacementMatrix: [["0", "1", "0"], ["0", "0", "1"], ["1", "0", "0"]] },
        { id: "complete-directed-3", replacementMatrix: [["0", "1/2", "1/2"], ["1/2", "0", "1/2"], ["1/2", "1/2", "0"]] }
      ]
    },
    certificate: {
      fixationFunctions: ["directed-3-cycle", "complete-directed-3"].map((graphId) => ({
        graphId,
        stateProbabilities: [
          { stateMask: 1, numerator: ["0", "0", "1"], denominator: ["1", "1", "1"] },
          { stateMask: 2, numerator: ["0", "0", "1"], denominator: ["1", "1", "1"] },
          { stateMask: 3, numerator: ["0", "1", "1"], denominator: ["1", "1", "1"] },
          { stateMask: 4, numerator: ["0", "0", "1"], denominator: ["1", "1", "1"] },
          { stateMask: 5, numerator: ["0", "1", "1"], denominator: ["1", "1", "1"] },
          { stateMask: 6, numerator: ["0", "1", "1"], denominator: ["1", "1", "1"] }
        ]
      }))
    }
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "rooted-tree-triples",
    statement: "Recompute the rooted triple displayed by the rooted tree ((a,b),c).",
    input: { nodes: ["r", "ab", "a", "b", "c"], root: "r", edges: [["r", "ab"], ["r", "c"], ["ab", "a"], ["ab", "b"]], taxa: [{ node: "a", label: "a" }, { node: "b", label: "b" }, { node: "c", label: "c" }] },
    certificate: { displayedTriples: ["a&b|c"] }
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "binary-normal-network-triples",
    statement: "Recompute every rooted triple displayed by this finite binary normal network satisfying the no-near-sibling condition.",
    input: { nodes: ["r", "a", "b", "u", "x", "y", "z"], root: "r", edges: [["r", "a"], ["r", "b"], ["a", "x"], ["a", "u"], ["b", "y"], ["b", "u"], ["u", "z"]], taxa: [{ node: "x", label: "x" }, { node: "y", label: "y" }, { node: "z", label: "z" }] },
    certificate: { displayedTriples: ["x&z|y", "y&z|x"] }
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "comparable-near-sibling-counterexample",
    statement: "Check the published pair of normal networks with comparable near-sibling reticulations, identical rooted triples, and different graph structure.",
    input: { networks: publishedComparableNearSiblingPair() },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "circular-split-decomposition",
    statement: "Verify an exact circular-split decomposition of the supplied four-taxon rational distance matrix.",
    input: { taxa: ["a", "b", "c", "d"], distances: [["0", "2", "4", "4"], ["2", "0", "4", "4"], ["4", "4", "0", "2"], ["4", "4", "2", "0"]] },
    certificate: { cyclicOrder: ["a", "b", "c", "d"], splits: [{ side: ["a"], weight: "1" }, { side: ["b"], weight: "1" }, { side: ["c"], weight: "1" }, { side: ["d"], weight: "1" }, { side: ["a", "b"], weight: "2" }] }
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "nanuq-plus-sunlet-distance-matrix",
    statement: "Recompute the exact four-parameter quartet-distance matrix for a five-taxon level-1 sunlet.",
    input: { cyclicOrder: ["x1-hybrid", "x2", "x3", "x4", "x5"], rho: { c: "1", s: "2", a: "3", o: "4" } },
    certificate: { distances: [["0", "24", "28", "28", "24"], ["24", "0", "20", "24", "26"], ["28", "20", "0", "22", "24"], ["28", "24", "22", "0", "20"], ["24", "26", "24", "20", "0"]] }
  },
  {
    schemaVersion: 1, profileId: "phylogenetic-networks", claimType: "level-k-based-finite-recognition",
    statement: "Compute the exact minimum support-network level for the published two-taxon rooted almost-binary network.",
    input: {
      nodes: ["r", "a", "b", "c", "d", "e", "f", "x1", "x2"], root: "r",
      edges: [["r", "a"], ["r", "c"], ["a", "b"], ["a", "d"], ["b", "c"], ["b", "e"], ["c", "f"], ["d", "e"], ["d", "x2"], ["e", "f"], ["f", "x1"]],
      taxa: [{ node: "x1", label: "1" }, { node: "x2", label: "2" }], k: 0
    },
    certificate: {
      baseLevel: 1, levelKBased: false,
      supportEdges: [["r", "a"], ["r", "c"], ["a", "b"], ["a", "d"], ["b", "e"], ["c", "f"], ["d", "x2"], ["e", "f"], ["f", "x1"]]
    }
  },
  {
    schemaVersion: 1, profileId: "discrete-ecology", claimType: "box-contraction",
    statement: "Verify that the constant recurrence x ↦ 1/2 contracts the invariant interval [0,1].",
    input: { variables: ["x"], map: [[{ coefficient: "1/2", exponents: [0] }]], box: [["0", "1"]] },
    certificate: {}
  },
  {
    schemaVersion: 1, profileId: "discrete-ecology", claimType: "ricker-period-one-local-stability",
    statement: "Verify the exact local stability premise at one p=1 fixed point of the single-species evolutionary Ricker map.",
    input: { alpha: "1/2", sigmaSquared: "1/2", c0: "3/8", c1: "1/2", fixedPoint: { x: "1", u: "-1/2" } },
    certificate: {
      jacobian: [["5/8", "1/2"], ["-1/4", "1/2"]],
      schurMargins: ["5/16", "41/16", "9/16"],
      locallyAsymptoticallyStable: true
    }
  },
  {
    schemaVersion: 1, profileId: "discrete-ecology", claimType: "ricker-period-one-local-stability",
    statement: "Verify one p=1 local-stability instance with autonomous growth rate alpha greater than one.",
    input: { alpha: "3/2", sigmaSquared: "1/2", c0: "1", c1: "1", fixedPoint: { x: "1", u: "-1" } },
    certificate: {
      jacobian: [["0", "1"], ["-1/2", "1/2"]],
      schurMargins: ["1", "2", "1/2"],
      locallyAsymptoticallyStable: true
    }
  },
  {
    schemaVersion: 1, profileId: "discrete-ecology", claimType: "ricker-neimark-sacker-linear-candidate",
    statement: "Check one exact autonomous fixed point whose linearization has complex unit-modulus multipliers in the evolutionary Ricker model.",
    input: { alpha: "23/27", sigmaSquared: "1/2", c0: "19/90", c1: "1", fixedPoint: { x: "10/9", u: "-10/9" } },
    certificate: {
      jacobian: [["62/81", "100/81"], ["-1/2", "1/2"]],
      trace: "205/162",
      determinant: "1",
      complexUnitMultipliers: true
    }
  },
  {
    schemaVersion: 1, profileId: "discrete-ecology", claimType: "classical-ricker-period-one-local-stability",
    statement: "For bio-open-076, verify one autonomous two-species classical Ricker interior equilibrium and its exact local-stability conditions.",
    input: {
      alpha: ["1", "1"],
      competition: [["3/2", "1/2"], ["1/2", "3/2"]],
      equilibrium: ["1/2", "1/2"]
    },
    certificate: {
      jacobian: [["1/4", "-1/4"], ["-1/4", "1/4"]],
      stabilityMargins: ["1/2", "3/2", "1"],
      locallyAsymptoticallyStable: true
    }
  },
  {
    schemaVersion: 1, profileId: "spatial-dynamics", claimType: "polynomial-root-bracket",
    statement: "Certify a real root of the supplied discretized dispersion polynomial in [1,2].",
    input: { coefficients: ["-2", "0", "1"] },
    certificate: { rootInterval: ["1", "2"] }
  },
  {
    schemaVersion: 1, profileId: "threshold-linear-networks", claimType: "stable-support",
    statement: "Verify the stable one-neuron equilibrium of the supplied threshold-linear system.",
    input: { weights: [["0"]], thresholds: ["1"] },
    certificate: { support: [0], lyapunovMatrix: [["1"]] }
  },
  {
    schemaVersion: 1, profileId: "threshold-linear-networks", claimType: "target-free-clique-counterexample",
    statement: "Verify an exact six-neuron nondegenerate CTLN with a stable nonclique full-support equilibrium.",
    input: {
      nonedgeMatrix: [
        [0, 0, 0, 0, 1, 1], [0, 0, 0, 0, 0, 1], [0, 0, 0, 0, 0, 1],
        [1, 1, 0, 0, 1, 0], [0, 0, 1, 1, 0, 0], [0, 0, 0, 1, 1, 0]
      ],
      epsilon: "1/100", delta: "29/2500", threshold: "1"
    },
    certificate: { support: [0, 1, 2, 3, 4, 5] }
  }
];
