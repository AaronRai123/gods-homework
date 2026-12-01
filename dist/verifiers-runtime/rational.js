const Q_RE = /^(-?)(0|[1-9]\d*)(?:\/([1-9]\d*))?$/;

export function q(value) {
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("Rationals must be JSON integers or quoted p/q strings.");
    value = String(value);
  }
  if (typeof value !== "string") throw new Error("Rational value must be an integer or quoted p/q string.");
  const match = value.match(Q_RE);
  if (!match) throw new Error(`Invalid rational: ${value}`);
  if (match[2].length > 128 || (match[3]?.length || 0) > 128) throw new Error("Rational numerator and denominator are limited to 128 digits.");
  const sign = match[1] === "-" ? -1n : 1n;
  const numerator = sign * BigInt(match[2]);
  const denominator = BigInt(match[3] || "1");
  return normalize(numerator, denominator);
}

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

function normalize(n, d) {
  if (d === 0n) throw new Error("Division by zero.");
  if (d < 0n) [n, d] = [-n, -d];
  const divisor = gcd(n, d);
  return { n: n / divisor, d: d / divisor };
}

export const q0 = () => ({ n: 0n, d: 1n });
export const q1 = () => ({ n: 1n, d: 1n });
export const add = (a, b) => normalize(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a, b) => normalize(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a, b) => normalize(a.n * b.n, a.d * b.d);
export const div = (a, b) => normalize(a.n * b.d, a.d * b.n);
export const neg = (a) => ({ n: -a.n, d: a.d });
export const abs = (a) => ({ n: a.n < 0n ? -a.n : a.n, d: a.d });
export const cmp = (a, b) => {
  const delta = a.n * b.d - b.n * a.d;
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
};
export const eq = (a, b) => cmp(a, b) === 0;
export const qstr = (a) => a.d === 1n ? String(a.n) : `${a.n}/${a.d}`;

export function qsum(values) {
  return values.reduce(add, q0());
}

export function qmatrix(matrix) {
  if (!Array.isArray(matrix) || !matrix.length || !matrix.every((row) => Array.isArray(row) && row.length === matrix[0].length)) {
    throw new Error("Expected a nonempty rectangular matrix.");
  }
  return matrix.map((row) => row.map(q));
}

export function matrixRank(matrix) {
  if (!matrix.length) return 0;
  const a = matrix.map((row) => row.slice());
  let rank = 0;
  let col = 0;
  while (rank < a.length && col < a[0].length) {
    let pivot = rank;
    while (pivot < a.length && a[pivot][col].n === 0n) pivot += 1;
    if (pivot === a.length) { col += 1; continue; }
    [a[rank], a[pivot]] = [a[pivot], a[rank]];
    const scale = a[rank][col];
    a[rank] = a[rank].map((value) => div(value, scale));
    for (let row = 0; row < a.length; row += 1) {
      if (row === rank || a[row][col].n === 0n) continue;
      const factor = a[row][col];
      a[row] = a[row].map((value, j) => sub(value, mul(factor, a[rank][j])));
    }
    rank += 1;
    col += 1;
  }
  return rank;
}

export function determinant(matrix) {
  const n = matrix.length;
  if (!n || matrix.some((row) => row.length !== n)) throw new Error("Expected a nonempty square matrix.");
  const a = matrix.map((row) => row.slice());
  let result = q1();
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    while (pivot < n && a[pivot][col].n === 0n) pivot += 1;
    if (pivot === n) return q0();
    if (pivot !== col) { [a[pivot], a[col]] = [a[col], a[pivot]]; result = neg(result); }
    const diagonal = a[col][col];
    result = mul(result, diagonal);
    for (let row = col + 1; row < n; row += 1) {
      if (a[row][col].n === 0n) continue;
      const factor = div(a[row][col], diagonal);
      for (let j = col + 1; j < n; j += 1) a[row][j] = sub(a[row][j], mul(factor, a[col][j]));
      a[row][col] = q0();
    }
  }
  return result;
}

export function solveLinear(matrix, vector) {
  const n = matrix.length;
  if (!n || matrix.some((row) => row.length !== n) || vector.length !== n) throw new Error("Linear system dimensions do not match.");
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    while (pivot < n && a[pivot][col].n === 0n) pivot += 1;
    if (pivot === n) throw new Error("The submitted linear system does not have a unique solution.");
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const scale = a[col][col];
    a[col] = a[col].map((value) => div(value, scale));
    for (let row = 0; row < n; row += 1) {
      if (row === col || a[row][col].n === 0n) continue;
      const factor = a[row][col];
      a[row] = a[row].map((value, j) => sub(value, mul(factor, a[col][j])));
    }
  }
  return a.map((row) => row[n]);
}

export function isPositiveDefinite(matrix) {
  const n = matrix.length;
  if (!n || matrix.some((row) => row.length !== n)) return false;
  for (let i = 1; i <= n; i += 1) {
    const principal = matrix.slice(0, i).map((row) => row.slice(0, i));
    if (determinant(principal).n <= 0n) return false;
  }
  return true;
}

export function interval(lo, hi) {
  const lower = q(lo);
  const upper = q(hi);
  if (cmp(lower, upper) > 0) throw new Error("Interval lower bound exceeds upper bound.");
  return { lo: lower, hi: upper };
}

export function iadd(a, b) { return { lo: add(a.lo, b.lo), hi: add(a.hi, b.hi) }; }
export function ineg(a) { return { lo: neg(a.hi), hi: neg(a.lo) }; }
export function isub(a, b) { return iadd(a, ineg(b)); }
export function imul(a, b) {
  const values = [mul(a.lo, b.lo), mul(a.lo, b.hi), mul(a.hi, b.lo), mul(a.hi, b.hi)];
  return { lo: values.reduce((x, y) => cmp(x, y) <= 0 ? x : y), hi: values.reduce((x, y) => cmp(x, y) >= 0 ? x : y) };
}
export function ipow(a, exponent) {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 8) throw new Error("Polynomial exponents must be integers from 0 through 8.");
  if (exponent === 0) return { lo: q1(), hi: q1() };
  let out = { lo: q1(), hi: q1() };
  for (let i = 0; i < exponent; i += 1) out = imul(out, a);
  if (exponent % 2 === 0 && cmp(a.lo, q0()) <= 0 && cmp(a.hi, q0()) >= 0) out.lo = q0();
  return out;
}
