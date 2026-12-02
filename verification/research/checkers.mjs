import {
  abs, add, cmp, determinant, div, eq, iadd, imul, ineg, interval, ipow,
  isPositiveDefinite, isub, matrixRank, mul, neg, q, q0, q1, qmatrix,
  qstr, qsum, solveLinear, sub
} from "./rational.mjs";

export const VERIFIER_VERSION = "1.28.0";
export const MAX_CERTIFICATE_BYTES = 128_000;
const MAX_DIM = 32;

const fail = (message) => { throw new Error(message); };
const need = (condition, message) => { if (!condition) fail(message); };
const uniqueStrings = (xs, label) => {
  need(Array.isArray(xs) && xs.length > 0 && xs.every((x) => typeof x === "string" && x.length > 0), `${label} must be a nonempty string array.`);
  need(new Set(xs).size === xs.length, `${label} must not contain duplicates.`);
};
const vector = (xs, size, label) => {
  need(Array.isArray(xs) && xs.length === size, `${label} must have ${size} entries.`);
  return xs.map(q);
};
const maxSize = (value, max, label) => need(Array.isArray(value) && value.length > 0 && value.length <= max, `${label} must contain 1–${max} entries.`);
const sameVector = (a, b) => a.length === b.length && a.every((x, i) => eq(x, b[i]));
const isZero = (x) => x.n === 0n;

function verifyCrnt(input, cert, envelope) {
  uniqueStrings(input.species, "species");
  need(input.species.length <= MAX_DIM, `species is limited to ${MAX_DIM}.`);
  maxSize(input.reactions, 128, "reactions");
  const speciesIndex = new Map(input.species.map((name, i) => [name, i]));
  const complexes = new Map();
  const parent = new Map();
  const find = (x) => { if (parent.get(x) !== x) parent.set(x, find(parent.get(x))); return parent.get(x); };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
  const matrix = input.species.map(() => []);
  for (const [j, reaction] of input.reactions.entries()) {
    const sides = [reaction?.reactants, reaction?.products];
    need(sides.every((side) => Array.isArray(side) && side.length === input.species.length), `Reaction ${j} must have reactants and products vectors matching species.`);
    const parsed = sides.map((side) => side.map((n) => {
      need(Number.isSafeInteger(n) && n >= 0 && n <= 100, `Reaction ${j} stoichiometries must be integers from 0 to 100.`);
      return n;
    }));
    const keys = parsed.map((side) => side.join(","));
    for (let i = 0; i < 2; i += 1) { complexes.set(keys[i], parsed[i]); if (!parent.has(keys[i])) parent.set(keys[i], keys[i]); }
    union(keys[0], keys[1]);
    for (let i = 0; i < input.species.length; i += 1) matrix[i][j] = q(parsed[1][i] - parsed[0][i]);
  }
  const rank = matrixRank(matrix);
  const linkageClasses = new Set([...complexes.keys()].map(find)).size;
  const deficiency = complexes.size - linkageClasses - rank;
  need(deficiency >= 0, "Computed deficiency is negative; reaction input is malformed.");
  const deficiencyZeroClaims = new Set([
    "deficiency-zero-uniqueness-guarantee",
    "deficiency-zero-stability-guarantee",
    "deficiency-zero-no-periodic-orbits"
  ]);
  if (envelope?.claimType === "weakly-reversible-existence-guarantee" || deficiencyZeroClaims.has(envelope?.claimType)) {
    const complexIds = new Map([...complexes.keys()].map((key, index) => [key, index]));
    const adjacency = [...complexIds.keys()].map(() => []);
    const reactions = input.reactions.map((reaction) => [
      reaction.reactants.join(","),
      reaction.products.join(",")
    ]);
    for (const [from, to] of reactions) adjacency[complexIds.get(from)].push(complexIds.get(to));
    const components = stronglyConnectedComponents(adjacency);
    const componentOf = new Map(components.flatMap((component, index) => component.map((vertex) => [vertex, index])));
    const weaklyReversible = reactions.every(([from, to]) => componentOf.get(complexIds.get(from)) === componentOf.get(complexIds.get(to)));
    need(weaklyReversible, "The cited weak-reversibility theorem does not apply: the supplied network is not weakly reversible.");
    if (deficiencyZeroClaims.has(envelope.claimType)) need(deficiency === 0, `The deficiency-zero theorem does not apply: computed deficiency is ${deficiency}.`);
    let checkedClaim;
    if (envelope.claimType === "weakly-reversible-existence-guarantee") {
      checkedClaim = `The supplied finite reaction network is weakly reversible; Boros's existence theorem guarantees at least one positive steady state in every nonempty positive stoichiometric compatibility class for every positive mass-action rate assignment.`;
    } else if (envelope.claimType === "deficiency-zero-stability-guarantee") {
      checkedClaim = `The supplied finite reaction network is weakly reversible and has deficiency zero (n=${complexes.size}, l=${linkageClasses}, s=${rank}); the deficiency-zero theorem guarantees a unique positive equilibrium in every positive stoichiometric compatibility class, asymptotically stable relative to its class, for every choice of positive mass-action rate constants.`;
    } else if (envelope.claimType === "deficiency-zero-no-periodic-orbits") {
      checkedClaim = `The supplied finite reaction network is weakly reversible and has deficiency zero (n=${complexes.size}, l=${linkageClasses}, s=${rank}); the deficiency-zero theorem excludes nontrivial sustained periodic solutions in the positive orthant for every choice of positive mass-action rate constants.`;
    } else {
      checkedClaim = `The supplied finite reaction network is weakly reversible and has deficiency zero (n=${complexes.size}, l=${linkageClasses}, s=${rank}); the classical deficiency-zero theorem therefore guarantees one positive equilibrium in every positive stoichiometric compatibility class for every choice of positive mass-action rate constants.`;
    }
    return {
      checkedClaim,
      scope: "This recomputes the supplied network's structural hypotheses and applies an established mathematical result. It does not prove that result, establish that its structural criterion is necessary for the target property, or certify a model's biological relevance."
    };
  }
  need(cert?.complexCount === complexes.size && cert?.linkageClasses === linkageClasses && cert?.stoichiometricRank === rank && cert?.deficiency === deficiency,
    "Certificate does not match the recomputed complex count, linkage classes, rank, and deficiency.");
  return { checkedClaim: `Exact deficiency calculation for the supplied finite reaction network: δ=${deficiency} (n=${complexes.size}, l=${linkageClasses}, s=${rank}).`, scope: "This verifies the structural deficiency of the supplied finite network only; it proves no equilibrium, stability, or universal CRNT theorem." };
}

function verifyFiniteGeneratorStationaryDistribution(input, cert) {
  uniqueStrings(input.states, "states");
  const n = input.states.length;
  need(n <= 64, "Finite generator is limited to 64 states.");
  const ids = new Map(input.states.map((state, i) => [state, i]));
  need(Array.isArray(input.transitions) && input.transitions.length <= 2048, "transitions must contain at most 2,048 entries.");
  const generator = input.states.map(() => input.states.map(() => q0()));
  for (const [i, edge] of input.transitions.entries()) {
    need(ids.has(edge.from) && ids.has(edge.to), `Transition ${i} references an unknown state.`);
    need(edge.from !== edge.to, `Transition ${i} is a jump transition and cannot be a self-transition.`);
    const rate = q(edge.rate);
    need(cmp(rate, q0()) >= 0, `Transition ${i} has a negative rate.`);
    const from = ids.get(edge.from);
    const to = ids.get(edge.to);
    generator[from][to] = add(generator[from][to], rate);
    generator[from][from] = sub(generator[from][from], rate);
  }
  const adjacency = generator.map((row, from) => row.flatMap((rate, to) => from !== to && cmp(rate, q0()) > 0 ? [to] : []));
  for (let start = 0; start < n; start += 1) {
    const reachable = new Set([start]);
    const pending = [start];
    while (pending.length) {
      const state = pending.pop();
      for (const next of adjacency[state]) if (!reachable.has(next)) { reachable.add(next); pending.push(next); }
    }
    need(reachable.size === n, "The supplied finite generator must be irreducible for a unique strictly positive stationary distribution.");
  }
  const stationary = vector(cert?.stationaryDistribution, n, "stationaryDistribution");
  need(stationary.every((value) => cmp(value, q0()) > 0), "stationaryDistribution must be strictly positive for an irreducible finite chain.");
  need(eq(qsum(stationary), q1()), "stationaryDistribution must sum exactly to 1.");
  const residual = generator[0].map((_, target) => qsum(generator.map((row, source) => mul(stationary[source], row[target]))));
  need(residual.every((value) => eq(value, q0())), "stationaryDistribution does not satisfy πQ = 0 exactly for the recomputed generator.");
  return {
    checkedClaim: `The strictly positive rational distribution is the unique stationary distribution of the supplied irreducible ${n}-state continuous-time Markov chain.`,
    scope: "This checks one finite generator and one stationary distribution only. It does not derive rates from a reaction network, establish product form, prove a result for countably infinite state spaces, or characterize which networks admit stationary distributions."
  };
}

function trimPolynomial(polynomial) {
  const result = polynomial.slice();
  while (result.length > 1 && isZero(result.at(-1))) result.pop();
  return result.length ? result : [q0()];
}

function polynomialRemainder(dividend, divisor) {
  let remainder = trimPolynomial(dividend);
  const denominator = trimPolynomial(divisor);
  need(denominator.some((coefficient) => !isZero(coefficient)), "Cannot divide by the zero polynomial.");
  while (remainder.length >= denominator.length && remainder.some((coefficient) => !isZero(coefficient))) {
    const shift = remainder.length - denominator.length;
    const factor = div(remainder.at(-1), denominator.at(-1));
    for (let i = 0; i < denominator.length; i += 1) remainder[i + shift] = sub(remainder[i + shift], mul(factor, denominator[i]));
    remainder = trimPolynomial(remainder);
  }
  return remainder;
}

function sturmSequence(polynomial) {
  const initial = trimPolynomial(polynomial);
  need(initial.length >= 2, "The spectral-gap polynomial must have positive degree.");
  const derivative = trimPolynomial(initial.slice(1).map((coefficient, index) => mul(coefficient, q(index + 1))));
  const sequence = [initial, derivative];
  while (sequence.at(-1).length > 1) {
    const remainder = polynomialRemainder(sequence.at(-2), sequence.at(-1));
    if (remainder.every(isZero)) break;
    sequence.push(trimPolynomial(remainder.map(neg)));
  }
  return sequence;
}

function evaluateRationalPolynomial(polynomial, value) {
  return polynomial.reduceRight((result, coefficient) => add(mul(result, value), coefficient), q0());
}

function sturmVariations(sequence, value) {
  const signs = sequence.map((polynomial) => cmp(evaluateRationalPolynomial(polynomial, value), q0())).filter((sign) => sign !== 0);
  let variations = 0;
  for (let i = 1; i < signs.length; i += 1) if (signs[i] !== signs[i - 1]) variations += 1;
  return variations;
}

function countPolynomialRoots(sequence, lower, upper) {
  return sturmVariations(sequence, lower) - sturmVariations(sequence, upper);
}

function verifyFiniteReversibleGeneratorSpectralGap(input, cert) {
  uniqueStrings(input.states, "states");
  const n = input.states.length;
  need(n >= 2 && n <= 12, "Exact spectral-gap isolation is limited to 2–12 states.");
  const ids = new Map(input.states.map((state, index) => [state, index]));
  need(Array.isArray(input.transitions) && input.transitions.length <= 512, "transitions must contain at most 512 entries.");
  const generator = input.states.map(() => input.states.map(() => q0()));
  for (const [index, edge] of input.transitions.entries()) {
    need(ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to, `Transition ${index} must connect two distinct known states.`);
    const rate = q(edge.rate);
    need(cmp(rate, q0()) >= 0, `Transition ${index} has a negative rate.`);
    const from = ids.get(edge.from), to = ids.get(edge.to);
    generator[from][to] = add(generator[from][to], rate);
    generator[from][from] = sub(generator[from][from], rate);
  }
  const adjacency = generator.map((row, from) => row.flatMap((rate, to) => from !== to && cmp(rate, q0()) > 0 ? [to] : []));
  for (let start = 0; start < n; start += 1) {
    const reachable = new Set([start]), pending = [start];
    while (pending.length) for (const next of adjacency[pending.pop()]) if (!reachable.has(next)) { reachable.add(next); pending.push(next); }
    need(reachable.size === n, "The supplied finite generator must be irreducible.");
  }
  const stationary = vector(cert?.stationaryDistribution, n, "stationaryDistribution");
  need(stationary.every((value) => cmp(value, q0()) > 0) && eq(qsum(stationary), q1()), "stationaryDistribution must be strictly positive and sum exactly to 1.");
  const residual = generator[0].map((_, target) => qsum(generator.map((row, source) => mul(stationary[source], row[target]))));
  need(residual.every((value) => isZero(value)), "stationaryDistribution does not satisfy πQ = 0 exactly.");
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
    need(eq(mul(stationary[i], generator[i][j]), mul(stationary[j], generator[j][i])), "The supplied chain is not reversible under the submitted stationary distribution.");
  }
  const gapInterval = cert?.gapInterval;
  need(Array.isArray(gapInterval) && gapInterval.length === 2, "gapInterval must contain rational lower and upper endpoints.");
  const lower = q(gapInterval[0]), upper = q(gapInterval[1]);
  need(cmp(lower, q0()) > 0 && cmp(lower, upper) < 0, "gapInterval must have positive width and a strictly positive lower endpoint.");
  const negativeGenerator = generator.map((row) => row.map(neg));
  const coefficients = characteristicPolynomial(negativeGenerator);
  need(isZero(coefficients.at(-1)), "An irreducible generator must have a zero eigenvalue.");
  const nonzeroEigenvaluePolynomial = trimPolynomial(coefficients.slice(0, -1).reverse());
  need(!isZero(evaluateRationalPolynomial(nonzeroEigenvaluePolynomial, q0())), "The zero eigenvalue of an irreducible generator must be simple.");
  need(!isZero(evaluateRationalPolynomial(nonzeroEigenvaluePolynomial, lower)) && !isZero(evaluateRationalPolynomial(nonzeroEigenvaluePolynomial, upper)), "gapInterval endpoints must not be eigenvalues.");
  const sequence = sturmSequence(nonzeroEigenvaluePolynomial);
  need(countPolynomialRoots(sequence, q0(), lower) === 0, "The interval excludes no smaller positive eigenvalue; its lower endpoint is not a certified spectral-gap bound.");
  need(countPolynomialRoots(sequence, lower, upper) === 1, "gapInterval must contain exactly the smallest positive eigenvalue, certified by exact Sturm root counts.");
  return {
    checkedClaim: `For the supplied ${n}-state irreducible reversible CTMC, exact arithmetic certifies that its L2 spectral gap lies strictly in (${qstr(lower)}, ${qstr(upper)}).`,
    scope: "This isolates the gap of one supplied finite rational generator using its exact characteristic polynomial and Sturm root counts. It does not derive the generator from a reaction network, prove bounds across a network class or system-size scaling, or cover nonreversible or infinite-state chains."
  };
}

function verifyStochastic(input, cert, envelope) {
  if (envelope?.claimType === "finite-reversible-generator-spectral-gap") return verifyFiniteReversibleGeneratorSpectralGap(input, cert);
  if (envelope?.claimType === "finite-generator-stationary-distribution") return verifyFiniteGeneratorStationaryDistribution(input, cert);
  uniqueStrings(input.states, "states");
  need(input.states.length <= 64, "Finite generator is limited to 64 states.");
  const ids = new Map(input.states.map((state, i) => [state, i]));
  need(Array.isArray(input.transitions) && input.transitions.length <= 2048, "transitions must contain at most 2,048 entries.");
  const transitions = input.transitions.map((edge, i) => {
    need(ids.has(edge.from) && ids.has(edge.to), `Transition ${i} references an unknown state.`);
    const rate = q(edge.rate);
    need(cmp(rate, q0()) >= 0, `Transition ${i} has a negative rate.`);
    return { from: ids.get(edge.from), to: ids.get(edge.to), rate };
  });
  uniqueStrings(cert?.targetStates, "certificate.targetStates");
  need(cert.targetStates.every((state) => ids.has(state)), "targetStates contains an unknown state.");
  const target = new Set(cert.targetStates.map((state) => ids.get(state)));
  const values = vector(cert?.lyapunovValues, input.states.length, "lyapunovValues");
  need(values.every((value) => cmp(value, q0()) >= 0), "Lyapunov values must be nonnegative.");
  const margin = q(cert?.driftMargin);
  need(cmp(margin, q0()) > 0, "driftMargin must be positive.");
  const drift = input.states.map((_, i) => qsum(transitions.filter((edge) => edge.from === i).map((edge) => mul(edge.rate, sub(values[edge.to], values[i])))));
  for (let i = 0; i < drift.length; i += 1) {
    if (!target.has(i)) need(cmp(drift[i], neg(margin)) <= 0, `Generator drift at state ${input.states[i]} is not at most -driftMargin.`);
  }
  return { checkedClaim: `Exact generator drift inequality holds on ${input.states.length} enumerated states outside the supplied target set.`, scope: "Finite-state certificate only. It does not prove nonexplosion for an infinite-state stochastic reaction network." };
}

function verifyCompartmentModel7Generator(input, cert) {
  const compartments = input?.compartments;
  need(Array.isArray(compartments) && compartments.length >= 1 && compartments.length <= 24,
    "compartments must contain 1–24 [enzyme, substrate] pairs.");
  const validateCompartment = (value, label) => {
    need(Array.isArray(value) && value.length === 2 && value.every((count) => Number.isSafeInteger(count) && count >= 0 && count <= 1_000_000),
      `${label} must be a pair of nonnegative integer enzyme and substrate counts (each at most 1,000,000).`);
    return [value[0], value[1]];
  };
  const state = compartments.map((value, index) => validateCompartment(value, `compartments[${index}]`));
  const compareCompartment = (left, right) => left[0] - right[0] || left[1] - right[1];
  const canonical = (value) => value.map((item) => [...item]).sort(compareCompartment);
  const keyOf = (value) => JSON.stringify(canonical(value));

  const requiredParents = new Map();
  for (const item of state) {
    if (item[1] > 0) requiredParents.set(JSON.stringify(item), item);
  }
  need(Array.isArray(input.kernel) && input.kernel.length === requiredParents.size,
    "kernel must specify exactly one split distribution for each distinct compartment state with positive substrate.");
  const kernels = new Map();
  for (const [index, row] of input.kernel.entries()) {
    const parent = validateCompartment(row?.parent, `kernel[${index}].parent`);
    const parentKey = JSON.stringify(parent);
    need(requiredParents.has(parentKey), `kernel[${index}] refers to a state that is not a positive-substrate compartment in this input.`);
    need(!kernels.has(parentKey), `kernel specifies parent state ${parentKey} more than once.`);
    need(Array.isArray(row.outcomes) && row.outcomes.length >= 1 && row.outcomes.length <= 128,
      `kernel[${index}].outcomes must contain 1–128 daughter allocations.`);
    let probabilityTotal = q0();
    const outcomes = row.outcomes.map((outcome, outcomeIndex) => {
      const daughter = validateCompartment(outcome?.daughter, `kernel[${index}].outcomes[${outcomeIndex}].daughter`);
      need(daughter[0] <= parent[0] && daughter[1] <= parent[1], "A daughter compartment cannot contain more molecules than its parent.");
      const probability = q(outcome.probability);
      need(cmp(probability, q0()) >= 0, "Fragmentation probabilities must be nonnegative.");
      probabilityTotal = add(probabilityTotal, probability);
      return { daughter, probability };
    });
    need(eq(probabilityTotal, q1()), `Fragmentation probabilities for parent ${parentKey} must sum exactly to 1.`);
    kernels.set(parentKey, outcomes);
  }
  for (const parentKey of requiredParents.keys()) need(kernels.has(parentKey), `Missing fragmentation distribution for parent ${parentKey}.`);

  const transitions = new Map();
  const addTransition = (destination, rate) => {
    if (cmp(rate, q0()) <= 0) return;
    const destinationKey = keyOf(destination);
    transitions.set(destinationKey, transitions.has(destinationKey) ? add(transitions.get(destinationKey), rate) : rate);
  };

  // Equation 7: each compartment receives enzyme at rate 1 and produces S at rate e*s.
  for (let index = 0; index < state.length; index += 1) {
    const [enzyme, substrate] = state[index];
    const enzymeBirth = state.map((item, i) => i === index ? [enzyme + 1, substrate] : [...item]);
    addTransition(enzymeBirth, q1());
    const substrateRate = enzyme * substrate;
    if (substrateRate > 0) {
      const substrateBirth = state.map((item, i) => i === index ? [enzyme, substrate + 1] : [...item]);
      addTransition(substrateBirth, q(String(substrateRate)));
    }
    if (substrate > 0) {
      const fragmentationRate = q(String(substrate));
      for (const { daughter, probability } of kernels.get(JSON.stringify([enzyme, substrate]))) {
        const complement = [enzyme - daughter[0], substrate - daughter[1]];
        const destination = state.filter((_, i) => i !== index).map((item) => [...item]);
        destination.push(daughter, complement);
        addTransition(destination, mul(fragmentationRate, probability));
      }
    }
  }

  // Each unordered pair of compartments coagulates at the source model's rate 2.
  for (let left = 0; left < state.length; left += 1) {
    for (let right = left + 1; right < state.length; right += 1) {
      const merged = [state[left][0] + state[right][0], state[left][1] + state[right][1]];
      const destination = state.filter((_, index) => index !== left && index !== right).map((item) => [...item]);
      destination.push(merged);
      addTransition(destination, q("2"));
    }
  }

  need(Array.isArray(cert?.transitions) && cert.transitions.length <= 2_048,
    "certificate.transitions must list at most 2,048 destination/rate rows.");
  const submitted = new Map();
  for (const [index, row] of cert.transitions.entries()) {
    need(Array.isArray(row?.to) && row.to.length <= 48, `certificate.transitions[${index}].to must be a compartment-state array.`);
    const destination = row.to.map((item, compartmentIndex) => validateCompartment(item, `certificate.transitions[${index}].to[${compartmentIndex}]`));
    const destinationKey = keyOf(destination);
    need(!submitted.has(destinationKey), "certificate.transitions must not repeat a destination state.");
    const rate = q(row.rate);
    need(cmp(rate, q0()) > 0, "Submitted transition rates must be positive.");
    submitted.set(destinationKey, rate);
  }
  need(submitted.size === transitions.size, `Submitted ${submitted.size} generator destinations; the exact model generator has ${transitions.size}.`);
  for (const [destinationKey, exactRate] of transitions) {
    need(submitted.has(destinationKey), `Missing exact generator transition to ${destinationKey}.`);
    need(eq(submitted.get(destinationKey), exactRate), `Incorrect exact transition rate for destination ${destinationKey}.`);
  }
  return {
    checkedClaim: `The complete Equation 7 generator row is exact for this state and supplied fragmentation kernel (${transitions.size} distinct destinations).`,
    scope: "One finite generator row for the published Equation 7 model only. This does not verify explosion or nonexplosion for the infinite-state chain, validate a general kernel family, or prove any of the source's conjectures."
  };
}

function binomialCoefficient(n, k) {
  let result = 1n;
  for (let index = 1; index <= k; index += 1) {
    result = result * BigInt(n - index + 1) / BigInt(index);
  }
  return result;
}

function rationalPower(base, exponent) {
  let result = q1();
  for (let index = 0; index < exponent; index += 1) result = mul(result, base);
  return result;
}

function verifyCriticalOneCatalystProjectionRow(input, cert) {
  need(Number.isSafeInteger(input?.substrate) && input.substrate >= 0 && input.substrate <= 32,
    "substrate must be an integer from 0 through 32.");
  need(typeof input.retentionProbability === "string" && input.retentionProbability.length <= 40,
    "retentionProbability must be a short exact rational string.");
  const p = q(input.retentionProbability);
  need(cmp(p, q0()) > 0 && cmp(p, q1()) < 0, "retentionProbability p must lie strictly between 0 and 1.");
  need(p.n.toString().length <= 3 && p.d.toString().length <= 3,
    "Exact p numerator and denominator are limited to three digits so every bounded rate remains within rational-checker limits.");
  const s = input.substrate;
  const birthCoefficient = q(String(s * (s - 1)));
  need(cert?.criticalBirthRate && typeof cert.criticalBirthRate === "object",
    "criticalBirthRate must give the constant and log(1/p) coefficients.");
  need(eq(q(cert.criticalBirthRate.constant), q1()), "The one-catalyst substrate immigration rate must have constant part 1.");
  need(eq(q(cert.criticalBirthRate.logInverseRetentionCoefficient), birthCoefficient),
    `At the critical parameter, the log(1/p) coefficient must be s(s-1)=${s * (s - 1)}.`);

  need(Array.isArray(cert.fragmentationMarkRates) && cert.fragmentationMarkRates.length === s + 1,
    `fragmentationMarkRates must list every retained-substrate mark y=0,...,${s}.`);
  const failureProbability = sub(q1(), p);
  for (let retained = 0; retained <= s; retained += 1) {
    const row = cert.fragmentationMarkRates[retained];
    need(row?.retained === retained, `Fragmentation mark row ${retained} must correspond to retained substrate y=${retained}.`);
    const choose = q(String(binomialCoefficient(s, retained)));
    const probability = mul(choose, mul(rationalPower(p, retained), rationalPower(failureProbability, s - retained)));
    const exactRate = mul(q(String(s)), probability);
    need(eq(q(row.rate), exactRate), `Incorrect exact rate for binomial fragmentation mark y=${retained}.`);
  }
  return {
    checkedClaim: `The one-catalyst projected row is exact at the critical boundary: substrate birth rate 1+s(s-1)log(1/p), with all ${s + 1} binomial fragmentation-mark rates checked for p=${qstr(p)}.`,
    scope: "One finite row of the one-catalyst substrate projection for the stated rational p and critical parameter. It does not verify the full compartment population, its lifetime, or Conjecture 3.14's infinite-state nonexplosion claim."
  };
}

function evaluatePolynomial(terms, theta) {
  return qsum(terms.map((term, i) => {
    need(Array.isArray(term.exponents) && term.exponents.length === theta.length, `Polynomial term ${i} has the wrong exponent dimension.`);
    let value = q(term.coefficient);
    for (let j = 0; j < theta.length; j += 1) {
      const exponent = term.exponents[j];
      need(Number.isSafeInteger(exponent) && exponent >= 0 && exponent <= 8, "Polynomial exponents must be integers from 0 through 8.");
      for (let k = 0; k < exponent; k += 1) value = mul(value, theta[j]);
    }
    return value;
  }));
}

function verifyIdentifiability(input, cert) {
  uniqueStrings(input.parameters, "parameters");
  need(input.parameters.length <= 12 && Array.isArray(input.outputs) && input.outputs.length > 0 && input.outputs.length <= 16, "Map must have 1–12 parameters and 1–16 polynomial outputs.");
  need(input.outputs.every((terms) => Array.isArray(terms) && terms.length > 0 && terms.length <= 256), "Each polynomial output must contain 1–256 terms.");
  const a = vector(cert?.parameterPointA, input.parameters.length, "parameterPointA");
  const b = vector(cert?.parameterPointB, input.parameters.length, "parameterPointB");
  if (input.parameterDomain === "positive") need([...a, ...b].every((x) => cmp(x, q0()) > 0), "Both witness points must be strictly positive.");
  else need(input.parameterDomain === "rational", "parameterDomain must be 'positive' or 'rational'.");
  need(!sameVector(a, b), "The two parameter points must differ.");
  const imageA = input.outputs.map((terms) => evaluatePolynomial(terms, a));
  const imageB = input.outputs.map((terms) => evaluatePolynomial(terms, b));
  need(sameVector(imageA, imageB), "The two points do not have exactly equal output maps.");
  return { checkedClaim: `The supplied rational coefficient map is noninjective: two distinct parameter points have the same ${imageA.length}-coordinate output.`, scope: "This is a concrete global nonidentifiability witness for the supplied map and domain; it does not establish generic, local, or model-wide identifiability." };
}

function verifyLinearRealizationSimilarity(input, cert) {
  need(Array.isArray(input.systems) && input.systems.length === 2, "systems must contain exactly two continuous-time linear state-space models.");
  const readSystem = (system, index) => {
    need(system && typeof system === "object" && !Array.isArray(system), `systems[${index}] must be an object.`);
    const A = qmatrix(system.A), B = qmatrix(system.B), C = qmatrix(system.C), D = qmatrix(system.D);
    const n = A.length;
    need(n > 0 && n <= 8 && A.every((row) => row.length === n), `systems[${index}].A must be square with 1–8 states.`);
    need(B.length === n && B[0].length > 0, `systems[${index}].B must have one row per state and at least one input.`);
    const m = B[0].length;
    need(B.every((row) => row.length === m), `systems[${index}].B must be rectangular.`);
    need(C.length > 0 && C.every((row) => row.length === n), `systems[${index}].C must have at least one output and one column per state.`);
    const p = C.length;
    need(D.length === p && D.every((row) => row.length === m), `systems[${index}].D must have ${p} rows and ${m} columns.`);
    return { A, B, C, D, n, m, p };
  };
  const first = readSystem(input.systems[0], 0);
  const second = readSystem(input.systems[1], 1);
  need(first.n === second.n && first.m === second.m && first.p === second.p, "The models must have equal state, input, and output dimensions.");
  const transform = qmatrix(cert?.stateTransform);
  const n = first.n;
  need(transform.length === n && transform.every((row) => row.length === n), `stateTransform must be an ${n}×${n} matrix.`);
  need(!isZero(determinant(transform)), "stateTransform must be invertible.");
  const multiplyMatrices = (left, right) => left.map((row) => right[0].map((_, column) => qsum(row.map((value, k) => mul(value, right[k][column])))));
  const matricesEqual = (left, right) => left.length === right.length && left.every((row, i) => row.length === right[i].length && row.every((value, j) => eq(value, right[i][j])));
  need(matricesEqual(multiplyMatrices(second.A, transform), multiplyMatrices(transform, first.A)), "The state matrices do not satisfy A₂T = TA₁.");
  need(matricesEqual(second.B, multiplyMatrices(transform, first.B)), "The input matrices do not satisfy B₂ = TB₁.");
  need(matricesEqual(multiplyMatrices(second.C, transform), first.C), "The output matrices do not satisfy C₂T = C₁.");
  need(matricesEqual(second.D, first.D), "The direct-feedthrough matrices D₁ and D₂ differ.");
  return {
    checkedClaim: `Verified an invertible rational state-coordinate transformation between the two ${n}-state, ${first.m}-input, ${first.p}-output continuous-time linear systems.`,
    scope: "The exact equations establish input-output equivalence under the supplied invertible linear state transformation for these finite degree-one models. This does not establish minimality, classify all equivalent realizations, prove completeness of an invariant, or cover nonlinear polynomial models."
  };
}

function mammillaryPolynomialMultiplyByLinear(poly, root) {
  const out = Array.from({ length: poly.length + 1 }, q0);
  for (let i = 0; i < poly.length; i += 1) {
    out[i] = add(out[i], poly[i]);
    out[i + 1] = add(out[i + 1], mul(poly[i], root));
  }
  return out;
}

function mammillaryProduct(values) {
  return values.reduce(mammillaryPolynomialMultiplyByLinear, [q1()]);
}

function mammillaryAddPolynomials(left, right) {
  need(left.length === right.length, "Internal mammillary polynomial degree mismatch.");
  return left.map((coefficient, index) => add(coefficient, right[index]));
}

function mammillaryCoefficientMap(a, b) {
  const p = mammillaryProduct(a);
  let w = p;
  for (let i = 0; i < a.length; i += 1) {
    const otherRates = a.filter((_, index) => index !== i);
    const branch = [q0(), ...mammillaryProduct(otherRates).map((coefficient) => mul(coefficient, b[i]))];
    w = mammillaryAddPolynomials(w, branch);
  }
  const qValue = mul(a[0], b[1]);
  const qTimesQ = mammillaryProduct(a.slice(2)).map((coefficient) => mul(coefficient, qValue));
  return [...w.slice(1), ...qTimesQ];
}

function verifyMammillaryFiniteWitness(input, cert) {
  need(input.model === "leak-free-bidirected-mammillary", "model must be leak-free-bidirected-mammillary.");
  const n = input.compartmentCount;
  need(Number.isSafeInteger(n) && n >= 5 && n <= 12, "compartmentCount must be an integer from 5 through 12.");
  need(input.centerCompartment === 1 && input.inputCompartment === 2 && input.outputCompartment === 3, "This checker is scoped to center 1, input 2, and output 3.");
  need(Array.isArray(input.leaks) && input.leaks.length === 0, "The finite witness is for a no-leak model.");
  const readPoint = (point, label) => {
    need(point && typeof point === "object" && !Array.isArray(point), `${label} must be an object containing a and b rate arrays.`);
    const a = vector(point.a, n - 1, `${label}.a`);
    const b = vector(point.b, n - 1, `${label}.b`);
    need([...a, ...b].every((rate) => cmp(rate, q0()) > 0), `${label} rates must all be strictly positive.`);
    need(new Set(a.map(qstr)).size === a.length, `${label}.a rates must be pairwise distinct.`);
    return { a, b };
  };
  const pointA = readPoint(cert?.pointA, "pointA");
  const pointB = readPoint(cert?.pointB, "pointB");
  const outputA = mammillaryCoefficientMap(pointA.a, pointA.b);
  const outputB = mammillaryCoefficientMap(pointB.a, pointB.b);
  need(sameVector(outputA, outputB), "The two rate points do not produce the same exact input-output coefficient map.");
  need(cmp(pointA.a[0], pointB.a[0]) !== 0 && cmp(pointA.a[1], pointB.a[1]) !== 0, "Both a₂=k₁₂ and a₃=k₁₃ must change between the points.");
  need(pointA.b.every((rate, index) => cmp(rate, pointB.b[index]) !== 0), "Every bᵢ=kᵢ₁ for i=2,…,n must change between the points.");
  return {
    checkedClaim: `For this n=${n} leak-free bidirected mammillary model, two strictly positive rate points have exactly the same raw input-output coefficient map while every parameter named in Conjecture 3.18 differs.`,
    scope: "This verifies one finite pair of points for the submitted n only. It does not prove generic unidentifiability, local fiber dimension, or the all-n conjecture; those require the separate mathematical argument and independent review."
  };
}

function stronglyConnectedComponents(adjacency) {
  let next = 0;
  const stack = [];
  const onStack = new Set();
  const index = Array(adjacency.length).fill(-1);
  const low = Array(adjacency.length).fill(0);
  const result = [];
  const visit = (v) => {
    index[v] = low[v] = next++;
    stack.push(v); onStack.add(v);
    for (const w of adjacency[v]) {
      if (index[w] < 0) { visit(w); low[v] = Math.min(low[v], low[w]); }
      else if (onStack.has(w)) low[v] = Math.min(low[v], index[w]);
    }
    if (low[v] === index[v]) {
      const component = [];
      let w;
      do { w = stack.pop(); onStack.delete(w); component.push(w); } while (w !== v);
      result.push(component.sort((a, b) => a - b));
    }
  };
  for (let v = 0; v < adjacency.length; v += 1) if (index[v] < 0) visit(v);
  return result;
}

function verifyBoolean(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n <= 12, "Exhaustive Boolean state graph is limited to 12 nodes (4,096 states).");
  need(Array.isArray(input.truthTables) && input.truthTables.length === n, "Provide one truth table per node.");
  const stateCount = 2 ** n;
  need(input.truthTables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `Each truth table must contain exactly ${stateCount} bits, indexed by the binary state number.`);
  need(["asynchronous", "synchronous"].includes(input.updateSemantics), "updateSemantics must be asynchronous or synchronous.");
  const adjacency = Array.from({ length: stateCount }, (_, state) => {
    const updates = input.nodes.map((_, bit) => Number(input.truthTables[bit][state]));
    if (input.updateSemantics === "synchronous") {
      const next = updates.reduce((value, bit, i) => value | (bit << i), 0);
      return [next];
    }
    const nextStates = [];
    for (let bit = 0; bit < n; bit += 1) {
      if (((state >> bit) & 1) !== updates[bit]) nextStates.push(state ^ (1 << bit));
    }
    return nextStates.length ? nextStates : [state];
  });
  const components = stronglyConnectedComponents(adjacency);
  const attractors = components.filter((component) => component.every((state) => adjacency[state].every((to) => component.includes(to))))
    .map((component) => component.map((state) => state.toString(2).padStart(n, "0")).sort());
  const supplied = cert?.attractors;
  need(Array.isArray(supplied) && JSON.stringify([...supplied].map((x) => [...x].sort()).sort((a, b) => a.join().localeCompare(b.join()))) === JSON.stringify([...attractors].map((x) => [...x].sort()).sort((a, b) => a.join().localeCompare(b.join()))), "Certificate attractors do not match the exhaustive closed-SCC calculation.");
  return { checkedClaim: `Exhaustive ${input.updateSemantics} transition graph on ${n} Boolean nodes has ${attractors.length} attractor SCCs.`, scope: "Exact only for the supplied truth tables and update semantics; no conclusion follows for larger networks or other reduction conventions." };
}

function verifyFiniteBooleanRealization(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 1 && n <= 8, "Finite Boolean realization witnesses are limited to 1–8 nodes (at most 256 states).");
  need(Number.isSafeInteger(input.nodeBudget) && input.nodeBudget >= n && input.nodeBudget <= 8, "nodeBudget must be an integer from the network size through 8.");
  need(Number.isSafeInteger(input.maxIndegree) && input.maxIndegree >= 0 && input.maxIndegree <= n, "maxIndegree must be an integer from 0 through the network size.");
  need(["asynchronous", "synchronous"].includes(input.updateSemantics), "updateSemantics must be asynchronous or synchronous.");
  need(input.fixedPointConvention === "self-loop", "fixedPointConvention must be self-loop so the finite transition graph is fully specified.");
  const stateCount = 2 ** n;
  const tables = cert?.truthTables;
  need(Array.isArray(tables) && tables.length === n, "The certificate must supply one Boolean truth table per node.");
  need(tables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `Each truth table must contain exactly ${stateCount} output bits, indexed by lexicographic state labels with node 0 at the left.`);

  const states = Array.from({ length: stateCount }, (_, value) => value.toString(2).padStart(n, "0"));
  const generatedEdges = [];
  for (const state of states) {
    const index = Number.parseInt(state, 2);
    const outputs = tables.map((table) => table[index]);
    const successors = [];
    if (input.updateSemantics === "synchronous") {
      successors.push(outputs.join(""));
    } else {
      for (let node = 0; node < n; node += 1) {
        if (outputs[node] !== state[node]) successors.push(`${state.slice(0, node)}${outputs[node]}${state.slice(node + 1)}`);
      }
      if (successors.length === 0) successors.push(state);
    }
    for (const successor of successors) generatedEdges.push(`${state}->${successor}`);
  }

  need(Array.isArray(input.targetEdges) && input.targetEdges.length <= stateCount * n, `targetEdges must contain at most ${stateCount * n} transitions.`);
  const targetEdges = input.targetEdges.map((edge, i) => {
    need(Array.isArray(edge) && edge.length === 2 && edge.every((state) => typeof state === "string" && states.includes(state)), `targetEdges[${i}] must be a pair of valid ${n}-bit states.`);
    return `${edge[0]}->${edge[1]}`;
  });
  need(new Set(targetEdges).size === targetEdges.length, "targetEdges must not contain duplicates.");
  const sortedGenerated = [...generatedEdges].sort();
  const sortedTarget = [...targetEdges].sort();
  need(JSON.stringify(sortedGenerated) === JSON.stringify(sortedTarget), "The supplied Boolean network does not realize exactly the target transition graph under the stated update semantics.");

  const dependencies = tables.map((table, outputNode) => {
    const inputs = [];
    for (let inputNode = 0; inputNode < n; inputNode += 1) {
      const bit = 1 << (n - 1 - inputNode);
      if (states.some((state) => {
        const index = Number.parseInt(state, 2);
        return (index & bit) === 0 && table[index] !== table[index | bit];
      })) inputs.push(inputNode);
    }
    need(inputs.length <= input.maxIndegree, `Node ${input.nodes[outputNode]} has indegree ${inputs.length}, exceeding maxIndegree ${input.maxIndegree}.`);
    return inputs;
  });
  const edgeCount = dependencies.reduce((sum, inputs) => sum + inputs.length, 0);
  return {
    checkedClaim: `The supplied ${n}-node Boolean network realizes the exact ${input.updateSemantics} transition graph on all ${stateCount} states, respects the node budget and maximum indegree, and has ${edgeCount} dependency edges.`,
    scope: "This is a positive witness for one finite transition-graph instance using complete truth tables and self-loops at fixed points. It gives an upper bound on the fewest edges for this instance only; it does not prove edge-minimality, classify all instances, or establish a complexity result."
  };
}

function computeFiniteBooleanAttractors(nodes, truthTables, updateSemantics) {
  const n = nodes.length;
  const stateCount = 2 ** n;
  const adjacency = Array.from({ length: stateCount }, (_, state) => {
    const updates = nodes.map((_, bit) => Number(truthTables[bit][state]));
    if (updateSemantics === "synchronous") {
      const next = updates.reduce((value, bit, i) => value | (bit << i), 0);
      return [next];
    }
    const nextStates = [];
    for (let bit = 0; bit < n; bit += 1) {
      if (((state >> bit) & 1) !== updates[bit]) nextStates.push(state ^ (1 << bit));
    }
    return nextStates.length ? nextStates : [state];
  });
  return stronglyConnectedComponents(adjacency)
    .filter((component) => component.every((state) => adjacency[state].every((to) => component.includes(to))))
    .map((component) => component.map((state) => state.toString(2).padStart(n, "0")).sort());
}

function verifyFiniteBooleanScheduleComparison(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 1 && n <= 12, "Schedule comparison is limited to 1–12 Boolean nodes (at most 4,096 states).");
  need(input.truthTableIndexing === "binary-state-number-node-0-least-significant", "truthTableIndexing must be binary-state-number-node-0-least-significant.");
  need(input.fixedPointConvention === "self-loop", "fixedPointConvention must be self-loop.");
  const stateCount = 2 ** n;
  need(Array.isArray(input.truthTables) && input.truthTables.length === n, "Provide one truth table per node.");
  need(input.truthTables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `Each truth table must contain exactly ${stateCount} bits, indexed by binary state number.`);
  const asynchronousAttractors = computeFiniteBooleanAttractors(input.nodes, input.truthTables, "asynchronous");
  const synchronousAttractors = computeFiniteBooleanAttractors(input.nodes, input.truthTables, "synchronous");
  const normalize = (value) => {
    need(Array.isArray(value) && value.every((component) => Array.isArray(component) && component.every((state) => typeof state === "string")), "Attractor certificates must be arrays of state-label arrays.");
    return value.map((component) => [...component].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  };
  const normalizeExpected = (value) => value.map((component) => [...component].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  const asyncStates = [...new Set(asynchronousAttractors.flat())].sort();
  const syncStates = [...new Set(synchronousAttractors.flat())].sort();
  const sameAttractorStateSet = JSON.stringify(asyncStates) === JSON.stringify(syncStates);
  const fixedPoints = Array.from({ length: stateCount }, (_, index) => index.toString(2).padStart(n, "0"))
    .filter((state) => input.truthTables.every((table, node) => table[Number.parseInt(state, 2)] === state[n - 1 - node]));
  const synchronousCycles = new Set(synchronousAttractors.filter((component) => component.length > 1).map((component) => JSON.stringify([...component].sort())));
  const sharedCyclicAttractors = asynchronousAttractors
    .filter((component) => component.length > 1 && synchronousCycles.has(JSON.stringify([...component].sort())))
    .map((component) => [...component].sort())
    .sort((a, b) => a.join().localeCompare(b.join()));

  need(JSON.stringify(normalize(cert?.asynchronousAttractors)) === JSON.stringify(normalizeExpected(asynchronousAttractors)), "Certificate asynchronous attractors do not match the exact terminal-SCC calculation.");
  need(JSON.stringify(normalize(cert?.synchronousAttractors)) === JSON.stringify(normalizeExpected(synchronousAttractors)), "Certificate synchronous attractors do not match the exact cycle calculation.");
  need(cert?.sameAttractorStateSet === sameAttractorStateSet, "Certificate does not report whether the complete attractor-state unions match.");
  need(Array.isArray(cert?.sharedFixedPoints) && JSON.stringify([...cert.sharedFixedPoints].sort()) === JSON.stringify(fixedPoints), "Certificate sharedFixedPoints does not match the exact common fixed-point set.");
  need(JSON.stringify(normalize(cert?.sharedCyclicAttractors)) === JSON.stringify(normalizeExpected(sharedCyclicAttractors)), "Certificate sharedCyclicAttractors does not match the exact shared cyclic SCCs.");
  return {
    checkedClaim: `Exhaustively compared synchronous and single-node asynchronous attractors across all ${stateCount} states: the attractor-state unions ${sameAttractorStateSet ? "match" : "differ"}; ${fixedPoints.length} fixed points are shared and ${sharedCyclicAttractors.length} cyclic attractors are shared.`,
    scope: "Exact for the supplied truth tables and the stated synchronous versus single-node asynchronous semantics, up to 12 nodes. Shared fixed points follow from the common update functions. This one network does not classify when the schedules agree for all networks in a structural class."
  };
}

function verifyFiniteBooleanReductionComparison(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 2 && n <= 8, "Finite node-deletion comparisons are limited to 2–8 original nodes.");
  need(input.nodes.includes(input.removedNode), "removedNode must name one of the original Boolean nodes.");
  need(input.updateSemantics === "asynchronous", "Finite reduction comparison currently checks single-node asynchronous updates only.");
  need(input.fixedPointConvention === "self-loop", "fixedPointConvention must be self-loop.");
  need(input.truthTableIndexing === "binary-state-number-node-0-least-significant", "truthTableIndexing must be binary-state-number-node-0-least-significant.");
  const retainedNodes = input.nodes.filter((node) => node !== input.removedNode);
  const reducedCount = 2 ** retainedNodes.length;
  const originalCount = 2 ** n;
  need(Array.isArray(input.truthTables) && input.truthTables.length === n && input.truthTables.every((table) => typeof table === "string" && table.length === originalCount && /^[01]+$/.test(table)), `Provide ${n} original truth tables with ${originalCount} bits each.`);
  need(Array.isArray(input.reducedTruthTables) && input.reducedTruthTables.length === retainedNodes.length && input.reducedTruthTables.every((table) => typeof table === "string" && table.length === reducedCount && /^[01]+$/.test(table)), `Provide one reduced truth table per retained node with ${reducedCount} bits each.`);

  const originalAttractors = computeFiniteBooleanAttractors(input.nodes, input.truthTables, "asynchronous");
  const reducedAttractors = computeFiniteBooleanAttractors(retainedNodes, input.reducedTruthTables, "asynchronous");
  const retainedIndices = retainedNodes.map((node) => input.nodes.indexOf(node));
  const projectedOriginalAttractors = originalAttractors.map((component) => [...new Set(component.map((state) => {
    const originalValue = Number.parseInt(state, 2);
    const reducedValue = retainedIndices.reduce((value, originalNodeIndex, reducedNodeIndex) =>
      value | (((originalValue >> originalNodeIndex) & 1) << reducedNodeIndex), 0);
    return reducedValue.toString(2).padStart(retainedNodes.length, "0");
  }))].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  const normalize = (value) => {
    need(Array.isArray(value) && value.every((component) => Array.isArray(component) && component.every((state) => typeof state === "string")), "Attractor certificates must be arrays of state-label arrays.");
    return value.map((component) => [...component].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  };
  const normalizeExpected = (value) => value.map((component) => [...component].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  const projectionIsBijection = JSON.stringify(normalizeExpected(projectedOriginalAttractors)) === JSON.stringify(normalizeExpected(reducedAttractors));
  need(JSON.stringify(normalize(cert?.originalAttractors)) === JSON.stringify(normalizeExpected(originalAttractors)), "Certificate originalAttractors do not match the exact original-network SCC calculation.");
  need(JSON.stringify(normalize(cert?.projectedOriginalAttractors)) === JSON.stringify(normalizeExpected(projectedOriginalAttractors)), "Certificate projectedOriginalAttractors do not match the exact state projection.");
  need(JSON.stringify(normalize(cert?.reducedAttractors)) === JSON.stringify(normalizeExpected(reducedAttractors)), "Certificate reducedAttractors do not match the exact reduced-network SCC calculation.");
  need(cert?.projectionIsBijection === projectionIsBijection, "Certificate does not report whether projection gives a one-to-one correspondence with reduced attractors.");
  return {
    checkedClaim: `Exhaustively compared ${originalAttractors.length} original asynchronous attractors with ${reducedAttractors.length} reduced attractors after projecting away ${input.removedNode}; the exact projected-component correspondence ${projectionIsBijection ? "is bijective" : "is not bijective"}.`,
    scope: "This checks one supplied finite original/reduced network pair and the stated coordinate projection. It does not verify that the reduced truth tables follow from a particular published deletion operation, nor classify which operations preserve attractors in general."
  };
}

function signedMonotoneLocalFunctions(regulators) {
  const inputCount = regulators.length;
  const assignmentCount = 2 ** inputCount;
  const functionCount = 2 ** assignmentCount;
  const functions = [];
  for (let mask = 0; mask < functionCount; mask += 1) {
    const outputs = Array.from({ length: assignmentCount }, (_, assignment) => (mask >> assignment) & 1);
    let valid = true;
    for (let input = 0; input < inputCount && valid; input += 1) {
      let essential = false;
      for (let assignment = 0; assignment < assignmentCount; assignment += 1) {
        if ((assignment >> input) & 1) continue;
        const low = outputs[assignment];
        const high = outputs[assignment | (1 << input)];
        if (low !== high) essential = true;
        if (regulators[input].sign === "positive" ? low > high : low < high) {
          valid = false;
          break;
        }
      }
      if (!essential) valid = false;
    }
    if (valid) functions.push(outputs.join(""));
  }
  return functions;
}

function verifyFiniteSignedArchitectureFixedPoints(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 1 && n <= 5, "Signed-architecture fixed-point enumeration is limited to 1–5 nodes.");
  need(input.ruleClass === "essential-signed-monotone", "ruleClass must be essential-signed-monotone: every listed regulator is essential and the local function is monotone with its edge sign.");
  need(Array.isArray(input.edges) && input.edges.length <= n * n, `edges must contain at most ${n * n} signed interactions.`);
  const nodeIndex = new Map(input.nodes.map((node, index) => [node, index]));
  const seenEdges = new Set();
  const regulators = input.nodes.map(() => []);
  for (const [edgeIndex, edge] of input.edges.entries()) {
    need(Array.isArray(edge) && edge.length === 3, `edges[${edgeIndex}] must be [source, target, sign].`);
    const [source, target, sign] = edge;
    need(nodeIndex.has(source) && nodeIndex.has(target), `edges[${edgeIndex}] references an unknown node.`);
    need(sign === "positive" || sign === "negative", `edges[${edgeIndex}] sign must be positive or negative.`);
    const key = `${source}\0${target}`;
    need(!seenEdges.has(key), `Duplicate signed interaction ${source} → ${target}.`);
    seenEdges.add(key);
    regulators[nodeIndex.get(target)].push({ source, sourceIndex: nodeIndex.get(source), sign });
  }
  for (const values of regulators) {
    values.sort((a, b) => a.sourceIndex - b.sourceIndex);
    need(values.length <= 3, "Each node may have at most 3 signed regulators for exhaustive rule enumeration.");
  }
  const localChoices = regulators.map(signedMonotoneLocalFunctions);
  const candidateNetworkCount = localChoices.reduce((product, choices) => product * choices.length, 1);
  need(candidateNetworkCount <= 50_000, `This signed architecture admits ${candidateNetworkCount} rule networks, exceeding the 50,000-network exhaustive limit.`);
  const stateCount = 2 ** n;
  let maximumFixedPoints = -1;
  let canonicalWitness;
  const localTables = Array(n);
  const visit = (target) => {
    if (target < n) {
      for (const table of localChoices[target]) {
        localTables[target] = table;
        visit(target + 1);
      }
      return;
    }
    const networkTables = localTables.map((localTable, targetNode) => Array.from({ length: stateCount }, (_, state) => {
      const assignment = regulators[targetNode].reduce((value, regulator, localIndex) =>
        value | (((state >> regulator.sourceIndex) & 1) << localIndex), 0);
      return localTable[assignment];
    }).join(""));
    let fixedPoints = 0;
    for (let state = 0; state < stateCount; state += 1) {
      if (networkTables.every((table, node) => Number(table[state]) === ((state >> node) & 1))) fixedPoints += 1;
    }
    if (fixedPoints > maximumFixedPoints) {
      maximumFixedPoints = fixedPoints;
      canonicalWitness = networkTables;
    }
  };
  visit(0);

  need(Number.isSafeInteger(cert?.candidateNetworkCount) && cert.candidateNetworkCount === candidateNetworkCount, "Certificate candidateNetworkCount does not match the exhaustive rule-space size.");
  need(Number.isSafeInteger(cert?.maxFixedPoints) && cert.maxFixedPoints === maximumFixedPoints, "Certificate maxFixedPoints does not match exhaustive enumeration of every allowed network.");
  need(Array.isArray(cert?.witnessTruthTables) && cert.witnessTruthTables.length === n && cert.witnessTruthTables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), "Certificate must include one complete witness truth table per node.");
  const witnessFixedPoints = Array.from({ length: stateCount }, (_, state) => state)
    .filter((state) => cert.witnessTruthTables.every((table, node) => Number(table[state]) === ((state >> node) & 1))).length;
  need(witnessFixedPoints === maximumFixedPoints, "witnessTruthTables do not attain the enumerated maximum fixed-point count.");
  for (let node = 0; node < n; node += 1) {
    const localRegulators = regulators[node];
    const localOutputs = Array(2 ** localRegulators.length).fill(null);
    for (let state = 0; state < stateCount; state += 1) {
      const assignment = localRegulators.reduce((value, regulator, localIndex) => value | (((state >> regulator.sourceIndex) & 1) << localIndex), 0);
      const output = Number(cert.witnessTruthTables[node][state]);
      need(localOutputs[assignment] === null || localOutputs[assignment] === output, `Witness node ${input.nodes[node]} depends on a variable outside its signed architecture.`);
      localOutputs[assignment] = output;
    }
    const local = localOutputs.map((value) => String(value));
    need(JSON.stringify(local) === JSON.stringify(localChoices[node].find((table) => table === local.join(""))?.split("")), `Witness rule for ${input.nodes[node]} is not essential and monotone with the supplied regulator signs.`);
  }
  return {
    checkedClaim: `Exhaustively enumerated all ${candidateNetworkCount} essential signed-monotone Boolean rule networks for this ${n}-node architecture; the exact sharp maximum is ${maximumFixedPoints} fixed points, attained by the supplied witness.`,
    scope: "The rule class is explicitly defined as local functions that are monotone with each signed edge and essentially depend on every listed regulator. This is an exact maximum only for the supplied architecture and this rule class, with at most 5 nodes, indegree 3, and 50,000 candidate networks; it is not a general graph-family theorem."
  };
}

function maximumSimpleCycleLength(adjacency, component) {
  const members = new Set(component);
  let maximum = 0;
  for (const start of component) {
    const visited = new Set([start]);
    const visit = (current, pathLength) => {
      for (const next of adjacency[current]) {
        if (!members.has(next)) continue;
        if (next === start) {
          maximum = Math.max(maximum, pathLength);
        } else if (!visited.has(next)) {
          visited.add(next);
          visit(next, pathLength + 1);
          visited.delete(next);
        }
      }
    };
    visit(start, 1);
  }
  return maximum;
}

function verifyFiniteSignedAsyncAttractors(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n <= 4, "Signed asynchronous attractor and simple-cycle checks are limited to 1–4 nodes (at most 16 states).");
  need(input.ruleClass === "essential-signed-monotone", "ruleClass must be essential-signed-monotone: each listed regulator is essential and each local rule is monotone with its edge sign.");
  need(input.updateSemantics === "asynchronous", "This claim checks single-node asynchronous updating only.");
  const stateCount = 2 ** n;
  need(Array.isArray(input.truthTables) && input.truthTables.length === n && input.truthTables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `Provide one ${stateCount}-bit truth table per node, indexed by the integer state with node 0 as the least-significant bit.`);
  need(Array.isArray(input.edges) && input.edges.length <= n * n, `edges must contain at most ${n * n} signed interactions.`);

  const nodeIndex = new Map(input.nodes.map((node, index) => [node, index]));
  const seenEdges = new Set();
  const regulators = input.nodes.map(() => []);
  for (const [edgeIndex, edge] of input.edges.entries()) {
    need(Array.isArray(edge) && edge.length === 3, `edges[${edgeIndex}] must be [source, target, sign].`);
    const [source, target, sign] = edge;
    need(nodeIndex.has(source) && nodeIndex.has(target), `edges[${edgeIndex}] references an unknown node.`);
    need(sign === "positive" || sign === "negative", `edges[${edgeIndex}] sign must be positive or negative.`);
    const key = `${source}\0${target}`;
    need(!seenEdges.has(key), `Duplicate signed interaction ${source} → ${target}.`);
    seenEdges.add(key);
    regulators[nodeIndex.get(target)].push({ source, sourceIndex: nodeIndex.get(source), sign });
  }

  for (let target = 0; target < n; target += 1) {
    const localRegulators = regulators[target].sort((a, b) => a.sourceIndex - b.sourceIndex);
    const localOutputs = Array(2 ** localRegulators.length).fill(null);
    for (let state = 0; state < stateCount; state += 1) {
      const assignment = localRegulators.reduce((value, regulator, localIndex) =>
        value | (((state >> regulator.sourceIndex) & 1) << localIndex), 0);
      const output = Number(input.truthTables[target][state]);
      need(localOutputs[assignment] === null || localOutputs[assignment] === output, `Rule for ${input.nodes[target]} depends on an input absent from its signed interaction graph.`);
      localOutputs[assignment] = output;
    }
    need(localOutputs.every((output) => output !== null), `Rule for ${input.nodes[target]} is not defined for every regulator assignment.`);
    for (let regulatorIndex = 0; regulatorIndex < localRegulators.length; regulatorIndex += 1) {
      const regulator = localRegulators[regulatorIndex];
      let essential = false;
      for (let assignment = 0; assignment < localOutputs.length; assignment += 1) {
        if ((assignment >> regulatorIndex) & 1) continue;
        const low = localOutputs[assignment];
        const high = localOutputs[assignment | (1 << regulatorIndex)];
        if (regulator.sign === "positive") need(low <= high, `Rule for ${input.nodes[target]} is not monotone with positive edge ${regulator.source} → ${input.nodes[target]}.`);
        else need(low >= high, `Rule for ${input.nodes[target]} is not monotone with negative edge ${regulator.source} → ${input.nodes[target]}.`);
        if (low !== high) essential = true;
      }
      need(essential, `Signed edge ${regulator.source} → ${input.nodes[target]} is not essential in the supplied rule.`);
    }
  }

  const adjacency = Array.from({ length: stateCount }, (_, state) => {
    const updates = input.nodes.map((_, bit) => Number(input.truthTables[bit][state]));
    const nextStates = [];
    for (let bit = 0; bit < n; bit += 1) {
      if (((state >> bit) & 1) !== updates[bit]) nextStates.push(state ^ (1 << bit));
    }
    return nextStates.length ? nextStates : [state];
  });
  const terminalComponents = stronglyConnectedComponents(adjacency)
    .filter((component) => component.every((state) => adjacency[state].every((next) => component.includes(next))));
  const attractorResults = terminalComponents.map((component) => {
    const attractor = component.map((state) => state.toString(2).padStart(n, "0")).sort();
    return { attractor, maxSimpleCycleLength: maximumSimpleCycleLength(adjacency, component) };
  }).sort((a, b) => a.attractor.join(",").localeCompare(b.attractor.join(",")));
  const attractors = attractorResults.map((result) => result.attractor);
  const maxSimpleCycleLengthsByAttractor = attractorResults.map((result) => result.maxSimpleCycleLength);
  const cyclicAttractorCount = maxSimpleCycleLengthsByAttractor.filter((length) => length > 1).length;
  const maximumSimpleCycle = Math.max(0, ...maxSimpleCycleLengthsByAttractor.filter((length) => length > 1));
  const normalizeAttractors = (xs) => Array.isArray(xs)
    ? JSON.stringify(xs.map((attractor) => [...attractor].sort()).sort((a, b) => a.join(",").localeCompare(b.join(","))))
    : "";
  need(normalizeAttractors(cert?.attractors) === normalizeAttractors(attractors), "Certificate attractors do not match the exact asynchronous terminal-SCC calculation.");
  need(JSON.stringify(cert?.maxSimpleCycleLengthsByAttractor) === JSON.stringify(maxSimpleCycleLengthsByAttractor), "Certificate maxSimpleCycleLengthsByAttractor does not match the exact simple-cycle enumeration for each terminal SCC.");
  need(Number.isSafeInteger(cert?.cyclicAttractorCount) && cert.cyclicAttractorCount === cyclicAttractorCount, "Certificate cyclicAttractorCount does not match the supplied signed network.");
  need(Number.isSafeInteger(cert?.maximumSimpleCycleLength) && cert.maximumSimpleCycleLength === maximumSimpleCycle, "Certificate maximumSimpleCycleLength does not match the exact cycle enumeration.");
  return {
    checkedClaim: `For this ${n}-node sign-consistent Boolean network, exhaustive asynchronous state-graph analysis finds ${attractors.length} terminal SCC attractors, of which ${cyclicAttractorCount} are cyclic; the maximum simple directed cycle length among cyclic SCCs is ${maximumSimpleCycle}.`,
    scope: "Exact for one supplied network with at most 4 nodes. The checker verifies that each truth table depends only on its listed regulators, is monotone with every supplied edge sign, and essentially uses every listed edge; it then exhausts all states, terminal SCCs, and simple cycles. The maximum simple-cycle length is a finite-instance metric, not a universal period bound. This does not establish sharp bounds for graph families, or biological relevance."
  };
}

function hasMotifAvoidantAttractor(nodes, truthTables) {
  const n = nodes.length;
  const attractors = computeFiniteBooleanAttractors(nodes, truthTables, "asynchronous");
  const trapSpaces = [];
  const patternCount = 3 ** n;
  for (let code = 0; code < patternCount; code += 1) {
    let remaining = code;
    const pattern = Array(n);
    for (let node = 0; node < n; node += 1) {
      const digit = remaining % 3;
      remaining = Math.floor(remaining / 3);
      pattern[node] = digit === 0 ? null : digit - 1;
    }
    const fixedMask = pattern.reduce((mask, value, node) => value === null ? mask : mask | (1 << node), 0);
    const fixedValues = pattern.reduce((values, value, node) => value === 1 ? values | (1 << node) : values, 0);
    let isTrap = true;
    for (let state = 0; state < 2 ** n && isTrap; state += 1) {
      if ((state & fixedMask) !== fixedValues) continue;
      for (let node = 0; node < n; node += 1) {
        if (pattern[node] !== null && Number(truthTables[node][state]) !== pattern[node]) {
          isTrap = false;
          break;
        }
      }
    }
    if (isTrap) trapSpaces.push({ fixedMask, fixedValues, stateCount: 2 ** (n - pattern.filter((value) => value !== null).length) });
  }
  const minimalTrapSpaces = [];
  for (const candidate of trapSpaces.sort((a, b) => a.stateCount - b.stateCount || a.fixedMask - b.fixedMask || a.fixedValues - b.fixedValues)) {
    const containedInSmallerTrap = minimalTrapSpaces.some((minimal) =>
      minimal.stateCount < candidate.stateCount &&
      (minimal.fixedMask & candidate.fixedMask) === candidate.fixedMask &&
      (minimal.fixedValues & candidate.fixedMask) === candidate.fixedValues);
    if (!containedInSmallerTrap) minimalTrapSpaces.push(candidate);
  }
  return attractors.some((component) => component.length > 1 && !minimalTrapSpaces.some((space) =>
    component.every((label) => (Number.parseInt(label, 2) & space.fixedMask) === space.fixedValues)));
}

function verifyFiniteUniformMotifAvoidanceProbability(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 1 && n <= 2, "Exact uniform-ensemble motif-avoidance probability is limited to 1–2 Boolean nodes.");
  need(input.ensemble === "uniform-independent-truth-tables", "ensemble must be uniform-independent-truth-tables.");
  need(input.updateSemantics === "asynchronous" && input.fixedPointConvention === "self-loop", "This ensemble claim uses single-node asynchronous updates with self-loops at fixed points.");
  const stateCount = 2 ** n;
  const functionCount = 2 ** stateCount;
  const candidateNetworkCount = functionCount ** n;
  let networksWithMotifAvoidance = 0;
  const tables = Array(n);
  const enumerate = (node) => {
    if (node < n) {
      for (let mask = 0; mask < functionCount; mask += 1) {
        tables[node] = Array.from({ length: stateCount }, (_, state) => String((mask >> state) & 1)).join("");
        enumerate(node + 1);
      }
      return;
    }
    if (hasMotifAvoidantAttractor(input.nodes, tables)) networksWithMotifAvoidance += 1;
  };
  enumerate(0);
  const fraction = `${networksWithMotifAvoidance}/${candidateNetworkCount}`;
  need(cert?.networkCount === candidateNetworkCount, "Certificate networkCount does not match the complete uniform truth-table ensemble.");
  need(cert?.networksWithMotifAvoidance === networksWithMotifAvoidance, "Certificate networksWithMotifAvoidance does not match exhaustive enumeration.");
  need(cert?.probabilityFraction === fraction, "Certificate probabilityFraction does not match the exact ensemble probability.");
  return {
    checkedClaim: `Exhaustively enumerated all ${candidateNetworkCount} Boolean networks on ${n} nodes under the uniform independent truth-table ensemble; ${networksWithMotifAvoidance} have at least one motif-avoidant asynchronous attractor, probability ${fraction}.`,
    scope: "This exact probability uses the uniform distribution over all Boolean truth tables on at most 2 nodes. It does not model a biological-network distribution, imply an asymptotic bound, or explain motif-avoidance rarity in observed biological networks."
  };
}

function projectAttractorStates(attractors, projectedNodeIndices) {
  return attractors.map((component) => [...new Set(component.map((state) => {
    const value = Number.parseInt(state, 2);
    const projected = projectedNodeIndices.reduce((result, nodeIndex, outputIndex) =>
      result | (((value >> nodeIndex) & 1) << outputIndex), 0);
    return projected.toString(2).padStart(projectedNodeIndices.length, "0");
  }))].sort()).sort((a, b) => a.join().localeCompare(b.join()));
}

function verifyFiniteInterventionObservationalEquivalence(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n >= 1 && n <= 8, "Finite intervention-equivalence checks are limited to 1–8 Boolean nodes.");
  need(input.updateSemantics === "asynchronous" && input.fixedPointConvention === "self-loop", "This claim uses single-node asynchronous updates with self-loops at fixed points.");
  need(input.truthTableIndexing === "binary-state-number-node-0-least-significant", "truthTableIndexing must be binary-state-number-node-0-least-significant.");
  const stateCount = 2 ** n;
  for (const [label, tables] of [["networkATruthTables", input.networkATruthTables], ["networkBTruthTables", input.networkBTruthTables]]) {
    need(Array.isArray(tables) && tables.length === n && tables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `${label} must supply one complete truth table per node.`);
  }
  uniqueStrings(input.observedNodes, "observedNodes");
  need(input.observedNodes.length > 0 && input.observedNodes.every((node) => input.nodes.includes(node)), "observedNodes must be a nonempty subset of the network nodes.");
  need(Array.isArray(input.experiments) && input.experiments.length >= 1 && input.experiments.length <= 16, "experiments must contain 1–16 interventions.");
  uniqueStrings(input.experiments.map((experiment) => experiment?.name), "experiment names");
  const observedIndices = input.observedNodes.map((node) => input.nodes.indexOf(node));
  const results = input.experiments.map((experiment, experimentIndex) => {
    need(Array.isArray(experiment?.interventions) && experiment.interventions.length >= 1 && experiment.interventions.length <= n, `experiments[${experimentIndex}].interventions must contain 1–${n} forced node states.`);
    const forced = new Map();
    for (const [interventionIndex, intervention] of experiment.interventions.entries()) {
      need(input.nodes.includes(intervention?.node), `Experiment ${experiment.name} intervention ${interventionIndex} names an unknown node.`);
      need(intervention.value === 0 || intervention.value === 1, `Experiment ${experiment.name} intervention values must be 0 or 1.`);
      need(!forced.has(intervention.node), `Experiment ${experiment.name} forces node ${intervention.node} more than once.`);
      forced.set(intervention.node, intervention.value);
    }
    const response = (baseTables) => {
      const intervenedTables = baseTables.map((table, node) => {
        const value = forced.get(input.nodes[node]);
        return value === undefined ? table : String(value).repeat(stateCount);
      });
      return projectAttractorStates(computeFiniteBooleanAttractors(input.nodes, intervenedTables, "asynchronous"), observedIndices);
    };
    const responseA = response(input.networkATruthTables);
    const responseB = response(input.networkBTruthTables);
    return { name: experiment.name, responseA, responseB, equivalent: JSON.stringify(responseA) === JSON.stringify(responseB) };
  });
  need(Array.isArray(cert?.experimentResults) && cert.experimentResults.length === results.length, "Certificate must include one result for every supplied experiment.");
  for (let i = 0; i < results.length; i += 1) {
    const supplied = cert.experimentResults[i];
    need(supplied?.name === results[i].name, `Certificate experimentResults[${i}] name does not match the input experiment.`);
    need(JSON.stringify(projectAttractorStates(supplied?.responseA, observedIndices.map((_, index) => index))) === JSON.stringify(results[i].responseA), `Certificate responseA is wrong for experiment ${results[i].name}.`);
    need(JSON.stringify(projectAttractorStates(supplied?.responseB, observedIndices.map((_, index) => index))) === JSON.stringify(results[i].responseB), `Certificate responseB is wrong for experiment ${results[i].name}.`);
    need(supplied?.equivalent === results[i].equivalent, `Certificate equivalence result is wrong for experiment ${results[i].name}.`);
  }
  const allExperimentsEquivalent = results.every((result) => result.equivalent);
  need(cert?.allExperimentsEquivalent === allExperimentsEquivalent, "Certificate allExperimentsEquivalent does not match the recomputed experiment results.");
  return {
    checkedClaim: `Recomputed observed terminal-SCC state sets for ${results.length} intervention experiments on both finite networks; their projected attractor data ${allExperimentsEquivalent ? "match in every experiment" : "differ in at least one experiment"}.`,
    scope: "This checks one supplied pair of asynchronous Boolean networks, one fixed finite intervention family, and the stated observed-node projection. It compares projected terminal-attractor state sets, not transient trajectories or noisy response distributions, and does not characterize observational equivalence for network classes."
  };
}

function verifyMotifAvoidantAttractors(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  const n = input.nodes.length;
  need(n <= 8, "Exact motif-avoidance analysis is limited to 8 Boolean nodes (256 states and 6,561 subspaces).");
  need(input.updateSemantics === "asynchronous", "Motif-avoidance analysis requires asynchronous update semantics.");
  need(Array.isArray(input.truthTables) && input.truthTables.length === n, "Provide one truth table per node.");
  const stateCount = 2 ** n;
  need(input.truthTables.every((table) => typeof table === "string" && table.length === stateCount && /^[01]+$/.test(table)), `Each truth table must contain exactly ${stateCount} bits, indexed by the binary state number.`);

  const adjacency = Array.from({ length: stateCount }, (_, state) => {
    const nextStates = [];
    for (let node = 0; node < n; node += 1) {
      const current = (state >> node) & 1;
      if (Number(input.truthTables[node][state]) !== current) nextStates.push(state ^ (1 << node));
    }
    return nextStates.length ? nextStates : [state];
  });
  const components = stronglyConnectedComponents(adjacency);
  const attractors = components
    .filter((component) => {
      const members = new Set(component);
      return component.every((state) => adjacency[state].every((to) => members.has(to)));
    })
    .map((component) => component.map((state) => state.toString(2).padStart(n, "0")).sort());
  const normalizeAttractors = (value) => {
    need(Array.isArray(value) && value.every((component) => Array.isArray(component) && component.every((state) => typeof state === "string")), "Attractor certificates must be arrays of state-label arrays.");
    return value.map((component) => [...component].sort()).sort((a, b) => a.join().localeCompare(b.join()));
  };

  const trapSpaces = [];
  const pattern = Array(n).fill("*");
  const enumerate = (index) => {
    if (index < n) {
      for (const value of ["*", "0", "1"]) {
        pattern[index] = value;
        enumerate(index + 1);
      }
      return;
    }
    const fixedMask = pattern.reduce((mask, value, i) => value === "*" ? mask : mask | (1 << (n - 1 - i)), 0);
    const fixedValues = pattern.reduce((values, value, i) => value === "1" ? values | (1 << (n - 1 - i)) : values, 0);
    let isTrap = true;
    for (let state = 0; state < stateCount && isTrap; state += 1) {
      if ((state & fixedMask) !== fixedValues) continue;
      for (let node = 0; node < n; node += 1) {
        const labelIndex = n - 1 - node;
        if (pattern[labelIndex] !== "*" && input.truthTables[node][state] !== pattern[labelIndex]) {
          isTrap = false;
          break;
        }
      }
    }
    if (isTrap) trapSpaces.push({ pattern: pattern.join(""), fixedMask, fixedValues, stateCount: 2 ** (n - pattern.filter((value) => value !== "*").length) });
  };
  enumerate(0);

  const minimalTrapSpaces = [];
  for (const candidate of trapSpaces.sort((a, b) => a.stateCount - b.stateCount || a.pattern.localeCompare(b.pattern))) {
    const containsSmallerTrap = minimalTrapSpaces.some((minimal) =>
      minimal.stateCount < candidate.stateCount &&
      (minimal.fixedMask & candidate.fixedMask) === candidate.fixedMask &&
      (minimal.fixedValues & candidate.fixedMask) === candidate.fixedValues);
    if (!containsSmallerTrap) minimalTrapSpaces.push(candidate);
  }
  const minimalPatterns = minimalTrapSpaces.map((space) => space.pattern).sort();
  const motifAvoidantAttractors = attractors.filter((component) => component.length > 1 && !minimalTrapSpaces.some((space) => {
    const mask = space.fixedMask;
    return component.every((label) => {
      const state = Number.parseInt(label, 2);
      return (state & mask) === space.fixedValues;
    });
  }));

  need(JSON.stringify(normalizeAttractors(cert?.attractors)) === JSON.stringify(normalizeAttractors(attractors)), "Certificate attractors do not match the exhaustive asynchronous closed-SCC calculation.");
  need(Array.isArray(cert?.minimalTrapSpaces) && cert.minimalTrapSpaces.every((value) => typeof value === "string") && JSON.stringify([...cert.minimalTrapSpaces].sort()) === JSON.stringify(minimalPatterns), "Certificate minimalTrapSpaces do not match the exact inclusion-minimal trap-space set.");
  need(JSON.stringify(normalizeAttractors(cert?.motifAvoidantAttractors)) === JSON.stringify(normalizeAttractors(motifAvoidantAttractors)), "Certificate motifAvoidantAttractors do not match the recomputed complex attractors outside every minimal trap space.");

  return {
    checkedClaim: `Exhaustively checked all ${stateCount} states and ${3 ** n} subspaces: found ${attractors.length} asynchronous attractor SCCs, ${minimalPatterns.length} inclusion-minimal trap spaces, and ${motifAvoidantAttractors.length} motif-avoidant attractors.`,
    scope: "Exact only for the supplied Boolean truth tables under single-node asynchronous updating, with at most 8 nodes. A motif-avoidant attractor is a terminal SCC with more than one state that is not contained in any inclusion-minimal trap-space cube. This does not characterize arbitrary network architectures, prove a general rarity result, or analyze node-reduction semantics."
  };
}

function verifyEvolutionOperators(input, cert, envelope) {
  if (envelope.claimType === "finite-polynomial-generator-moment-closure") {
    return verifyFinitePolynomialGeneratorMomentClosure(input, cert);
  }
  if (envelope.claimType === "finite-mixed-operator-derivative") {
    return verifyFiniteMixedOperatorDerivative(input, cert);
  }
  if (envelope.claimType === "finite-wright-fisher-hitting-time-comparison") {
    return verifyFiniteWrightFisherHittingTimeComparison(input, cert);
  }
  if (envelope.claimType === "finite-wright-fisher-spectrum-comparison") {
    return verifyFiniteWrightFisherSpectrumComparison(input, cert);
  }
  if (envelope.claimType === "finite-adaptive-walk-accessibility") {
    return verifyFiniteAdaptiveWalkAccessibility(input, cert);
  }
  if (envelope.claimType === "finite-binary-landscape-epistasis-peak-bound") {
    return verifyFiniteBinaryLandscapeEpistasisPeakBound(input, cert);
  }
  const matrix = qmatrix(input.matrix);
  const n = matrix.length;
  need(n <= MAX_DIM && matrix.every((row) => row.length === n), `Operator matrix must be square and at most ${MAX_DIM} by ${MAX_DIM}.`);
  const v = vector(cert?.eigenvector, n, "eigenvector");
  need(v.some((x) => !isZero(x)), "Eigenvector must be nonzero.");
  const lambda = q(cert?.eigenvalue);
  const verified = matrix.map((row) => qsum(row.map((entry, j) => mul(entry, v[j]))));
  need(sameVector(verified, v.map((x) => mul(lambda, x))), "The supplied vector is not an exact eigenvector for the stated eigenvalue.");
  if (envelope.claimType === "positive-eigenpair") need(v.every((x) => cmp(x, q0()) > 0), "A positive-eigenpair claim requires every vector entry to be positive.");
  return { checkedClaim: `Exact eigenpair verified for the supplied ${n}×${n} rational matrix at eigenvalue ${qstr(lambda)}.`, scope: "This proves an eigenpair for the finite matrix only; it does not prove spectral optimality, a Perron theorem, or an infinite-operator limit." };
}

function verifyFinitePolynomialGeneratorMomentClosure(input, cert) {
  uniqueStrings(input.variables, "variables");
  const n = input.variables.length;
  need(n <= 6, "The polynomial generator checker is limited to 6 variables.");
  const parseExponent = (value, label, maxCoordinate = 8, maxTotal = 12) => {
    need(Array.isArray(value) && value.length === n, `${label} must have ${n} exponents.`);
    need(value.every((power) => Number.isSafeInteger(power) && power >= 0 && power <= maxCoordinate), `${label} exponents must be integers from 0 through ${maxCoordinate}.`);
    need(value.reduce((sum, power) => sum + power, 0) <= maxTotal, `${label} total degree exceeds ${maxTotal}.`);
    return value;
  };
  const keyOf = (exponents) => exponents.join(",");
  const addTerm = (polynomial, exponents, coefficient) => {
    const key = keyOf(exponents);
    const value = add(polynomial.get(key) || q0(), coefficient);
    if (isZero(value)) polynomial.delete(key);
    else polynomial.set(key, value);
  };
  const parseTerms = (terms, label, maxCoordinate = 8, maxTotal = 12) => {
    need(Array.isArray(terms) && terms.length <= 128, `${label} must have at most 128 terms.`);
    const polynomial = new Map();
    for (const [index, term] of terms.entries()) {
      const exponents = parseExponent(term?.exponents, `${label}[${index}]`, maxCoordinate, maxTotal);
      addTerm(polynomial, exponents, q(term?.coefficient));
    }
    return polynomial;
  };
  need(Array.isArray(input.drift) && input.drift.length === n, `drift must have one polynomial per variable (${n}).`);
  const drift = input.drift.map((terms, i) => parseTerms(terms, `drift[${i}]`));
  need(Array.isArray(input.diffusion) && input.diffusion.length <= n * (n + 1) / 2, "diffusion must list at most one polynomial for each upper-triangular entry.");
  const diffusion = [];
  const diffusionPairs = new Set();
  for (const [index, entry] of input.diffusion.entries()) {
    need(Number.isSafeInteger(entry?.i) && Number.isSafeInteger(entry?.j) && entry.i >= 0 && entry.i <= entry.j && entry.j < n, `diffusion[${index}] must use indices 0 ≤ i ≤ j < ${n}.`);
    const pair = `${entry.i},${entry.j}`;
    need(!diffusionPairs.has(pair), `diffusion entry ${pair} is duplicated.`);
    diffusionPairs.add(pair);
    diffusion.push({ i: entry.i, j: entry.j, terms: parseTerms(entry.terms, `diffusion[${index}].terms`) });
  }
  need(Array.isArray(input.basis) && input.basis.length > 0 && input.basis.length <= 32, "basis must contain 1–32 monomials.");
  const basis = input.basis.map((exponents, i) => parseExponent(exponents, `basis[${i}]`));
  const basisKeys = basis.map(keyOf);
  need(new Set(basisKeys).size === basisKeys.length, "basis monomials must be unique.");
  const basisSet = new Set(basisKeys);

  const expectedImages = basis.map((alpha) => {
    const image = new Map();
    for (let i = 0; i < n; i += 1) {
      if (alpha[i] === 0) continue;
      for (const [key, coefficient] of drift[i]) {
        const exponents = key.split(",").map((power, j) => Number(power) + alpha[j]);
        exponents[i] -= 1;
        addTerm(image, exponents, mul(coefficient, q(alpha[i])));
      }
    }
    for (const entry of diffusion) {
      const { i, j } = entry;
      const multiplier = i === j
        ? div(q(alpha[i] * (alpha[i] - 1)), q(2))
        : q(alpha[i] * alpha[j]);
      if (isZero(multiplier)) continue;
      for (const [key, coefficient] of entry.terms) {
        const exponents = key.split(",").map((power, k) => Number(power) + alpha[k]);
        exponents[i] -= 1;
        exponents[j] -= 1;
        addTerm(image, exponents, mul(coefficient, multiplier));
      }
    }
    return image;
  });

  need(Array.isArray(cert?.images) && cert.images.length === basis.length, `certificate.images must give one exact generator image per basis monomial (${basis.length}).`);
  for (const [i, expected] of expectedImages.entries()) {
    const submitted = parseTerms(cert.images[i]?.terms, `certificate.images[${i}].terms`, 16, 24);
    need(submitted.size === expected.size && [...expected].every(([key, coefficient]) => submitted.has(key) && eq(submitted.get(key), coefficient)), `The submitted generator image for basis monomial ${basis[i].join(",")} is not exact.`);
    for (const key of expected.keys()) {
      need(basisSet.has(key), `The supplied moment span is not closed: L(x^${basis[i].join(",")}) contains x^${key} outside the basis.`);
    }
  }
  return {
    checkedClaim: `Verified exact closure under the supplied rational polynomial differential operator for ${basis.length} monomial observables in ${n} variables.`,
    scope: "This is an exact algebra check for the supplied drift, diffusion coefficients, and finite monomial basis. It does not check that the operator is a valid Wright–Fisher or biological generator, that a diffusion matrix is positive semidefinite, that coordinates respect the allele-frequency simplex, or that any finite basis closes for a general selected multilocus model."
  };
}

function verifyFiniteMixedOperatorDerivative(input, cert) {
  const matrix2 = (value, label) => {
    const matrix = qmatrix(value);
    need(matrix.length === 2 && matrix.every((row) => row.length === 2), `${label} must be a 2×2 rational matrix.`);
    need(matrix.every((row) => row.every((entry) => cmp(entry, q0()) >= 0)), `${label} must be nonnegative.`);
    need(matrix.every((row) => eq(qsum(row), q1())), `${label} must be row-stochastic.`);
    need(cmp(matrix[0][1], q0()) > 0 && cmp(matrix[1][0], q0()) > 0, `${label} must be irreducible.`);
    return matrix;
  };
  const a = matrix2(input.operatorA, "operatorA");
  const b = matrix2(input.operatorB, "operatorB");
  const fitness = vector(input.fitnessWeights, 2, "fitnessWeights");
  need(fitness.every((value) => cmp(value, q0()) > 0), "fitnessWeights must be strictly positive.");
  need(!eq(fitness[0], fitness[1]), "fitnessWeights must be nonconstant.");
  const mu = q(input.intensity);
  need(cmp(mu, q0()) >= 0 && cmp(mu, q1()) <= 0, "intensity must lie in [0,1].");

  const oneMinusMu = sub(q1(), mu);
  const mix = (i, j) => add(mul(oneMinusMu, a[i][j]), mul(mu, b[i][j]));
  const m00 = mix(0, 0), m01 = mix(0, 1), m10 = mix(1, 0), m11 = mix(1, 1);
  const trace = add(mul(m00, fitness[0]), mul(m11, fitness[1]));
  const fitnessProduct = mul(fitness[0], fitness[1]);
  const determinant = mul(sub(mul(m00, m11), mul(m01, m10)), fitnessProduct);
  const discriminant = sub(mul(trace, trace), mul(q(4), determinant));
  need(cmp(discriminant, q0()) > 0, "The Perron eigenvalue must be simple; computed discriminant is not positive.");

  const delta00 = sub(b[0][0], a[0][0]);
  const delta10 = sub(b[1][0], a[1][0]);
  const traceDerivative = sub(mul(delta00, fitness[0]), mul(delta10, fitness[1]));
  const determinantDerivative = mul(sub(delta00, delta10), fitnessProduct);
  const radicalTerm = sub(mul(trace, traceDerivative), mul(q(2), determinantDerivative));

  // For λ=(trace+sqrt(discriminant))/2, sign(λ′) equals
  // sign(trace′*sqrt(discriminant)+radicalTerm). Compare its terms by exact squares.
  const traceSign = cmp(traceDerivative, q0());
  const radicalSign = cmp(radicalTerm, q0());
  let derivativeSign;
  if (traceSign === 0) derivativeSign = radicalSign;
  else if (radicalSign === 0 || traceSign === radicalSign) derivativeSign = traceSign;
  else {
    const squareComparison = cmp(mul(mul(traceDerivative, traceDerivative), discriminant), mul(radicalTerm, radicalTerm));
    derivativeSign = traceSign > 0 ? squareComparison : -squareComparison;
  }
  const signName = derivativeSign < 0 ? "negative" : derivativeSign > 0 ? "positive" : "zero";
  need(cert?.derivativeSign === signName, `Perron spectral-radius derivative is exactly ${signName} at the supplied intensity.`);
  return {
    checkedClaim: `For the supplied irreducible 2×2 row-stochastic operators and positive nonconstant fitness weights, the exact derivative of ρ(((1−μ)A+μB)W) is ${signName} at μ=${qstr(mu)}.`,
    scope: "This checks one rational intensity for one 2×2 finite matrix pair. It can verify a pointwise derivative sign or counterexample witness, but it does not prove monotonicity on an interval, classify higher-dimensional operators, check a two-intensity product, or settle either general Altenberg open question."
  };
}

function characteristicPolynomial(matrix) {
  const n = matrix.length;
  let b = matrix.map((_, i) => matrix.map((__, j) => q(i === j ? 1 : 0)));
  const coefficients = [q1()];
  for (let k = 1; k <= n; k += 1) {
    const product = matrix.map((row) => b[0].map((_, j) => qsum(row.map((value, t) => mul(value, b[t][j])))));
    const trace = qsum(product.map((row, i) => row[i]));
    const coefficient = neg(div(trace, q(k)));
    coefficients.push(coefficient);
    b = product.map((row, i) => row.map((value, j) => i === j ? add(value, coefficient) : value));
  }
  return coefficients;
}

function verifyFiniteAdaptiveWalkAccessibility(input, cert) {
  uniqueStrings(input.genotypes, "genotypes");
  const genotypes = input.genotypes;
  const count = genotypes.length;
  need(count <= 256, "Exact adaptive-walk analysis is limited to 256 genotypes.");
  const symbols = genotypes.map((genotype) => [...genotype]);
  const loci = symbols[0].length;
  need(loci >= 1 && loci <= 16 && symbols.every((genotype) => genotype.length === loci), "Every genotype must use the same 1–16 loci.");
  const alleles = Array.from({ length: loci }, (_, locus) => [...new Set(symbols.map((genotype) => genotype[locus]))]);
  let completeSize = 1;
  for (const locusAlleles of alleles) {
    completeSize *= locusAlleles.length;
    need(completeSize <= 256, "The complete Cartesian genotype space exceeds the 256-genotype checker limit.");
  }
  need(completeSize === count, "genotypes must list the complete Cartesian product of the observed allele sets.");
  const fitnesses = vector(input.fitnesses, count, "fitnesses");
  const neighbors = symbols.map((genotype, i) => symbols.flatMap((other, j) => {
    if (i === j) return [];
    let differences = 0;
    for (let locus = 0; locus < loci; locus += 1) if (genotype[locus] !== other[locus]) differences += 1;
    return differences === 1 ? [j] : [];
  }));
  let globalFitness = fitnesses[0];
  for (const fitness of fitnesses.slice(1)) if (cmp(fitness, globalFitness) > 0) globalFitness = fitness;
  const globalOptima = fitnesses.map((fitness, i) => eq(fitness, globalFitness) ? i : -1).filter((i) => i >= 0);
  const probability = Array.from({ length: count }, () => q0());
  const accessible = Array.from({ length: count }, () => false);
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => cmp(fitnesses[b], fitnesses[a]));
  const globalSet = new Set(globalOptima);
  for (const genotype of order) {
    if (globalSet.has(genotype)) {
      probability[genotype] = q1();
      accessible[genotype] = true;
      continue;
    }
    const improving = neighbors[genotype].filter((next) => cmp(fitnesses[next], fitnesses[genotype]) > 0);
    if (improving.length === 0) continue;
    probability[genotype] = div(qsum(improving.map((next) => probability[next])), q(improving.length));
    accessible[genotype] = improving.some((next) => accessible[next]);
  }
  const accessibleGenotypes = genotypes.filter((_, i) => accessible[i]);
  const accessibilityFraction = div(q(accessibleGenotypes.length), q(count));
  const meanHitProbability = div(qsum(probability), q(count));
  need(Array.isArray(cert?.accessibleGenotypes) && cert.accessibleGenotypes.length === accessibleGenotypes.length && cert.accessibleGenotypes.every((genotype, i) => genotype === accessibleGenotypes[i]),
    `accessibleGenotypes must list exactly the states with at least one strictly improving path to a global optimum: ${accessibleGenotypes.join(", ")}.`);
  need(eq(q(cert?.accessibilityFraction), accessibilityFraction), `accessibilityFraction is incorrect; recomputed exact value is ${qstr(accessibilityFraction)}.`);
  need(eq(q(cert?.meanUniformImprovingWalkHitProbability), meanHitProbability), `meanUniformImprovingWalkHitProbability is incorrect; recomputed exact value is ${qstr(meanHitProbability)}.`);
  const claimedProbabilities = vector(cert?.perGenotypeUniformHitProbabilities, count, "perGenotypeUniformHitProbabilities");
  need(sameVector(claimedProbabilities, probability), `perGenotypeUniformHitProbabilities is incorrect; recomputed exact values are [${probability.map(qstr).join(", ")}].`);
  return {
    checkedClaim: `For this complete ${count}-genotype landscape, ${accessibleGenotypes.length}/${count} genotypes have at least one strictly uphill path to a global optimum; under uniform choice among improving neighbors and a uniform random start, the exact hit probability is ${qstr(meanHitProbability)}.`,
    scope: "Exact finite landscape only. The path-existence fraction follows the GraphFLA accessibility definition; the separate hitting probability uses the explicitly chosen uniform-improving-neighbor rule. It establishes no asymptotic law, general landscape classification, or biological dynamics beyond these definitions."
  };
}

function verifyFiniteBinaryLandscapeEpistasisPeakBound(input, cert) {
  uniqueStrings(input.genotypes, "genotypes");
  const genotypes = input.genotypes;
  const loci = [...genotypes[0]].length;
  need(loci >= 1 && loci <= 8, "Exact binary landscape analysis is limited to 1–8 loci.");
  need(genotypes.length === 2 ** loci && genotypes.every((genotype) => /^[01]+$/.test(genotype) && [...genotype].length === loci), "genotypes must list every binary sequence of one common length.");
  const genotypeIndex = new Map(genotypes.map((genotype, index) => [genotype, index]));
  need(genotypeIndex.size === genotypes.length, "genotypes must not contain duplicates.");
  const genotypeForMask = (mask) => Array.from({ length: loci }, (_, position) => mask & (1 << (loci - position - 1)) ? "1" : "0").join("");
  for (let mask = 0; mask < 2 ** loci; mask += 1) need(genotypeIndex.has(genotypeForMask(mask)), "genotypes must be the complete binary hypercube.");
  const fitnesses = vector(input.fitnesses, genotypes.length, "fitnesses");
  const fitnessByGenotype = new Map(genotypes.map((genotype, i) => [genotype, fitnesses[i]]));
  const neighbors = genotypes.map((genotype) => Array.from({ length: loci }, (_, position) => `${genotype.slice(0, position)}${genotype[position] === "0" ? "1" : "0"}${genotype.slice(position + 1)}`));
  for (const [i, genotype] of genotypes.entries()) {
    for (const neighbor of neighbors[i]) need(!eq(fitnessByGenotype.get(genotype), fitnessByGenotype.get(neighbor)), `The cited bound requires no neutral single mutations; ${genotype} and ${neighbor} have equal fitness.`);
  }
  const peaks = genotypes.filter((genotype, i) => neighbors[i].every((neighbor) => cmp(fitnessByGenotype.get(genotype), fitnessByGenotype.get(neighbor)) > 0));
  const hammingDistance = (left, right) => [...left].reduce((distance, bit, i) => distance + Number(bit !== right[i]), 0);
  let reciprocalSignInteractions = 0;
  for (let i = 0; i < genotypes.length; i += 1) {
    for (let j = i + 1; j < genotypes.length; j += 1) {
      if (hammingDistance(genotypes[i], genotypes[j]) !== 2) continue;
      const commonNeighbors = neighbors[i].filter((neighbor) => hammingDistance(neighbor, genotypes[j]) === 1);
      need(commonNeighbors.length === 2, "Internal hypercube adjacency calculation failed.");
      const lower = commonNeighbors.every((neighbor) =>
        cmp(fitnessByGenotype.get(genotypes[i]), fitnessByGenotype.get(neighbor)) > 0 &&
        cmp(fitnessByGenotype.get(genotypes[j]), fitnessByGenotype.get(neighbor)) > 0);
      if (lower) reciprocalSignInteractions += 1;
    }
  }
  const bitCount = (mask) => {
    let count = 0;
    for (let value = mask; value > 0; value &= value - 1) count += 1;
    return count;
  };
  const mobiusCoefficients = [];
  for (let mask = 0; mask < 2 ** loci; mask += 1) {
    let coefficient = q0();
    for (let subset = mask; ; subset = (subset - 1) & mask) {
      const term = fitnessByGenotype.get(genotypeForMask(subset));
      coefficient = (bitCount(mask) - bitCount(subset)) % 2 === 0 ? add(coefficient, term) : sub(coefficient, term);
      if (subset === 0) break;
    }
    mobiusCoefficients.push(coefficient);
  }
  const maxEpistasisOrder = mobiusCoefficients.reduce((maximum, coefficient, mask) =>
    bitCount(mask) >= 2 && !isZero(coefficient) ? Math.max(maximum, bitCount(mask)) : maximum, 0);
  need(reciprocalSignInteractions >= peaks.length - 1,
    `The cited corrected binary-landscape theorem requires at least ${Math.max(0, peaks.length - 1)} reciprocal sign interactions for ${peaks.length} peaks; recomputed ${reciprocalSignInteractions}.`);
  need(cert?.localPeakCount === peaks.length, `localPeakCount is incorrect; recomputed ${peaks.length}.`);
  need(cert?.reciprocalSignInteractionCount === reciprocalSignInteractions, `reciprocalSignInteractionCount is incorrect; recomputed ${reciprocalSignInteractions}.`);
  need(cert?.maxEpistasisOrder === maxEpistasisOrder, `maxEpistasisOrder is incorrect; recomputed ${maxEpistasisOrder}.`);
  const claimedCoefficients = vector(cert?.mobiusCoefficients, 2 ** loci, "mobiusCoefficients");
  need(sameVector(claimedCoefficients, mobiusCoefficients), `mobiusCoefficients are incorrect; recomputed [${mobiusCoefficients.map(qstr).join(", ")}].`);
  return {
    checkedClaim: `Recomputed ${peaks.length} strict local peaks, ${reciprocalSignInteractions} reciprocal sign-epistatic pairs, and maximum nonzero Möbius interaction order ${maxEpistasisOrder} for this ${loci}-locus binary landscape; the corrected bound ${reciprocalSignInteractions} ≥ ${peaks.length}−1 holds.`,
    scope: "Exact finite binary landscape only, with no equal-fitness single-mutant neighbors. The Möbius order is computed from the supplied binary fitness table. This checks one instance of the corrected peak/RSE bound; it does not prove the general theorem or give a classification for other interaction structures."
  };
}

function verifyFiniteWrightFisherSpectrumComparison(input, cert) {
  uniqueStrings(input.genotypes, "genotypes");
  const n = input.genotypes.length;
  need(n <= 6, "This exact spectrum checker is limited to 6 genotypes.");
  const fitnesses = vector(input.fitnesses, n, "fitnesses");
  need(fitnesses.every((fitness) => cmp(fitness, q0()) > 0), "All genotype fitnesses must be strictly positive.");
  need(Number.isSafeInteger(input.populationSize) && input.populationSize >= 1 && input.populationSize <= 32, "populationSize must be an integer from 1 to 32.");
  const transmission = qmatrix(input.transmissionMatrix);
  need(transmission.length === n && transmission.every((row) => row.length === n), `transmissionMatrix must be ${n}×${n}.`);
  for (let parent = 0; parent < n; parent += 1) {
    const column = transmission.map((row) => row[parent]);
    need(column.every((probability) => cmp(probability, q0()) >= 0) && eq(qsum(column), q1()), `Transmission column ${parent} must contain nonnegative probabilities summing exactly to 1.`);
  }
  const chooseCount = (total, parts, limit) => {
    let value = 1n;
    for (let i = 1; i < parts; i += 1) {
      value = value * BigInt(total + i) / BigInt(i);
      if (value > BigInt(limit)) return limit + 1;
    }
    return Number(value);
  };
  need(chooseCount(input.populationSize, n, 24) <= 24, "The exact Wright–Fisher state space exceeds the 24-state checker limit.");
  const populations = [];
  const enumerate = (prefix, remaining, slots) => {
    if (slots === 1) { populations.push([...prefix, remaining]); return; }
    for (let count = 0; count <= remaining; count += 1) enumerate([...prefix, count], remaining - count, slots - 1);
  };
  enumerate([], input.populationSize, n);
  const factorials = [1n];
  for (let i = 1; i <= input.populationSize; i += 1) factorials[i] = factorials[i - 1] * BigInt(i);
  const power = (base, exponent) => {
    let result = q1();
    for (let i = 0; i < exponent; i += 1) result = mul(result, base);
    return result;
  };
  const transition = populations.map((population) => {
    const totalFitness = qsum(population.map((count, i) => mul(q(count), fitnesses[i])));
    const selectedParents = population.map((count, i) => div(mul(q(count), fitnesses[i]), totalFitness));
    const offspring = transmission.map((row) => qsum(row.map((probability, parent) => mul(probability, selectedParents[parent]))));
    return populations.map((next) => {
      let coefficient = factorials[input.populationSize];
      for (const count of next) coefficient /= factorials[count];
      let probability = q(coefficient.toString());
      for (let i = 0; i < n; i += 1) probability = mul(probability, power(offspring[i], next[i]));
      return probability;
    });
  });
  need(transition.every((row) => eq(qsum(row), q1())), "Generated Wright–Fisher transition rows do not sum exactly to 1.");
  const operator = transmission.map((row) => row.map((entry, parent) => mul(entry, fitnesses[parent])));
  const operatorPolynomial = characteristicPolynomial(operator);
  const populationPolynomial = characteristicPolynomial(transition);
  const claimedOperator = vector(cert?.operatorCharacteristicPolynomial, n + 1, "operatorCharacteristicPolynomial");
  const claimedPopulation = vector(cert?.populationCharacteristicPolynomial, populations.length + 1, "populationCharacteristicPolynomial");
  need(sameVector(claimedOperator, operatorPolynomial), `operatorCharacteristicPolynomial is incorrect; recomputed coefficients are [${operatorPolynomial.map(qstr).join(", ")}].`);
  need(sameVector(claimedPopulation, populationPolynomial), `populationCharacteristicPolynomial is incorrect; recomputed coefficients are [${populationPolynomial.map(qstr).join(", ")}].`);
  return {
    checkedClaim: `Reconstructed the deterministic ${n}×${n} operator TW and the ${populations.length}×${populations.length} Wright–Fisher transition matrix M, then verified both exact characteristic polynomials.`,
    scope: "The characteristic polynomials give the exact eigenvalue multisets for this one rational fitness/transmission instance and population size. This does not establish a general spectral relationship, a limit as population size grows, or rapid hitting-time bounds."
  };
}

function verifyFiniteWrightFisherHittingTimeComparison(input, cert) {
  uniqueStrings(input.genotypes, "genotypes");
  const genotypeCount = input.genotypes.length;
  need(genotypeCount <= 6, "This exact Wright–Fisher checker is limited to 6 genotypes.");
  const fitnesses = vector(input.fitnesses, genotypeCount, "fitnesses");
  need(fitnesses.every((fitness) => cmp(fitness, q0()) > 0), "All genotype fitnesses must be strictly positive.");
  need(Number.isSafeInteger(input.populationSize) && input.populationSize >= 1 && input.populationSize <= 32, "populationSize must be an integer from 1 to 32.");
  const chooseCount = (n, k, limit) => {
    k = Math.min(k, n - k);
    let value = 1n;
    for (let i = 1; i <= k; i += 1) {
      value = value * BigInt(n - k + i) / BigInt(i);
      if (value > BigInt(limit)) return limit + 1;
    }
    return Number(value);
  };
  const stateCount = chooseCount(input.populationSize + genotypeCount - 1, genotypeCount - 1, 24);
  need(stateCount <= 24, "The exact population state space exceeds the 24-state checker limit.");

  const populations = [];
  const enumerate = (prefix, remaining, slots) => {
    if (slots === 1) { populations.push([...prefix, remaining]); return; }
    for (let count = 0; count <= remaining; count += 1) enumerate([...prefix, count], remaining - count, slots - 1);
  };
  enumerate([], input.populationSize, genotypeCount);
  const initial = input.initialPopulation;
  need(Array.isArray(initial) && initial.length === genotypeCount && initial.every((count) => Number.isSafeInteger(count) && count >= 0), "initialPopulation must be a nonnegative integer count for each genotype.");
  need(initial.reduce((sum, count) => sum + count, 0) === input.populationSize, "initialPopulation counts must sum to populationSize.");
  const initialIndex = populations.findIndex((population) => population.every((count, i) => count === initial[i]));
  need(initialIndex >= 0, "initialPopulation is not in the generated population state space.");
  const bestFitness = fitnesses.reduce((best, value) => cmp(value, best) > 0 ? value : best, fitnesses[0]);
  const globallyOptimalGenotypes = fitnesses.map((value, i) => eq(value, bestFitness) ? i : -1).filter((i) => i >= 0);
  const isTargetPopulation = populations.map((population) => globallyOptimalGenotypes.some((i) => population[i] > 0));

  maxSize(input.operators, 8, "operators");
  need(input.operators.length >= 2, "At least two candidate transmission operators are required for a comparison.");
  const names = input.operators.map((operator) => operator?.name);
  uniqueStrings(names, "operator names");
  const factorials = [1n];
  for (let i = 1; i <= input.populationSize; i += 1) factorials[i] = factorials[i - 1] * BigInt(i);
  const power = (base, exponent) => {
    let result = q1();
    for (let i = 0; i < exponent; i += 1) result = mul(result, base);
    return result;
  };
  const multinomial = (probabilities, counts) => {
    let coefficient = factorials[input.populationSize];
    for (const count of counts) coefficient /= factorials[count];
    let probability = q(coefficient.toString());
    for (let i = 0; i < probabilities.length; i += 1) probability = mul(probability, power(probabilities[i], counts[i]));
    return probability;
  };
  const expectedTimes = [];
  for (const operator of input.operators) {
    const transmission = qmatrix(operator.transmissionMatrix);
    need(transmission.length === genotypeCount && transmission.every((row) => row.length === genotypeCount), `Operator ${operator.name} transmissionMatrix must be ${genotypeCount}×${genotypeCount}.`);
    for (let parent = 0; parent < genotypeCount; parent += 1) {
      const column = transmission.map((row) => row[parent]);
      need(column.every((probability) => cmp(probability, q0()) >= 0) && eq(qsum(column), q1()), `Operator ${operator.name} column ${parent} must contain nonnegative probabilities summing exactly to 1.`);
    }
    const transition = populations.map((population) => {
      const totalFitness = qsum(population.map((count, i) => mul(q(count), fitnesses[i])));
      const selectedParentProbabilities = population.map((count, i) => div(mul(q(count), fitnesses[i]), totalFitness));
      const offspringProbabilities = transmission.map((row) => qsum(row.map((probability, parent) => mul(probability, selectedParentProbabilities[parent]))));
      return populations.map((offspringCounts) => multinomial(offspringProbabilities, offspringCounts));
    });
    need(transition.every((row) => eq(qsum(row), q1())), `Generated Wright–Fisher transition rows for ${operator.name} do not sum exactly to 1.`);

    if (isTargetPopulation[initialIndex]) { expectedTimes.push(q0()); continue; }
    const reachable = new Set([initialIndex]);
    const queue = [initialIndex];
    while (queue.length) {
      const from = queue.shift();
      for (let to = 0; to < stateCount; to += 1) {
        if (!isTargetPopulation[to] && cmp(transition[from][to], q0()) > 0 && !reachable.has(to)) {
          reachable.add(to);
          queue.push(to);
        }
      }
    }
    const transientStates = [...reachable].sort((a, b) => a - b);
    const position = new Map(transientStates.map((state, i) => [state, i]));
    const adjacency = transientStates.map((state) => transientStates
      .filter((next) => cmp(transition[state][next], q0()) > 0)
      .map((next) => position.get(next)));
    const components = stronglyConnectedComponents(adjacency);
    const hasNonHittingClosedClass = components.some((component) => {
      const componentSet = new Set(component.map((index) => transientStates[index]));
      return component.every((index) => {
        const state = transientStates[index];
        return transition[state].every((probability, next) => cmp(probability, q0()) === 0 || componentSet.has(next));
      });
    });
    if (hasNonHittingClosedClass) { expectedTimes.push(null); continue; }
    const system = transientStates.map((state, i) => transientStates.map((next, j) => sub(q(i === j ? 1 : 0), transition[state][next])));
    const times = solveLinear(system, transientStates.map(() => q1()));
    expectedTimes.push(times[position.get(initialIndex)]);
  }

  const finite = expectedTimes.map((time, i) => time === null ? -1 : i).filter((i) => i >= 0);
  need(finite.length > 0, "At least one candidate operator must have finite expected time to reach a globally fittest genotype.");
  const minimum = finite.map((i) => expectedTimes[i]).reduce((best, value) => cmp(value, best) < 0 ? value : best);
  const winners = names.filter((_, i) => expectedTimes[i] !== null && eq(expectedTimes[i], minimum)).sort();
  need(Array.isArray(cert?.expectedHittingTimes) && cert.expectedHittingTimes.length === input.operators.length, "expectedHittingTimes must list every candidate operator in input order.");
  for (let i = 0; i < input.operators.length; i += 1) {
    const entry = cert.expectedHittingTimes[i];
    need(entry?.operator === names[i], `expectedHittingTimes entry ${i} must name ${names[i]}.`);
    if (expectedTimes[i] === null) need(entry.expectedSteps === null, `Expected time for ${names[i]} must be null because its chain has a reachable non-hitting closed class.`);
    else need(eq(q(entry.expectedSteps), expectedTimes[i]), `Expected time for ${names[i]} is incorrect; recomputed exact value is ${qstr(expectedTimes[i])}.`);
  }
  need(Array.isArray(cert?.bestOperators) && [...cert.bestOperators].sort().join("\0") === winners.join("\0"), `bestOperators must list exactly the candidate minimum set: ${winners.join(", ")}.`);
  return {
    checkedClaim: `Rebuilt the exact ${stateCount}-state Wright–Fisher chains for ${names.length} supplied operators. From the stated initial population, the minimum exact expected first-hitting time is ${qstr(minimum)} generation(s), attained by ${winners.join(", ")}.`,
    scope: "This compares only the submitted rational transmission matrices in a finite uniparental Wright–Fisher model with the supplied fitness vector and initial population. A null time denotes a positive-probability path into a closed class that never reaches a globally fittest genotype. It does not prove optimality over unsubmitted operators, the infinite-population rapid-first-hitting questions, or any general spectral theorem."
  };
}

function verifyEvolutionaryGraph(input, cert, envelope) {
  uniqueStrings(input.states, "states");
  const n = input.states.length;
  need(n <= MAX_DIM, `Finite Markov chain is limited to ${MAX_DIM} states.`);
  const p = qmatrix(input.transitionMatrix);
  need(p.length === n && p.every((row) => row.length === n), "transitionMatrix must be square and match states.");
  for (const [i, row] of p.entries()) {
    need(row.every((x) => cmp(x, q0()) >= 0), `Transition probabilities in row ${i} must be nonnegative.`);
    need(eq(qsum(row), q1()), `Transition probabilities in row ${i} must sum exactly to 1.`);
  }
  if (envelope?.claimType === "finite-stationary-distribution") {
    const stationary = vector(cert?.stationaryDistribution, n, "stationaryDistribution");
    need(stationary.every((value) => cmp(value, q0()) > 0), "stationaryDistribution must be strictly positive for an irreducible chain.");
    need(eq(qsum(stationary), q1()), "stationaryDistribution must sum exactly to 1.");
    for (let start = 0; start < n; start += 1) {
      const reachable = new Set([start]);
      const pending = [start];
      while (pending.length) {
        const state = pending.pop();
        p[state].forEach((probability, next) => {
          if (cmp(probability, q0()) > 0 && !reachable.has(next)) { reachable.add(next); pending.push(next); }
        });
      }
      need(reachable.size === n, "transitionMatrix must be irreducible so the stationary distribution is unique.");
    }
    const advanced = p[0].map((_, target) => qsum(p.map((row, source) => mul(stationary[source], row[target]))));
    need(sameVector(advanced, stationary), "stationaryDistribution does not satisfy πP = π exactly.");
    return {
      checkedClaim: `The strictly positive rational distribution is the unique stationary distribution of the supplied irreducible ${n}-state chain.`,
      scope: "This checks one finite rational transition matrix only. It does not derive the matrix from a biological graph, model mutation or selection for you, or prove an asymptotic claim about populations."
    };
  }
  const absorbing = new Map();
  for (const [label, states] of [["fixation", input.fixationStates], ["extinction", input.extinctionStates]]) {
    uniqueStrings(states, `${label}States`);
    for (const state of states) {
      need(input.states.includes(state), `${label}States contains an unknown state.`);
      const index = input.states.indexOf(state);
      need(p[index].every((prob, j) => eq(prob, q(j === index ? 1 : 0))), `Declared ${label} state ${state} must be absorbing.`);
      need(!absorbing.has(index), `State ${state} is declared as both fixation and extinction.`);
      absorbing.set(index, label);
    }
  }
  need(absorbing.size > 0, "At least one absorbing fixation or extinction state is required.");
  const transient = input.states.map((_, i) => i).filter((i) => !absorbing.has(i));
  const a = transient.map((i) => transient.map((j) => sub(q(i === j ? 1 : 0), p[i][j])));
  const fixationValues = Array(n).fill(q0());
  const times = Array(n).fill(q0());
  for (const [i, type] of absorbing) fixationValues[i] = q(type === "fixation" ? 1 : 0);
  if (transient.length) {
    const b = transient.map((i) => qsum([...absorbing].filter(([, type]) => type === "fixation").map(([j]) => p[i][j])));
    const solvedProbabilities = solveLinear(a, b);
    const solvedTimes = solveLinear(a, transient.map(() => q1()));
    transient.forEach((i, j) => { fixationValues[i] = solvedProbabilities[j]; times[i] = solvedTimes[j]; });
  }
  const claimedProbabilities = vector(cert?.fixationProbabilities, n, "fixationProbabilities");
  const claimedTimes = vector(cert?.expectedAbsorptionSteps, n, "expectedAbsorptionSteps");
  need(sameVector(claimedProbabilities, fixationValues), "fixationProbabilities do not match the exact absorbing-chain solution.");
  need(sameVector(claimedTimes, times), "expectedAbsorptionSteps do not match the exact absorbing-chain solution.");
  if (envelope?.claimType === "finite-fixation-conditional-time") {
    need(Array.isArray(cert?.expectedConditionalFixationSteps) && cert.expectedConditionalFixationSteps.length === n,
      `expectedConditionalFixationSteps must have ${n} entries.`);
    const conditionalMoments = Array(n).fill(q0());
    if (transient.length) {
      const solvedMoments = solveLinear(a, transient.map((i) => fixationValues[i]));
      transient.forEach((i, j) => { conditionalMoments[i] = solvedMoments[j]; });
    }
    const conditionalTimes = conditionalMoments.map((moment, i) => cmp(fixationValues[i], q0()) === 0 ? null : div(moment, fixationValues[i]));
    for (let i = 0; i < n; i += 1) {
      const claim = cert.expectedConditionalFixationSteps[i];
      if (conditionalTimes[i] === null) need(claim === null, `Conditional fixation time for ${input.states[i]} must be null because fixation probability is zero.`);
      else need(eq(q(claim), conditionalTimes[i]), `Conditional fixation time for ${input.states[i]} is incorrect; recomputed exact value is ${qstr(conditionalTimes[i])}.`);
    }
    return {
      checkedClaim: `Exact fixation probabilities, absorption times, and conditional-on-fixation times verified for a ${n}-state rational Markov chain.`,
      scope: "This applies only to the supplied finite transition matrix and absorbing classes. It does not establish a graph-family theorem or check how the matrix was derived."
    };
  }
  return { checkedClaim: `Exact fixation probabilities and expected absorption steps verified for a ${n}-state rational Markov chain.`, scope: "The result applies only to the finite transition matrix, initial states, and absorbing classes supplied; no asymptotic graph-family result is established." };
}

function polynomialAdd(a, b) {
  const result = Array.from({ length: Math.max(a.length, b.length) }, (_, index) => add(a[index] ?? q0(), b[index] ?? q0()));
  return trimPolynomial(result);
}

function polynomialScale(polynomial, scalar) {
  return trimPolynomial(polynomial.map((coefficient) => mul(coefficient, scalar)));
}

function polynomialMultiply(a, b) {
  need(a.length + b.length <= 513, "Symbolic fixation certificate polynomial degree exceeds 511.");
  const result = Array.from({ length: a.length + b.length - 1 }, () => q0());
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) result[i + j] = add(result[i + j], mul(a[i], b[j]));
  }
  return trimPolynomial(result);
}

function polynomialsEqual(a, b) {
  const left = trimPolynomial(a);
  const right = trimPolynomial(b);
  return left.length === right.length && left.every((coefficient, index) => eq(coefficient, right[index]));
}

function readCertificatePolynomial(value, label) {
  need(Array.isArray(value) && value.length > 0 && value.length <= 32, `${label} must have 1–32 ascending rational coefficients.`);
  return trimPolynomial(value.map((coefficient, index) => {
    try { return q(coefficient); }
    catch { return fail(`${label}[${index}] must be an exact rational number.`); }
  }));
}

function rationalPolynomialSumIsZero(terms) {
  let numerator = [q0()];
  let denominator = [q1()];
  for (const term of terms) {
    const signedFactor = term.sign < 0 ? polynomialScale(term.factor, q(-1)) : term.factor;
    const termNumerator = polynomialMultiply(signedFactor, term.function.numerator);
    numerator = polynomialAdd(
      polynomialMultiply(numerator, term.function.denominator),
      polynomialMultiply(termNumerator, denominator)
    );
    denominator = polynomialMultiply(denominator, term.function.denominator);
  }
  return numerator.every(isZero);
}

function sumRationalPolynomialFunctions(functions) {
  return functions.reduce((sum, fn) => ({
    numerator: polynomialAdd(
      polynomialMultiply(sum.numerator, fn.denominator),
      polynomialMultiply(fn.numerator, sum.denominator)
    ),
    denominator: polynomialMultiply(sum.denominator, fn.denominator)
  }), { numerator: [q0()], denominator: [q1()] });
}

function weightedGraphsIsomorphic(left, right) {
  const n = left.length;
  const permutation = Array(n).fill(-1);
  const used = Array(n).fill(false);
  const matches = () => left.every((row, i) => row.every((weight, j) => eq(weight, right[permutation[i]][permutation[j]])));
  const search = (index) => {
    if (index === n) return matches();
    for (let candidate = 0; candidate < n; candidate += 1) {
      if (used[candidate]) continue;
      permutation[index] = candidate;
      used[candidate] = true;
      if (search(index + 1)) return true;
      used[candidate] = false;
    }
    return false;
  };
  return search(0);
}

function verifyUniformSingleMutantFixationCurvePair(input, cert) {
  need(input?.updateRule === "birth-death" && input?.mutantFitness === "r" && input?.residentFitness === "1"
    && input?.initialization === "uniform-single-mutant", "This checker fixes the standard Birth-death Moran update, mutant fitness r, resident fitness 1, and uniform single-mutant initialization.");
  need(Array.isArray(input.graphs) && input.graphs.length === 2, "Exactly two graph instances are required.");
  uniqueStrings(input.graphs.map((graph) => graph?.id), "graph IDs");
  const matrices = input.graphs.map((graph, graphIndex) => {
    const matrix = qmatrix(graph?.replacementMatrix);
    const n = matrix.length;
    need(n >= 3 && n <= 5, "Symbolic graph-pair verification is limited to 3–5 vertices per graph.");
    need(matrix.every((row) => row.length === n), `Graph ${graphIndex} replacementMatrix must be square.`);
    for (const [rowIndex, row] of matrix.entries()) {
      need(row.every((weight) => cmp(weight, q0()) >= 0), `Graph ${graphIndex} row ${rowIndex} has a negative replacement weight.`);
      need(eq(qsum(row), q1()), `Graph ${graphIndex} row ${rowIndex} must sum exactly to 1.`);
    }
    for (let start = 0; start < n; start += 1) {
      const reachable = new Set([start]);
      const pending = [start];
      while (pending.length) {
        const from = pending.pop();
        matrix[from].forEach((weight, to) => {
          if (cmp(weight, q0()) > 0 && !reachable.has(to)) { reachable.add(to); pending.push(to); }
        });
      }
      need(reachable.size === n, `Graph ${graphIndex} replacement graph must be strongly connected.`);
    }
    return matrix;
  });
  need(matrices[0].length === matrices[1].length, "The graph pair must have the same number of vertices.");
  need(!weightedGraphsIsomorphic(matrices[0], matrices[1]), "The supplied weighted directed graphs are isomorphic after relabeling.");
  need(Array.isArray(cert?.fixationFunctions) && cert.fixationFunctions.length === 2, "fixationFunctions must provide one exact state-function certificate for each graph.");
  const fullMask = (1 << matrices[0].length) - 1;
  const functionMaps = cert.fixationFunctions.map((entry, graphIndex) => {
    need(entry?.graphId === input.graphs[graphIndex].id, `fixationFunctions entry ${graphIndex} must match graph ${input.graphs[graphIndex].id}.`);
    need(Array.isArray(entry.stateProbabilities) && entry.stateProbabilities.length === fullMask - 1,
      `Graph ${input.graphs[graphIndex].id} must supply a fixation function for each of its ${fullMask - 1} transient mutant sets.`);
    const result = new Map();
    for (const [index, record] of entry.stateProbabilities.entries()) {
      need(Number.isSafeInteger(record?.stateMask) && record.stateMask > 0 && record.stateMask < fullMask,
        `Graph ${input.graphs[graphIndex].id} stateProbabilities[${index}].stateMask must identify a transient mutant set.`);
      need(!result.has(record.stateMask), `Graph ${input.graphs[graphIndex].id} repeats state mask ${record.stateMask}.`);
      const numerator = readCertificatePolynomial(record.numerator, `Graph ${input.graphs[graphIndex].id}, state ${record.stateMask} numerator`);
      const denominator = readCertificatePolynomial(record.denominator, `Graph ${input.graphs[graphIndex].id}, state ${record.stateMask} denominator`);
      need(denominator.every((coefficient) => cmp(coefficient, q0()) >= 0) && denominator.some((coefficient) => cmp(coefficient, q0()) > 0),
        `Graph ${input.graphs[graphIndex].id}, state ${record.stateMask} denominator must have nonnegative coefficients and be positive for every r > 0.`);
      result.set(record.stateMask, { numerator, denominator });
    }
    for (let stateMask = 1; stateMask < fullMask; stateMask += 1) {
      need(result.has(stateMask), `Graph ${input.graphs[graphIndex].id} is missing transient mutant set ${stateMask}.`);
    }
    return result;
  });

  const oneFunction = { numerator: [q1()], denominator: [q1()] };
  const zeroFunction = { numerator: [q0()], denominator: [q1()] };
  for (let graphIndex = 0; graphIndex < matrices.length; graphIndex += 1) {
    const matrix = matrices[graphIndex];
    const functions = functionMaps[graphIndex];
    for (let stateMask = 1; stateMask < fullMask; stateMask += 1) {
      const n = matrix.length;
      const current = functions.get(stateMask);
      const transitions = [];
      for (let target = 0; target < n; target += 1) {
        const bit = 1 << target;
        const isMutantTarget = (stateMask & bit) !== 0;
        let parentWeight = q0();
        for (let parent = 0; parent < n; parent += 1) {
          const parentIsMutant = (stateMask & (1 << parent)) !== 0;
          if (parentIsMutant !== isMutantTarget) parentWeight = add(parentWeight, matrix[parent][target]);
        }
        if (eq(parentWeight, q0())) continue;
        const nextMask = isMutantTarget ? stateMask & ~bit : stateMask | bit;
        const exitNumerator = isMutantTarget ? [parentWeight] : [q0(), parentWeight];
        transitions.push({ nextMask, numerator: trimPolynomial(exitNumerator) });
      }
      const totalExitNumerator = transitions.reduce((sum, transition) => polynomialAdd(sum, transition.numerator), [q0()]);
      const equationTerms = [{ factor: totalExitNumerator, function: current, sign: 1 }];
      for (const transition of transitions) {
        const nextFunction = transition.nextMask === 0
          ? zeroFunction
          : transition.nextMask === fullMask
            ? oneFunction
            : functions.get(transition.nextMask);
        equationTerms.push({ factor: transition.numerator, function: nextFunction, sign: -1 });
      }
      need(rationalPolynomialSumIsZero(equationTerms), `Graph ${input.graphs[graphIndex].id} state ${stateMask} does not satisfy the exact fixation-probability equations.`);
    }
  }

  const singleMutantFunctions = functionMaps.map((functions) => {
    const singletonFunctions = Array.from({ length: matrices[0].length }, (_, node) => functions.get(1 << node));
    return sumRationalPolynomialFunctions(singletonFunctions);
  });
  need(polynomialsEqual(
    polynomialMultiply(singleMutantFunctions[0].numerator, singleMutantFunctions[1].denominator),
    polynomialMultiply(singleMutantFunctions[1].numerator, singleMutantFunctions[0].denominator)
  ), "The exactly recomputed uniformly averaged single-mutant fixation functions are not identical as rational functions.");
  return {
    checkedClaim: `The supplied nonisomorphic ${matrices[0].length}-vertex weighted digraphs have identical exact fixation-probability functions, averaged over uniform single-mutant placement, for every positive relative fitness r under the standard Birth-death Moran update.`,
    scope: "For this finite pair only, the checker derives the transition equations from the supplied row-stochastic replacement matrices and verifies exact rational-function certificates for every mutant subset. It proves no classification of all graph pairs, no graph-family theorem, and no biological claim."
  };
}

function verifyPhylogeneticTree(input, cert) {
  uniqueStrings(input.nodes, "nodes");
  uniqueStrings(input.taxa?.map((taxon) => taxon.label), "taxa labels");
  need(input.nodes.length <= 128 && input.taxa.length >= 3 && input.taxa.length <= 20, "Tree must have at most 128 nodes and 3–20 labeled taxa.");
  const nodeSet = new Set(input.nodes);
  need(nodeSet.has(input.root), "root must name a node.");
  const children = new Map(input.nodes.map((node) => [node, []]));
  const indegree = new Map(input.nodes.map((node) => [node, 0]));
  need(Array.isArray(input.edges) && input.edges.length === input.nodes.length - 1, "A rooted tree must contain exactly |V|-1 directed edges.");
  for (const [i, edge] of input.edges.entries()) {
    need(Array.isArray(edge) && edge.length === 2 && nodeSet.has(edge[0]) && nodeSet.has(edge[1]) && edge[0] !== edge[1], `Invalid tree edge ${i}.`);
    children.get(edge[0]).push(edge[1]);
    indegree.set(edge[1], indegree.get(edge[1]) + 1);
  }
  need(indegree.get(input.root) === 0 && input.nodes.every((node) => node === input.root ? indegree.get(node) === 0 : indegree.get(node) === 1), "Every nonroot tree node must have exactly one parent.");
  const labelsByNode = new Map();
  for (const taxon of input.taxa) {
    need(nodeSet.has(taxon.node) && !labelsByNode.has(taxon.node), "Each taxon must label a distinct tree node.");
    need(typeof taxon.label === "string" && !/[&|]/.test(taxon.label), "Taxon labels must not contain the rooted-triple separators & or |.");
    labelsByNode.set(taxon.node, taxon.label);
  }
  const leaves = input.nodes.filter((node) => children.get(node).length === 0);
  need(leaves.length === input.taxa.length && leaves.every((node) => labelsByNode.has(node)), "Every leaf must be labeled exactly once and internal nodes must be unlabeled.");
  const depth = new Map();
  const ancestors = new Map();
  const visit = (node, path, d) => {
    need(!depth.has(node), "Edges contain a directed cycle or multiple root paths.");
    depth.set(node, d); ancestors.set(node, [...path, node]);
    for (const child of children.get(node)) visit(child, [...path, node], d + 1);
  };
  visit(input.root, [], 0);
  need(depth.size === input.nodes.length, "Every node must be reachable from the root.");
  const lcaDepth = (a, b) => {
    let result = -1;
    const aa = ancestors.get(a), bb = new Set(ancestors.get(b));
    for (const node of aa) if (bb.has(node)) result = Math.max(result, depth.get(node));
    return result;
  };
  const labels = input.taxa.map((taxon) => taxon.label).sort();
  const expected = [];
  for (let i = 0; i < labels.length; i += 1) for (let j = i + 1; j < labels.length; j += 1) for (let k = j + 1; k < labels.length; k += 1) {
    const triple = [labels[i], labels[j], labels[k]];
    const nodes = triple.map((label) => input.taxa.find((taxon) => taxon.label === label).node);
    const pairs = [[0, 1, 2], [0, 2, 1], [1, 2, 0]].map(([a, b, c]) => ({ a, b, c, depth: lcaDepth(nodes[a], nodes[b]) }));
    const max = Math.max(...pairs.map((pair) => pair.depth));
    const deepest = pairs.filter((pair) => pair.depth === max);
    need(deepest.length === 1, `Taxa ${triple.join(", ")} are unresolved by this tree's topology.`);
    const [{ a, b, c }] = deepest;
    expected.push(`${triple[a]}&${triple[b]}|${triple[c]}`);
  }
  need(Array.isArray(cert?.displayedTriples) && cert.displayedTriples.length === expected.length, "displayedTriples must list exactly one rooted triple for every 3-taxon subset.");
  const expectedSorted = expected.slice().sort();
  const supplied = cert.displayedTriples.slice().sort();
  need(supplied.every((triple) => typeof triple === "string") && new Set(supplied).size === supplied.length && supplied.every((triple, i) => triple === expectedSorted[i]), "Rooted triplets do not match the exact tree topology.");
  return { checkedClaim: `All ${expected.length} rooted triples of the supplied labeled rooted tree were recomputed exactly.`, scope: "This checker accepts rooted trees only, a strict subclass of phylogenetic networks. It does not validate reticulations, normality, galledness, or reconstruction theorems." };
}

function analyzeBinaryNormalNetwork(input, { requireNoNearSibling = true } = {}) {
  uniqueStrings(input.nodes, "nodes");
  need(input.nodes.length <= 64, "Binary normal networks are limited to 64 vertices.");
  need(Array.isArray(input.taxa) && input.taxa.length >= 3 && input.taxa.length <= 12, "taxa must contain 3–12 labeled leaves.");
  uniqueStrings(input.taxa.map((taxon) => taxon?.label), "taxa labels");
  const nodeSet = new Set(input.nodes);
  need(nodeSet.has(input.root), "root must name a node.");
  const children = new Map(input.nodes.map((node) => [node, []]));
  const parents = new Map(input.nodes.map((node) => [node, []]));
  const edgeKeys = new Set();
  need(Array.isArray(input.edges) && input.edges.length <= 128, "edges must contain at most 128 arcs.");
  for (const [i, edge] of input.edges.entries()) {
    need(Array.isArray(edge) && edge.length === 2 && nodeSet.has(edge[0]) && nodeSet.has(edge[1]) && edge[0] !== edge[1], `Invalid network edge ${i}.`);
    const key = `${edge[0]}\u0000${edge[1]}`;
    need(!edgeKeys.has(key), `Network edge ${i} is duplicated.`);
    edgeKeys.add(key);
    children.get(edge[0]).push(edge[1]);
    parents.get(edge[1]).push(edge[0]);
  }

  const labelByNode = new Map();
  for (const taxon of input.taxa) {
    need(taxon && nodeSet.has(taxon.node) && !labelByNode.has(taxon.node), "Each taxon must label a distinct network node.");
    need(typeof taxon.label === "string" && !/[&|]/.test(taxon.label), "Taxon labels must not contain the rooted-triple separators & or |.");
    labelByNode.set(taxon.node, taxon.label);
  }
  const typeByNode = new Map();
  for (const node of input.nodes) {
    const indegree = parents.get(node).length;
    const outdegree = children.get(node).length;
    let type;
    if (node === input.root) {
      need(indegree === 0 && outdegree === 2, "The root must have in-degree 0 and out-degree 2.");
      type = "root";
    } else if (labelByNode.has(node)) {
      need(indegree === 1 && outdegree === 0, `Taxon ${labelByNode.get(node)} must be a leaf with in-degree 1 and out-degree 0.`);
      type = "leaf";
    } else if (indegree === 1 && outdegree === 2) {
      type = "tree";
    } else if (indegree === 2 && outdegree === 1) {
      type = "reticulation";
    } else {
      fail(`Vertex ${node} does not have a binary phylogenetic-network degree.`);
    }
    typeByNode.set(node, type);
  }
  const leaves = input.nodes.filter((node) => typeByNode.get(node) === "leaf");
  need(leaves.length === input.taxa.length, "Every network leaf must be labeled exactly once, and internal vertices must be unlabeled.");

  const indegreeRemaining = new Map(input.nodes.map((node) => [node, parents.get(node).length]));
  const queue = input.nodes.filter((node) => indegreeRemaining.get(node) === 0);
  let visited = 0;
  while (queue.length) {
    const node = queue.pop();
    visited += 1;
    for (const child of children.get(node)) {
      indegreeRemaining.set(child, indegreeRemaining.get(child) - 1);
      if (indegreeRemaining.get(child) === 0) queue.push(child);
    }
  }
  need(visited === input.nodes.length, "Network edges must form a directed acyclic graph.");
  const reachable = new Set();
  const visitFromRoot = [input.root];
  while (visitFromRoot.length) {
    const node = visitFromRoot.pop();
    if (reachable.has(node)) continue;
    reachable.add(node);
    visitFromRoot.push(...children.get(node));
  }
  need(reachable.size === input.nodes.length, "Every vertex must be reachable from the root.");

  for (const node of input.nodes) {
    if (typeByNode.get(node) === "leaf") continue;
    need(children.get(node).some((child) => typeByNode.get(child) === "tree" || typeByNode.get(child) === "leaf"), `Vertex ${node} violates the tree-child condition.`);
  }
  const pathExistsWithoutEdge = (start, target, excludedKey) => {
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const node = stack.pop();
      for (const child of children.get(node)) {
        if (`${node}\u0000${child}` === excludedKey) continue;
        if (child === target) return true;
        if (!seen.has(child)) { seen.add(child); stack.push(child); }
      }
    }
    return false;
  };
  for (const [parent, child] of input.edges) {
    if (typeByNode.get(child) === "reticulation") {
      need(!pathExistsWithoutEdge(parent, child, `${parent}\u0000${child}`), `Reticulation arc ${parent}→${child} is a shortcut; normal networks have no shortcuts.`);
    }
  }
  const nearSiblingPairs = [];
  for (const node of input.nodes) {
    if (typeByNode.get(node) !== "tree") continue;
    const reticulationChildren = children.get(node).filter((child) => typeByNode.get(child) === "reticulation");
    const treeChildren = children.get(node).filter((child) => typeByNode.get(child) === "tree");
    for (const treeChild of treeChildren) {
      for (const grandchild of children.get(treeChild)) {
        if (typeByNode.get(grandchild) !== "reticulation") continue;
        for (const siblingReticulation of reticulationChildren) {
          nearSiblingPairs.push([grandchild, siblingReticulation]);
        }
      }
    }
  }
  if (requireNoNearSibling) need(nearSiblingPairs.length === 0, "Network contains a pair of near-sibling reticulations.");

  const pathCache = new Map();
  const pathsFrom = (start, target) => {
    const key = `${start}\u0000${target}`;
    if (pathCache.has(key)) return pathCache.get(key);
    const paths = [];
    const walk = (node, path) => {
      if (node === target) {
        paths.push(path);
        need(paths.length <= 256, "Path enumeration exceeded the bounded network checker limit.");
        return;
      }
      for (const child of children.get(node)) walk(child, [...path, child]);
    };
    walk(start, [start]);
    pathCache.set(key, paths);
    return paths;
  };
  const taxa = input.taxa.slice().sort((a, b) => a.label.localeCompare(b.label));
  const expected = new Set();
  let pathCombinationBudget = 0;
  for (let i = 0; i < taxa.length; i += 1) for (let j = i + 1; j < taxa.length; j += 1) for (let k = j + 1; k < taxa.length; k += 1) {
    const tripleTaxa = [taxa[i], taxa[j], taxa[k]];
    const displayed = new Set();
    for (const start of input.nodes) {
      const candidates = tripleTaxa.map((taxon) => pathsFrom(start, taxon.node));
      if (candidates.some((paths) => paths.length === 0)) continue;
      pathCombinationBudget += candidates[0].length * candidates[1].length * candidates[2].length;
      need(pathCombinationBudget <= 500_000, "Displayed-triple path enumeration exceeded the bounded checker budget.");
      const chosen = [];
      const inspectUnion = () => {
        const unionNodes = new Set();
        const unionChildren = new Map();
        const unionParents = new Map();
        for (const path of chosen) {
          for (const node of path) {
            unionNodes.add(node);
            if (!unionChildren.has(node)) unionChildren.set(node, new Set());
            if (!unionParents.has(node)) unionParents.set(node, new Set());
          }
          for (let p = 0; p + 1 < path.length; p += 1) {
            unionChildren.get(path[p]).add(path[p + 1]);
            unionParents.get(path[p + 1]).add(path[p]);
          }
        }
        if (unionParents.has(start) && unionParents.get(start).size !== 0) return;
        if ([...unionNodes].some((node) => node !== start && unionParents.get(node).size !== 1)) return;
        const terminalNodes = [...unionNodes].filter((node) => unionChildren.get(node).size === 0);
        if (terminalNodes.length !== 3 || terminalNodes.some((node) => !labelByNode.has(node)) || new Set(terminalNodes).size !== 3) return;
        if (terminalNodes.some((node) => !tripleTaxa.some((taxon) => taxon.node === node))) return;
        const branchNodes = [...unionNodes].filter((node) => unionChildren.get(node).size === 2);
        if (branchNodes.length !== 2 || [...unionNodes].some((node) => unionChildren.get(node).size > 2)) return;
        if (![...unionNodes].some((node) => unionChildren.get(node).size === 1 || unionChildren.get(node).size === 2)) return;
        const descendants = (node) => {
          const found = new Set();
          const stack = [node];
          while (stack.length) {
            const current = stack.pop();
            if (labelByNode.has(current)) found.add(labelByNode.get(current));
            stack.push(...(unionChildren.get(current) || []));
          }
          return found;
        };
        let deep;
        const reachableFrom = (source, target) => {
          const seen = new Set();
          const stack = [source];
          while (stack.length) {
            const node = stack.pop();
            if (node === target) return true;
            if (seen.has(node)) continue;
            seen.add(node);
            stack.push(...(unionChildren.get(node) || []));
          }
          return false;
        };
        if (reachableFrom(branchNodes[0], branchNodes[1])) deep = branchNodes[1];
        else if (reachableFrom(branchNodes[1], branchNodes[0])) deep = branchNodes[0];
        else return;
        const pair = [...descendants(deep)].sort();
        if (pair.length !== 2) return;
        const outside = tripleTaxa.map((taxon) => taxon.label).find((label) => !pair.includes(label));
        if (outside) displayed.add(`${pair[0]}&${pair[1]}|${outside}`);
      };
      const choose = (index) => {
        if (index === candidates.length) { inspectUnion(); return; }
        for (const path of candidates[index]) { chosen.push(path); choose(index + 1); chosen.pop(); }
      };
      choose(0);
    }
    for (const display of displayed) expected.add(display);
  }
  const expectedTriples = [...expected].sort();
  const isAncestor = (ancestor, descendant) => {
    const seen = new Set();
    const stack = [...children.get(ancestor)];
    while (stack.length) {
      const node = stack.pop();
      if (node === descendant) return true;
      if (seen.has(node)) continue;
      seen.add(node);
      stack.push(...children.get(node));
    }
    return false;
  };
  const comparableNearSiblingPairs = nearSiblingPairs.filter(([a, b]) => isAncestor(a, b) || isAncestor(b, a));
  return {
    expectedTriples,
    reticulationCount: [...typeByNode.values()].filter((type) => type === "reticulation").length,
    taxaCount: taxa.length,
    typeByNode,
    labelByNode,
    children,
    parents,
    nearSiblingPairs,
    comparableNearSiblingPairs
  };
}

function verifyBinaryNormalNetworkTriples(input, cert) {
  const analysis = analyzeBinaryNormalNetwork(input);
  const { expectedTriples, reticulationCount, taxaCount } = analysis;
  need(Array.isArray(cert?.displayedTriples) && cert.displayedTriples.length === expectedTriples.length, "displayedTriples must list exactly the rooted triples displayed by this network.");
  const supplied = cert.displayedTriples.slice().sort();
  need(supplied.every((triple) => typeof triple === "string") && new Set(supplied).size === supplied.length && supplied.every((triple, i) => triple === expectedTriples[i]), "Rooted triples do not match the exact displayed-triple set of this network.");
  return { checkedClaim: `Recomputed all ${expectedTriples.length} displayed rooted triples for a binary normal network with ${taxaCount} labeled leaves and ${reticulationCount} reticulation${reticulationCount === 1 ? "" : "s"}; the no-near-sibling condition also holds.`, scope: "This verifies one finite network instance and its displayed-triple set for target #61's graph conventions. It does not compare two networks, prove reconstruction, establish Conjecture 1.4, or imply a general theorem." };
}

function isomorphicNormalNetworks(a, b) {
  if (a.typeByNode.size !== b.typeByNode.size) return false;
  const graphA = [...a.typeByNode.keys()];
  const graphB = [...b.typeByNode.keys()];
  const signatureIds = (signatures) => {
    const unique = [...new Set(signatures)].sort();
    const ids = new Map(unique.map((signature, i) => [signature, i]));
    return signatures.map((signature) => ids.get(signature));
  };
  const initial = (analysis, nodes) => nodes.map((node) => {
    const type = analysis.typeByNode.get(node);
    return `${type}|${type === "leaf" ? analysis.labelByNode.get(node) : ""}`;
  });
  let colorsA = signatureIds(initial(a, graphA).concat(initial(b, graphB))).slice(0, graphA.length);
  let colorsB = signatureIds(initial(a, graphA).concat(initial(b, graphB))).slice(graphA.length);
  for (let round = 0; round < graphA.length; round += 1) {
    const refine = (analysis, nodes, colors) => {
      const colorByNode = new Map(nodes.map((node, i) => [node, colors[i]]));
      return nodes.map((node, i) => {
        const incoming = analysis.parents.get(node).map((parent) => colorByNode.get(parent)).sort((x, y) => x - y);
        const outgoing = analysis.children.get(node).map((child) => colorByNode.get(child)).sort((x, y) => x - y);
        return `${colors[i]}|i:${incoming.join(",")}|o:${outgoing.join(",")}`;
      });
    };
    const signaturesA = refine(a, graphA, colorsA);
    const signaturesB = refine(b, graphB, colorsB);
    const all = signatureIds(signaturesA.concat(signaturesB));
    const nextA = all.slice(0, graphA.length);
    const nextB = all.slice(graphA.length);
    const histogram = (colors) => colors.reduce((counts, color) => counts.set(color, (counts.get(color) || 0) + 1), new Map());
    const histA = histogram(nextA), histB = histogram(nextB);
    if (histA.size !== histB.size || [...histA].some(([color, count]) => histB.get(color) !== count)) return false;
    colorsA = nextA;
    colorsB = nextB;
  }

  const colorByA = new Map(graphA.map((node, i) => [node, colorsA[i]]));
  const colorByB = new Map(graphB.map((node, i) => [node, colorsB[i]]));
  const candidates = new Map(graphA.map((node) => [node, graphB.filter((other) => colorByB.get(other) === colorByA.get(node))]));
  const adjacencyA = new Set([...a.children].flatMap(([parent, children]) => [...children].map((child) => `${parent}\u0000${child}`)));
  const adjacencyB = new Set([...b.children].flatMap(([parent, children]) => [...children].map((child) => `${parent}\u0000${child}`)));
  const mapping = new Map();
  const reverse = new Map();
  let searchBudget = 0;
  const compatible = (node, other) => {
    for (const [mappedNode, mappedOther] of mapping) {
      if (adjacencyA.has(`${node}\u0000${mappedNode}`) !== adjacencyB.has(`${other}\u0000${mappedOther}`)) return false;
      if (adjacencyA.has(`${mappedNode}\u0000${node}`) !== adjacencyB.has(`${mappedOther}\u0000${other}`)) return false;
    }
    return true;
  };
  const search = () => {
    if (mapping.size === graphA.length) return true;
    let chosen;
    let available;
    for (const node of graphA) {
      if (mapping.has(node)) continue;
      const options = candidates.get(node).filter((other) => !reverse.has(other) && compatible(node, other));
      if (!options.length) return false;
      if (!available || options.length < available.length) { chosen = node; available = options; }
    }
    for (const other of available) {
      searchBudget += 1;
      need(searchBudget <= 1_000_000, "Graph-isomorphism search exceeded the bounded checker budget.");
      mapping.set(chosen, other);
      reverse.set(other, chosen);
      if (search()) return true;
      mapping.delete(chosen);
      reverse.delete(other);
    }
    return false;
  };
  return search();
}

function verifyComparableNearSiblingCounterexample(input) {
  need(Array.isArray(input.networks) && input.networks.length === 2, "Provide exactly two candidate networks.");
  const [networkA, networkB] = input.networks;
  need(networkA && networkB && Array.isArray(networkA.nodes) && Array.isArray(networkB.nodes), "Each candidate must include nodes, edges, root, and taxa.");
  need(networkA.nodes.length <= 32 && networkB.nodes.length <= 32, "Pairwise reconstruction witnesses are limited to 32 vertices per network.");
  const a = analyzeBinaryNormalNetwork(networkA, { requireNoNearSibling: false });
  const b = analyzeBinaryNormalNetwork(networkB, { requireNoNearSibling: false });
  const leavesA = [...a.labelByNode.values()].sort();
  const leavesB = [...b.labelByNode.values()].sort();
  need(leavesA.length === leavesB.length && leavesA.every((label, i) => label === leavesB[i]), "Both networks must have the same labeled leaf set.");
  need(a.expectedTriples.length === b.expectedTriples.length && a.expectedTriples.every((triple, i) => triple === b.expectedTriples[i]), "The two networks do not display exactly the same rooted triples.");
  need(a.comparableNearSiblingPairs.length > 0 || b.comparableNearSiblingPairs.length > 0, "At least one network must contain a comparable near-sibling reticulation pair.");
  need(!isomorphicNormalNetworks(a, b), "The two networks are isomorphic; they do not witness reconstruction failure.");
  return {
    checkedClaim: `Verified two non-isomorphic binary normal networks on the same ${leavesA.length}-leaf set with identical complete rooted-triple sets; at least one contains comparable near-sibling reticulations.`,
    scope: "This is a finite counterexample witness only. It does not characterize all comparable near-sibling configurations, prove a general reconstruction failure criterion, or establish a theorem beyond the checked pair."
  };
}

function verifyCircularSplitDecomposition(input, cert) {
  uniqueStrings(input.taxa, "taxa");
  const taxa = input.taxa;
  need(taxa.length >= 4 && taxa.length <= 12, "A NANUQ-style circular metric example must contain 4–12 taxa.");
  const distances = qmatrix(input.distances);
  need(distances.length === taxa.length && distances.every((row) => row.length === taxa.length), "distances must be a square matrix indexed by taxa.");
  for (let i = 0; i < taxa.length; i += 1) {
    need(eq(distances[i][i], q0()), "Distance-matrix diagonal entries must be zero.");
    for (let j = i + 1; j < taxa.length; j += 1) {
      need(cmp(distances[i][j], q0()) >= 0, "Distances must be nonnegative.");
      need(eq(distances[i][j], distances[j][i]), "Distance matrix must be symmetric.");
    }
  }
  uniqueStrings(cert?.cyclicOrder, "cyclicOrder");
  const order = cert.cyclicOrder;
  need(order.length === taxa.length && [...order].sort().every((taxon, i) => taxon === [...taxa].sort()[i]), "cyclicOrder must contain every taxon exactly once.");
  need(Array.isArray(cert?.splits) && cert.splits.length > 0 && cert.splits.length <= 128, "splits must contain 1–128 weighted circular splits.");
  const positions = new Map(order.map((taxon, i) => [taxon, i]));
  const splitKeys = new Set();
  const parsedSplits = cert.splits.map((split, index) => {
    uniqueStrings(split?.side, `split ${index} side`);
    need(split.side.length < taxa.length && split.side.every((taxon) => positions.has(taxon)), `split ${index} must define a nontrivial bipartition of the taxa.`);
    const side = new Set(split.side);
    const bits = order.map((taxon) => side.has(taxon));
    const transitions = bits.reduce((count, bit, i) => count + Number(bit !== bits[(i + 1) % bits.length]), 0);
    need(transitions === 2, `split ${index} is not an interval split in the supplied cyclic order.`);
    const left = [...side].sort();
    const right = taxa.filter((taxon) => !side.has(taxon)).sort();
    const leftKey = JSON.stringify(left), rightKey = JSON.stringify(right);
    const key = leftKey < rightKey ? leftKey : rightKey;
    need(!splitKeys.has(key), `split ${index} duplicates an earlier split up to its complement.`);
    splitKeys.add(key);
    const weight = q(split.weight);
    need(cmp(weight, q0()) > 0, `split ${index} must have a positive weight.`);
    return { side, weight };
  });
  for (let i = 0; i < taxa.length; i += 1) for (let j = i + 1; j < taxa.length; j += 1) {
    const reconstructed = parsedSplits.reduce((sum, split) => split.side.has(taxa[i]) !== split.side.has(taxa[j]) ? add(sum, split.weight) : sum, q0());
    need(eq(reconstructed, distances[i][j]), `Weighted circular splits reconstruct ${taxa[i]}–${taxa[j]} as a different distance.`);
  }
  return {
    checkedClaim: `Reconstructed all pairwise entries of the supplied ${taxa.length}-taxon rational distance matrix from ${parsedSplits.length} positive-weight interval splits in the stated cyclic order.`,
    scope: "This checks circular decomposability of the supplied finite matrix only. It does not compute NANUQ distances from a network, verify that the matrix came from a phylogenetic network, or prove Theorem 4.7 for a network class."
  };
}

function verifyNanuqPlusSunletDistanceMatrix(input, cert) {
  uniqueStrings(input?.cyclicOrder, "cyclicOrder");
  const taxa = input.cyclicOrder;
  need(taxa.length >= 4 && taxa.length <= 64, "An n-sunlet example must contain 4–64 taxa.");
  need(input.rho && typeof input.rho === "object" && !Array.isArray(input.rho), "rho must be an object with c, s, a, and o entries.");
  need(JSON.stringify(Object.keys(input.rho).sort()) === JSON.stringify(["a", "c", "o", "s"]), "rho must contain exactly c, s, a, and o.");
  const rho = Object.fromEntries(["c", "s", "a", "o"].map((kind) => [kind, q(input.rho[kind])]));
  need(Object.values(rho).every((value) => cmp(value, q0()) >= 0), "Every rho parameter must be nonnegative.");
  const choose2 = (count) => q(count * (count - 1) / 2);
  const n = taxa.length;
  const expected = taxa.map(() => taxa.map(() => q0()));
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
    let weightedQuartetSum;
    if (i === 0) {
      // NANUQ+ Lemma 3.2; x_1 is the hybrid taxon.
      const k = j + 1;
      weightedQuartetSum = add(
        mul(rho.a, add(choose2(n - k), choose2(k - 2))),
        mul(rho.o, q((k - 2) * (n - k)))
      );
    } else {
      // NANUQ+ Lemma 3.3; j and k are one-based positions of nonhybrid taxa.
      const left = i + 1;
      const right = j + 1;
      const before = left - 2;
      const between = right - left - 1;
      const after = n - right;
      weightedQuartetSum = qsum([
        mul(rho.a, q(before + after)),
        mul(rho.c, add(choose2(before), choose2(after))),
        mul(rho.o, q(between)),
        mul(rho.s, q(before * after + between * (n + left - right - 2) + (between * (between - 1)) / 2))
      ]);
    }
    const distance = add(mul(q(2), weightedQuartetSum), q(2 * n - 4));
    expected[i][j] = distance;
    expected[j][i] = distance;
  }
  const supplied = qmatrix(cert?.distances);
  need(supplied.length === n && supplied.every((row) => row.length === n), "certificate.distances must be an n×n exact rational matrix matching cyclicOrder.");
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
    need(eq(supplied[i][j], expected[i][j]), `Distance entry ${taxa[i]}–${taxa[j]} does not match the exact NANUQ+ sunlet formula.`);
  }
  return {
    checkedClaim: `Recomputed every pairwise four-parameter quartet distance for the supplied ${n}-taxon unrooted level-1 sunlet, with the first taxon designated as the hybrid taxon.`,
    scope: "This checks the exact n-sunlet formulas in NANUQ+ Lemmas 3.2–3.3 for one supplied nonnegative rational parameter tuple. It does not evaluate level-2 networks, prove circular decomposability, establish canonical-form identifiability, or determine which level-2 results extend to this family."
  };
}

function analyzeLevelKBasedInput(input) {
  uniqueStrings(input?.nodes, "nodes");
  need(input.nodes.length <= 20, "Level-k-based exhaustive recognition is limited to 20 vertices.");
  need(Array.isArray(input.taxa) && input.taxa.length >= 1 && input.taxa.length <= 20, "taxa must contain 1–20 labeled leaves.");
  uniqueStrings(input.taxa.map((taxon) => taxon?.label), "taxa labels");
  const nodeIndex = new Map(input.nodes.map((node, index) => [node, index]));
  need(nodeIndex.has(input.root), "root must name a node.");
  const root = nodeIndex.get(input.root);
  const taxonByNode = new Map();
  for (const taxon of input.taxa) {
    need(taxon && nodeIndex.has(taxon.node) && !taxonByNode.has(taxon.node), "Each taxon must label a distinct network node.");
    taxonByNode.set(taxon.node, taxon.label);
  }
  need(!taxonByNode.has(input.root), "The root cannot be a taxon.");
  need(Array.isArray(input.edges) && input.edges.length >= 1 && input.edges.length <= 20, "The exhaustive search is limited to networks with 1–20 directed edges.");
  const edges = [];
  const edgeIndexByKey = new Map();
  const parents = input.nodes.map(() => []);
  const children = input.nodes.map(() => []);
  for (const [edgeIndex, edge] of input.edges.entries()) {
    need(Array.isArray(edge) && edge.length === 2 && nodeIndex.has(edge[0]) && nodeIndex.has(edge[1]) && edge[0] !== edge[1], `Invalid network edge ${edgeIndex}.`);
    const key = JSON.stringify(edge);
    need(!edgeIndexByKey.has(key), `Network edge ${edgeIndex} is duplicated.`);
    edgeIndexByKey.set(key, edgeIndex);
    const [from, to] = edge.map((node) => nodeIndex.get(node));
    edges.push([from, to]);
    children[from].push(to);
    parents[to].push(from);
  }
  for (const [node, index] of nodeIndex) {
    const indegree = parents[index].length;
    const outdegree = children[index].length;
    if (index === root) {
      need(indegree === 0 && (outdegree === 1 || outdegree === 2), "The rooted almost-binary network's root must have in-degree 0 and out-degree 1 or 2.");
    } else if (taxonByNode.has(node)) {
      need(indegree === 1 && outdegree === 0, `Taxon ${taxonByNode.get(node)} must have in-degree 1 and out-degree 0.`);
    } else {
      need((indegree === 1 && outdegree === 2) || (indegree === 2 && outdegree === 1), `Internal vertex ${node} does not have a rooted-binary tree or reticulation degree.`);
    }
  }
  need(input.nodes.filter((node) => taxonByNode.has(node)).length === input.taxa.length, "Every network leaf must be labeled exactly once.");
  const indegreeRemaining = parents.map((row) => row.length);
  const queue = input.nodes.map((_, index) => index).filter((index) => indegreeRemaining[index] === 0);
  let visited = 0;
  while (queue.length) {
    const node = queue.pop();
    visited += 1;
    for (const child of children[node]) {
      indegreeRemaining[child] -= 1;
      if (indegreeRemaining[child] === 0) queue.push(child);
    }
  }
  need(visited === input.nodes.length, "Network edges must form a directed acyclic graph.");
  const reachable = new Set([root]);
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    for (const child of children[node]) if (!reachable.has(child)) { reachable.add(child); pending.push(child); }
  }
  need(reachable.size === input.nodes.length, "Every network vertex must be reachable from the root.");
  need(Number.isSafeInteger(input.k) && input.k >= 0 && input.k <= 20, "k must be an integer from 0 to 20.");
  return { nodes: input.nodes, nodeIndex, edgeIndexByKey, edges, parents, root, taxonByNode, k: input.k };
}

function biconnectedEdgeBlocks(nodeCount, edges) {
  const adjacency = Array.from({ length: nodeCount }, () => []);
  edges.forEach(([u, v], edgeId) => {
    adjacency[u].push([v, edgeId]);
    adjacency[v].push([u, edgeId]);
  });
  const discovery = Array(nodeCount).fill(-1);
  const low = Array(nodeCount).fill(-1);
  const edgeStack = [];
  const blocks = [];
  let clock = 0;
  const emitBlockThrough = (lastEdgeId) => {
    const block = [];
    while (edgeStack.length) {
      const edgeId = edgeStack.pop();
      block.push(edgeId);
      if (edgeId === lastEdgeId) break;
    }
    if (block.length) blocks.push(block);
  };
  const visit = (node, parentEdgeId) => {
    discovery[node] = low[node] = clock;
    clock += 1;
    for (const [neighbor, edgeId] of adjacency[node]) {
      if (discovery[neighbor] === -1) {
        edgeStack.push(edgeId);
        visit(neighbor, edgeId);
        low[node] = Math.min(low[node], low[neighbor]);
        if (low[neighbor] >= discovery[node]) emitBlockThrough(edgeId);
      } else if (edgeId !== parentEdgeId && discovery[neighbor] < discovery[node]) {
        edgeStack.push(edgeId);
        low[node] = Math.min(low[node], discovery[neighbor]);
      }
    }
  };
  for (let node = 0; node < nodeCount; node += 1) if (discovery[node] === -1) visit(node, -1);
  return blocks;
}

function levelOfSupportNetwork(network, selectedEdgeIds) {
  const indegree = Array(network.nodeIndex.size).fill(0);
  const outdegree = Array(network.nodeIndex.size).fill(0);
  const children = Array.from({ length: network.nodeIndex.size }, () => []);
  const selectedEdges = [];
  for (const edgeId of selectedEdgeIds) {
    const [from, to] = network.edges[edgeId];
    indegree[to] += 1;
    outdegree[from] += 1;
    children[from].push(to);
    selectedEdges.push([from, to]);
  }
  for (let node = 0; node < network.nodes.length; node += 1) {
    if (node === network.root) {
      if (indegree[node] !== 0 || outdegree[node] < 1 || outdegree[node] > 2) return null;
    } else if (network.taxonByNode.has(network.nodes[node])) {
      if (indegree[node] !== 1 || outdegree[node] !== 0) return null;
    } else if (indegree[node] < 1 || indegree[node] > 2 || outdegree[node] < 1 || outdegree[node] > 2) return null;
  }
  const reachable = new Set([network.root]);
  const pending = [network.root];
  while (pending.length) {
    const node = pending.pop();
    for (const child of children[node]) if (!reachable.has(child)) { reachable.add(child); pending.push(child); }
  }
  if (reachable.size !== network.nodeIndex.size) return null;
  const blocks = biconnectedEdgeBlocks(network.nodeIndex.size, selectedEdges);
  let level = 0;
  for (const block of blocks) {
    const vertices = new Set(block.flatMap((edgeId) => selectedEdges[edgeId]));
    let reticulationCount = 0;
    for (const vertex of vertices) if (indegree[vertex] === 2) reticulationCount += 1;
    level = Math.max(level, reticulationCount);
  }
  return level;
}

function verifyLevelKBasedRecognition(input, cert) {
  const network = analyzeLevelKBasedInput(input);
  const subsetCount = 2 ** network.edges.length;
  let baseLevel = Infinity;
  let bestSupport = null;
  for (let mask = 1; mask < subsetCount; mask += 1) {
    const selected = [];
    for (let edgeId = 0; edgeId < network.edges.length; edgeId += 1) if (mask & (1 << edgeId)) selected.push(edgeId);
    const level = levelOfSupportNetwork(network, selected);
    if (level !== null && level < baseLevel) {
      baseLevel = level;
      bestSupport = selected;
      if (baseLevel === 0) break;
    }
  }
  need(Number.isFinite(baseLevel), "The supplied network has no spanning almost-binary support network; the input or pinned definition is inconsistent.");
  need(Number.isSafeInteger(cert?.baseLevel) && cert.baseLevel === baseLevel, `Certificate baseLevel must equal the recomputed minimum ${baseLevel}.`);
  const levelKBased = baseLevel <= network.k;
  need(cert?.levelKBased === levelKBased, `Certificate levelKBased must equal the recomputed decision ${levelKBased}.`);
  need(Array.isArray(cert?.supportEdges) && cert.supportEdges.length > 0, "supportEdges must give one minimum-level spanning support-network witness.");
  const supportIds = [];
  const seenSupport = new Set();
  for (const [i, edge] of cert.supportEdges.entries()) {
    need(Array.isArray(edge) && edge.length === 2, `supportEdges[${i}] must be a directed edge pair.`);
    const key = JSON.stringify(edge);
    need(network.edgeIndexByKey.has(key), `supportEdges[${i}] is not an edge of the submitted network.`);
    const edgeId = network.edgeIndexByKey.get(key);
    need(!seenSupport.has(edgeId), `supportEdges[${i}] is duplicated.`);
    seenSupport.add(edgeId);
    supportIds.push(edgeId);
  }
  const witnessLevel = levelOfSupportNetwork(network, supportIds);
  need(witnessLevel === baseLevel, "supportEdges must define a spanning support network whose level equals the exhaustively recomputed minimum.");
  return {
    checkedClaim: `Exhaustively checked all ${subsetCount - 1} nonempty spanning edge subsets of this ${network.edges.length}-edge rooted almost-binary network. Its minimum support-network level is ${baseLevel}; it is ${levelKBased ? "" : "not "}level-${network.k}-based.`,
    scope: "This exactly computes the base level for one supplied rooted almost-binary network with at most 20 vertices and 20 edges. It is exponential finite-instance enumeration, not a structural characterization, fixed-parameter algorithm, or proof of complexity for the general level-k-based recognition problem."
  };
}

function polynomialInterval(terms, box) {
  return terms.reduce((sum, term, termIndex) => {
    need(Array.isArray(term.exponents) && term.exponents.length === box.length, `Polynomial term ${termIndex} has the wrong dimension.`);
    let value = { lo: q(term.coefficient), hi: q(term.coefficient) };
    for (let j = 0; j < box.length; j += 1) value = imul(value, ipow(box[j], term.exponents[j]));
    return iadd(sum, value);
  }, { lo: q0(), hi: q0() });
}

function derivativeInterval(terms, variable, box) {
  return terms.reduce((sum, term) => {
    const exponent = term.exponents[variable];
    if (!exponent) return sum;
    let value = { lo: mul(q(term.coefficient), q(exponent)), hi: mul(q(term.coefficient), q(exponent)) };
    for (let j = 0; j < box.length; j += 1) value = imul(value, ipow(box[j], term.exponents[j] - (j === variable ? 1 : 0)));
    return iadd(sum, value);
  }, { lo: q0(), hi: q0() });
}

function verifyDiscreteEcology(input, cert) {
  need(Array.isArray(input.variables) && input.variables.length >= 1 && input.variables.length <= 4, "variables must contain 1–4 state variables.");
  uniqueStrings(input.variables, "variables");
  need(Array.isArray(input.map) && input.map.length === input.variables.length && input.map.every((terms) => Array.isArray(terms) && terms.length > 0 && terms.length <= 128), "Provide one polynomial output with 1–128 terms per state variable.");
  need(Array.isArray(input.box) && input.box.length === input.variables.length, "box must provide an interval for every state variable.");
  const box = input.box.map((bounds, i) => interval(bounds[0], bounds[1]));
  const images = input.map.map((terms, i) => polynomialInterval(terms, box));
  for (let i = 0; i < box.length; i += 1) need(cmp(images[i].lo, box[i].lo) >= 0 && cmp(images[i].hi, box[i].hi) <= 0, `Map image for ${input.variables[i]} is not contained in the supplied box.`);
  let contraction = q0();
  const rowSums = input.map.map((terms) => qsum(input.variables.map((_, j) => {
    const derivative = derivativeInterval(terms, j, box);
    return cmp(abs(derivative.lo), abs(derivative.hi)) >= 0 ? abs(derivative.lo) : abs(derivative.hi);
  })));
  for (const rowSum of rowSums) if (cmp(rowSum, contraction) > 0) contraction = rowSum;
  need(cmp(contraction, q1()) < 0, "Sup-norm Jacobian row-sum bound is not strictly below 1 on the supplied box.");
  return { checkedClaim: `The rational polynomial map sends the closed box into itself and has exact sup-norm contraction bound ${qstr(contraction)}. Banach's theorem gives a unique attracting fixed point in the box.`, scope: "Applies only to the supplied discrete recurrence and rational box. It does not establish behavior outside that box or for a different parameter set." };
}

function verifyRickerPeriodOneLocalStability(input, cert) {
  const alpha = q(input?.alpha);
  const sigmaSquared = q(input?.sigmaSquared);
  const c0 = q(input?.c0);
  const c1 = q(input?.c1);
  const x = q(input?.fixedPoint?.x);
  const u = q(input?.fixedPoint?.u);
  need(cmp(alpha, q0()) > 0, "The single-species autonomous model requires alpha > 0.");
  need(cmp(sigmaSquared, q0()) > 0 && cmp(sigmaSquared, q(2)) < 0, "Conjecture 2 requires 0 < sigmaSquared < 2.");
  need(!isZero(c1), "Conjecture 2 requires c1 != 0.");
  need(cmp(x, q0()) > 0, "The candidate fixed-point population x must be positive.");
  const exponent = sub(sub(alpha, div(mul(u, u), q(2))), mul(c0, x));
  need(isZero(exponent), "The Ricker population coordinate is fixed only if alpha - u^2/2 - c0*x = 0.");
  need(isZero(sub(u, neg(mul(c1, x)))), "The trait coordinate is fixed only if u = -c1*x for sigmaSquared > 0.");

  const jacobian = [
    [sub(q1(), mul(c0, x)), neg(mul(x, u))],
    [neg(mul(c1, sigmaSquared)), sub(q1(), sigmaSquared)]
  ];
  const trace = add(jacobian[0][0], jacobian[1][1]);
  const determinantValue = sub(mul(jacobian[0][0], jacobian[1][1]), mul(jacobian[0][1], jacobian[1][0]));
  const schurMargins = [sub(add(q1(), determinantValue), trace), add(add(q1(), determinantValue), trace), sub(q1(), determinantValue)];
  need(schurMargins.every((margin) => cmp(margin, q0()) > 0), "The exact 2×2 Jury/Schur inequalities fail; this fixed point is not certified locally asymptotically stable.");

  const suppliedJacobian = qmatrix(cert?.jacobian);
  need(suppliedJacobian.length === 2 && suppliedJacobian.every((row) => row.length === 2) && suppliedJacobian.every((row, i) => row.every((value, j) => eq(value, jacobian[i][j]))), "certificate.jacobian does not match the exact derivative of the supplied Ricker map at the candidate fixed point.");
  const suppliedMargins = vector(cert?.schurMargins, 3, "certificate.schurMargins");
  need(suppliedMargins.every((value, i) => eq(value, schurMargins[i])), "certificate.schurMargins do not match the recomputed exact Jury/Schur inequalities.");
  need(cert?.locallyAsymptoticallyStable === true, "certificate.locallyAsymptoticallyStable must be true.");
  return {
    checkedClaim: `Verified an exact p=1 fixed point of the single-species evolutionary Ricker map and strict local-stability margins ${schurMargins.map(qstr).join(", ")}.`,
    scope: "This checks only one rational-parameter p=1 fixed point with alpha > 0 and its exact local asymptotic stability using the 2×2 Jury test. It does not establish global attraction, rule out other attractors, verify p>1 cycles, or prove an extension theorem for alpha above one."
  };
}

function verifyRickerNeimarkSackerCandidate(input, cert) {
  const alpha = q(input?.alpha);
  const sigmaSquared = q(input?.sigmaSquared);
  const c0 = q(input?.c0);
  const c1 = q(input?.c1);
  const x = q(input?.fixedPoint?.x);
  const u = q(input?.fixedPoint?.u);
  need(cmp(alpha, q0()) > 0 && cmp(alpha, q1()) < 0, "The cited autonomous bifurcation result assumes 0 < alpha < 1.");
  need(cmp(sigmaSquared, q0()) > 0 && cmp(sigmaSquared, q1()) < 0, "This claim is bounded to 0 < sigmaSquared < 1.");
  need(cmp(c0, q0()) > 0 && !isZero(c1), "Require positive c0 and nonzero c1.");
  need(cmp(x, q0()) > 0, "The candidate fixed-point population x must be positive.");
  const exponent = sub(sub(alpha, div(mul(u, u), q(2))), mul(c0, x));
  need(isZero(exponent), "The population coordinate is fixed only if alpha - u^2/2 - c0*x = 0.");
  need(isZero(sub(u, neg(mul(c1, x)))), "The trait coordinate is fixed only if u = -c1*x for sigmaSquared > 0.");

  const jacobian = [
    [sub(q1(), mul(c0, x)), neg(mul(x, u))],
    [neg(mul(c1, sigmaSquared)), sub(q1(), sigmaSquared)]
  ];
  const trace = add(jacobian[0][0], jacobian[1][1]);
  const determinantValue = sub(mul(jacobian[0][0], jacobian[1][1]), mul(jacobian[0][1], jacobian[1][0]));
  need(eq(determinantValue, q1()) && cmp(trace, q(-2)) > 0 && cmp(trace, q(2)) < 0,
    "A Neimark–Sacker linear candidate requires exact determinant 1 and trace strictly between −2 and 2.");
  const suppliedJacobian = qmatrix(cert?.jacobian);
  need(suppliedJacobian.length === 2 && suppliedJacobian.every((row) => row.length === 2) && suppliedJacobian.every((row, i) => row.every((value, j) => eq(value, jacobian[i][j]))), "certificate.jacobian does not match the exact derivative of the supplied Ricker map at the candidate fixed point.");
  need(eq(q(cert?.trace), trace) && eq(q(cert?.determinant), determinantValue), "Supplied trace/determinant do not match the recomputed Jacobian.");
  need(cert?.complexUnitMultipliers === true, "certificate.complexUnitMultipliers must be true.");
  return {
    checkedClaim: `Verified a rational p=1 fixed point with exact determinant 1 and trace ${qstr(trace)} in (−2, 2), so the linearization has a complex-conjugate unit-modulus pair.`,
    scope: "This verifies only the linear candidate condition at one rational autonomous parameter point. It does not check parameter transversality, nonresonance, the first Lyapunov coefficient, existence or direction of a Neimark–Sacker bifurcation, or stability of an invariant curve."
  };
}

function verifyClassicalRickerEquilibriumStability(input, cert) {
  const alpha = Array.isArray(input?.alpha) ? input.alpha.map(q) : [];
  const n = alpha.length;
  need(n >= 1 && n <= 2, "The exact classical Ricker local-stability checker is limited to 1–2 species.");
  const competition = qmatrix(input?.competition);
  const equilibrium = vector(input?.equilibrium, n, "equilibrium");
  need(competition.length === n && competition.every((row) => row.length === n), "competition must be an n×n matrix matching alpha and equilibrium.");
  need(alpha.every((value) => cmp(value, q0()) > 0), "Each autonomous growth rate alpha_i must be positive.");
  need(equilibrium.every((value) => cmp(value, q0()) > 0), "Each equilibrium population must be strictly positive.");
  need(competition.every((row) => row.every((value) => cmp(value, q0()) >= 0)), "Competition coefficients c_ij must be nonnegative.");
  for (let i = 0; i < n; i += 1) {
    const exponent = qsum(competition[i].map((coefficient, j) => mul(coefficient, equilibrium[j])));
    need(eq(alpha[i], exponent), `The candidate is not an interior fixed point: alpha_${i + 1} must equal sum_j c_${i + 1}j*x_j.`);
  }

  const jacobian = equilibrium.map((population, i) => competition[i].map((coefficient, j) => sub(q(i === j ? 1 : 0), mul(population, coefficient))));
  let stabilityMargins;
  if (n === 1) {
    stabilityMargins = [sub(q1(), jacobian[0][0]), add(q1(), jacobian[0][0])];
  } else {
    const trace = add(jacobian[0][0], jacobian[1][1]);
    const determinantValue = sub(mul(jacobian[0][0], jacobian[1][1]), mul(jacobian[0][1], jacobian[1][0]));
    stabilityMargins = [sub(add(q1(), determinantValue), trace), add(add(q1(), determinantValue), trace), sub(q1(), determinantValue)];
  }
  need(stabilityMargins.every((margin) => cmp(margin, q0()) > 0), "The exact 1D or 2D Jury/Schur conditions fail; this equilibrium is not certified locally asymptotically stable.");

  const suppliedJacobian = qmatrix(cert?.jacobian);
  need(suppliedJacobian.length === n && suppliedJacobian.every((row, i) => row.length === n && row.every((value, j) => eq(value, jacobian[i][j]))), "certificate.jacobian does not match the derivative of the classical Ricker map at the candidate equilibrium.");
  const suppliedMargins = vector(cert?.stabilityMargins, stabilityMargins.length, "certificate.stabilityMargins");
  need(suppliedMargins.every((value, i) => eq(value, stabilityMargins[i])), "certificate.stabilityMargins do not match the recomputed exact Jury/Schur conditions.");
  need(cert?.locallyAsymptoticallyStable === true, "certificate.locallyAsymptoticallyStable must be true.");
  return {
    checkedClaim: `Verified an autonomous p=1 interior equilibrium of the classical ${n}-species Ricker competition map; exact local-stability margins are ${stabilityMargins.map(qstr).join(", ")}.`,
    scope: "Exact only for one supplied autonomous instance with 1–2 species, positive growth rates, nonnegative competition coefficients, and a rational positive equilibrium. It checks local asymptotic stability using the 1D or 2D Jury/Schur conditions; it does not establish global convergence, periodic-environment behavior, results for general n, or that the supplied model represents a biological system."
  };
}

function verifySpatialDynamics(input, cert) {
  need(Array.isArray(input.coefficients) && input.coefficients.length >= 2 && input.coefficients.length <= 17, "Polynomial coefficients must describe degree 1–16 in ascending order.");
  const coefficients = input.coefficients.map(q);
  const lo = q(cert?.rootInterval?.[0]);
  const hi = q(cert?.rootInterval?.[1]);
  need(cmp(lo, hi) < 0, "rootInterval must have positive width.");
  const evaluate = (x) => coefficients.reduceRight((value, coefficient) => add(mul(value, x), coefficient), q0());
  const atLo = evaluate(lo), atHi = evaluate(hi);
  need(isZero(atLo) || isZero(atHi) || cmp(atLo, q0()) !== cmp(atHi, q0()), "Endpoint values do not certify a sign-changing root bracket.");
  const root = isZero(atLo) || isZero(atHi);
  return { checkedClaim: root ? `An exact rational root lies at a bracket endpoint.` : `The supplied rational polynomial has at least one real root in [${qstr(lo)}, ${qstr(hi)}] by an exact sign change.`, scope: "This verifies a root of the supplied finite polynomial only; it is not a validated PDE continuation result or a general wavelength-selection theorem." };
}

function verifyThresholdLinear(input, cert) {
  const w = qmatrix(input.weights);
  const n = w.length;
  need(n <= MAX_DIM && w.every((row) => row.length === n), `Weight matrix must be square and at most ${MAX_DIM} by ${MAX_DIM}.`);
  const theta = vector(input.thresholds, n, "thresholds");
  need(Array.isArray(cert?.support) && cert.support.length > 0 && cert.support.length <= n && cert.support.every((i) => Number.isInteger(i) && i >= 0 && i < n), "support must be a nonempty list of valid zero-based neuron indices.");
  const support = [...new Set(cert.support)].sort((a, b) => a - b);
  need(support.length === cert.support.length, "support must not contain duplicates.");
  const inactive = Array.from({ length: n }, (_, i) => i).filter((i) => !support.includes(i));
  const activeMatrix = support.map((i) => support.map((j) => sub(q(i === j ? 1 : 0), w[i][j])));
  const activeRates = solveLinear(activeMatrix, support.map((i) => theta[i]));
  need(activeRates.every((x) => cmp(x, q0()) > 0), "The active equilibrium coordinates must be strictly positive.");
  for (const i of inactive) {
    const drive = add(theta[i], qsum(support.map((j, k) => mul(w[i][j], activeRates[k]))));
    need(cmp(drive, q0()) < 0, `Inactive neuron ${i} must have strictly negative input for the local stability certificate.`);
  }
  const a = support.map((i) => support.map((j) => sub(w[i][j], q(i === j ? 1 : 0))));
  const p = qmatrix(cert?.lyapunovMatrix);
  need(p.length === support.length && p.every((row) => row.length === support.length), "lyapunovMatrix must match the active support dimension.");
  need(p.every((row, i) => row.every((value, j) => eq(value, p[j][i]))), "lyapunovMatrix must be symmetric.");
  need(isPositiveDefinite(p), "lyapunovMatrix is not positive definite by exact Sylvester criterion.");
  const atp = p[0].map((_, i) => p.map((row) => row[i]));
  const product = (x, y) => x.map((row) => y[0].map((_, j) => qsum(row.map((value, k) => mul(value, y[k][j])))));
  const pa = product(p, a);
  const atpA = product(atp, a);
  const negativeSymmetric = pa.map((row, i) => row.map((value, j) => neg(add(value, atpA[i][j]))));
  need(isPositiveDefinite(negativeSymmetric), "-(AᵀP+PA) is not positive definite by exact Sylvester criterion.");
  return { checkedClaim: `An exact fixed point with support {${support.join(",")}} is verified, and the supplied rational Lyapunov matrix proves the active Jacobian Hurwitz.`, scope: "This proves local asymptotic stability for the supplied threshold-linear system and support only; it does not establish a graph-class characterization or a target-free-clique theorem." };
}

function exactLyapunovMatrix(a) {
  const n = a.length;
  const basis = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i; j < n; j += 1) {
      const e = Array.from({ length: n }, () => Array.from({ length: n }, () => q0()));
      e[i][j] = q1();
      if (i !== j) e[j][i] = q1();
      basis.push({ i, j, e });
    }
  }
  const rows = [];
  const rhs = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i; j < n; j += 1) {
      rows.push(basis.map(({ e }) => {
        let value = q0();
        for (let k = 0; k < n; k += 1) {
          value = add(value, mul(a[k][i], e[k][j]));
          value = add(value, mul(e[i][k], a[k][j]));
        }
        return value;
      }));
      rhs.push(q(i === j ? -1 : 0));
    }
  }
  const coefficients = solveLinear(rows, rhs);
  const p = Array.from({ length: n }, () => Array.from({ length: n }, () => q0()));
  basis.forEach(({ i, j }, index) => {
    p[i][j] = coefficients[index];
    p[j][i] = coefficients[index];
  });
  return p;
}

function verifyCtlmCounterexample(input, cert) {
  const n = input?.nonedgeMatrix?.length;
  need(Number.isInteger(n) && n >= 2 && n <= 8 && input.nonedgeMatrix.every((row) => Array.isArray(row) && row.length === n), "nonedgeMatrix must be square with 2–8 vertices.");
  need(input.nonedgeMatrix.every((row, i) => row.every((value, j) => (value === 0 || value === 1) && (i !== j || value === 0))), "nonedgeMatrix must contain only zero/one entries and have a zero diagonal.");
  const epsilon = q(input.epsilon);
  const delta = q(input.delta);
  const threshold = q(input.threshold);
  need(cmp(epsilon, q0()) > 0 && cmp(delta, q0()) > 0 && cmp(epsilon, div(delta, add(q1(), delta))) < 0, "CTLN parameters must satisfy delta > 0 and 0 < epsilon < delta/(1+delta).");
  need(cmp(threshold, q0()) > 0, "threshold must be positive.");
  const weights = input.nonedgeMatrix.map((row, i) => row.map((nonedge, j) => i === j ? q0() : nonedge ? neg(add(q1(), delta)) : sub(epsilon, q1())));
  const support = cert?.support;
  need(Array.isArray(support) && support.length > 1 && support.every((i) => Number.isInteger(i) && i >= 0 && i < n), "support must contain at least two valid zero-based vertex indices.");
  const selected = [...new Set(support)].sort((a, b) => a - b);
  need(selected.length === support.length, "support must not contain duplicates.");
  let clique = true;
  for (let a = 0; a < selected.length; a += 1) {
    for (let b = a + 1; b < selected.length; b += 1) {
      if (input.nonedgeMatrix[selected[a]][selected[b]] !== 0 || input.nonedgeMatrix[selected[b]][selected[a]] !== 0) clique = false;
    }
  }
  need(!clique, "The certified support is a clique, so it is not a counterexample to the target-free-clique classification.");

  const fullMatrix = weights.map((row, i) => row.map((value, j) => sub(q(i === j ? 1 : 0), value)));
  for (let mask = 1; mask < (1 << n); mask += 1) {
    const indices = Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i));
    const active = indices.map((i) => indices.map((j) => fullMatrix[i][j]));
    need(!isZero(determinant(active)), `CTLN is degenerate: principal matrix for vertex subset {${indices.join(",")}} is singular.`);
    for (let column = 0; column < indices.length; column += 1) {
      const replaced = active.map((row, i) => row.map((value, j) => j === column ? q1() : value));
      need(!isZero(determinant(replaced)), `CTLN is degenerate: uniform-input column replacement for vertex subset {${indices.join(",")}} is singular.`);
    }
  }

  const activeJacobian = selected.map((i) => selected.map((j) => sub(weights[i][j], q(i === j ? 1 : 0))));
  let lyapunovMatrix;
  try {
    lyapunovMatrix = exactLyapunovMatrix(activeJacobian).map((row) => row.map(qstr));
  } catch (error) {
    fail(`No exact Lyapunov witness could be computed for this active Jacobian: ${error.message}`);
  }
  const result = verifyThresholdLinear({ weights: weights.map((row) => row.map(qstr)), thresholds: Array.from({ length: n }, () => qstr(threshold)) }, { support: selected, lyapunovMatrix });
  return {
    checkedClaim: `The exact rational CTLN is legal and nondegenerate. Its nonclique support {${selected.join(",")}} is an exact equilibrium support with a rational Lyapunov stability certificate, so this finite network refutes the target-free-clique classification.`,
    scope: `This checks one supplied CTLN with ${n} vertices using exact rational arithmetic. It does not classify stable supports for other graphs or parameter values, and it does not prove the broader stable-support classification requested by the research target. ${result.scope}`
  };
}

const handlers = {
  "crnt-dynamics": { claims: ["deficiency", "weakly-reversible-existence-guarantee", "deficiency-zero-uniqueness-guarantee", "deficiency-zero-stability-guarantee", "deficiency-zero-no-periodic-orbits"], run: verifyCrnt },
  "stochastic-nonexplosion": { claims: ["finite-generator-drift", "finite-generator-stationary-distribution", "finite-reversible-generator-spectral-gap", "compartment-model-7-generator-row", "critical-one-catalyst-projection-row"], run: (input, cert, envelope) => envelope.claimType === "compartment-model-7-generator-row" ? verifyCompartmentModel7Generator(input, cert) : envelope.claimType === "critical-one-catalyst-projection-row" ? verifyCriticalOneCatalystProjectionRow(input, cert) : verifyStochastic(input, cert, envelope) },
  "identifiability-algebra": { claims: ["nonidentifiability-witness", "mammillary-unidentifiability-finite-witness", "linear-realization-similarity-witness"], run: (input, cert, envelope) => envelope.claimType === "mammillary-unidentifiability-finite-witness" ? verifyMammillaryFiniteWitness(input, cert) : envelope.claimType === "linear-realization-similarity-witness" ? verifyLinearRealizationSimilarity(input, cert) : verifyIdentifiability(input, cert) },
  "boolean-attractors": { claims: ["finite-attractors", "motif-avoidant-attractors", "finite-realization-witness", "finite-update-schedule-attractor-comparison", "finite-node-deletion-attractor-comparison", "finite-signed-architecture-fixed-point-extrema", "finite-signed-async-attractors", "finite-uniform-motif-avoidance-probability", "finite-intervention-observational-equivalence"], run: (input, cert, envelope) => envelope.claimType === "motif-avoidant-attractors" ? verifyMotifAvoidantAttractors(input, cert) : envelope.claimType === "finite-realization-witness" ? verifyFiniteBooleanRealization(input, cert) : envelope.claimType === "finite-update-schedule-attractor-comparison" ? verifyFiniteBooleanScheduleComparison(input, cert) : envelope.claimType === "finite-node-deletion-attractor-comparison" ? verifyFiniteBooleanReductionComparison(input, cert) : envelope.claimType === "finite-signed-architecture-fixed-point-extrema" ? verifyFiniteSignedArchitectureFixedPoints(input, cert) : envelope.claimType === "finite-signed-async-attractors" ? verifyFiniteSignedAsyncAttractors(input, cert) : envelope.claimType === "finite-uniform-motif-avoidance-probability" ? verifyFiniteUniformMotifAvoidanceProbability(input, cert) : envelope.claimType === "finite-intervention-observational-equivalence" ? verifyFiniteInterventionObservationalEquivalence(input, cert) : verifyBoolean(input, cert) },
  "evolution-operators": { claims: ["eigenpair", "positive-eigenpair", "finite-wright-fisher-hitting-time-comparison", "finite-wright-fisher-spectrum-comparison", "finite-adaptive-walk-accessibility", "finite-binary-landscape-epistasis-peak-bound", "finite-mixed-operator-derivative", "finite-polynomial-generator-moment-closure"], run: verifyEvolutionOperators },
  "evolutionary-graphs": { claims: ["finite-fixation-chain", "finite-fixation-conditional-time", "finite-stationary-distribution", "finite-uniform-single-mutant-fixation-curve-equivalence"], run: (input, cert, envelope) => envelope.claimType === "finite-uniform-single-mutant-fixation-curve-equivalence" ? verifyUniformSingleMutantFixationCurvePair(input, cert) : verifyEvolutionaryGraph(input, cert, envelope) },
  "phylogenetic-networks": { claims: ["rooted-tree-triples", "binary-normal-network-triples", "comparable-near-sibling-counterexample", "circular-split-decomposition", "nanuq-plus-sunlet-distance-matrix", "level-k-based-finite-recognition"], run: (input, cert, envelope) => envelope.claimType === "binary-normal-network-triples" ? verifyBinaryNormalNetworkTriples(input, cert) : envelope.claimType === "comparable-near-sibling-counterexample" ? verifyComparableNearSiblingCounterexample(input) : envelope.claimType === "circular-split-decomposition" ? verifyCircularSplitDecomposition(input, cert) : envelope.claimType === "nanuq-plus-sunlet-distance-matrix" ? verifyNanuqPlusSunletDistanceMatrix(input, cert) : envelope.claimType === "level-k-based-finite-recognition" ? verifyLevelKBasedRecognition(input, cert) : verifyPhylogeneticTree(input, cert) },
  "discrete-ecology": { claims: ["box-contraction", "ricker-period-one-local-stability", "ricker-neimark-sacker-linear-candidate", "classical-ricker-period-one-local-stability"], run: (input, cert, envelope) => envelope.claimType === "ricker-period-one-local-stability" ? verifyRickerPeriodOneLocalStability(input, cert) : envelope.claimType === "ricker-neimark-sacker-linear-candidate" ? verifyRickerNeimarkSackerCandidate(input, cert) : envelope.claimType === "classical-ricker-period-one-local-stability" ? verifyClassicalRickerEquilibriumStability(input, cert) : verifyDiscreteEcology(input, cert) },
  "spatial-dynamics": { claims: ["polynomial-root-bracket"], run: verifySpatialDynamics },
  "threshold-linear-networks": { claims: ["stable-support", "target-free-clique-counterexample"], run: (input, cert, envelope) => envelope.claimType === "target-free-clique-counterexample" ? verifyCtlmCounterexample(input, cert) : verifyThresholdLinear(input, cert) }
};

export function verifierCapabilities() {
  return Object.fromEntries(Object.entries(handlers).map(([profileId, handler]) => [profileId, { verifierVersion: VERIFIER_VERSION, claimTypes: handler.claims }]));
}

export function verifyResearchCertificate(envelope) {
  try {
    need(envelope && typeof envelope === "object" && !Array.isArray(envelope), "Certificate envelope must be a JSON object.");
    const byteCount = new TextEncoder().encode(JSON.stringify(envelope)).length;
    need(byteCount <= MAX_CERTIFICATE_BYTES, `Certificate exceeds ${MAX_CERTIFICATE_BYTES} bytes.`);
    need(envelope.schemaVersion === 1, "schemaVersion must be 1.");
    need(typeof envelope.statement === "string" && envelope.statement.trim().length >= 12 && envelope.statement.length <= 2_000, "statement must be 12–2,000 characters describing the exact bounded claim.");
    const handler = handlers[envelope.profileId];
    need(handler, "Unknown verifier profile.");
    need(handler.claims.includes(envelope.claimType), `Unsupported claimType for ${envelope.profileId}. Supported: ${handler.claims.join(", ")}.`);
    need(envelope.input && typeof envelope.input === "object" && !Array.isArray(envelope.input), "input must be a JSON object.");
    need(envelope.certificate && typeof envelope.certificate === "object" && !Array.isArray(envelope.certificate), "certificate must be a JSON object.");
    const result = handler.run(envelope.input, envelope.certificate, envelope);
    return {
      state: "certificate_verified",
      verifierId: envelope.profileId,
      verifierVersion: VERIFIER_VERSION,
      claimType: envelope.claimType,
      checkedClaim: result.checkedClaim,
      scope: result.scope,
      statement: envelope.statement.trim(),
      certificateBytes: byteCount,
      authoritativeForGeneralTheorem: false
    };
  } catch (error) {
    return {
      state: "rejected_or_inconclusive",
      verifierId: envelope?.profileId || null,
      verifierVersion: VERIFIER_VERSION,
      error: error instanceof Error ? error.message : "Certificate could not be verified.",
      authoritativeForGeneralTheorem: false
    };
  }
}

