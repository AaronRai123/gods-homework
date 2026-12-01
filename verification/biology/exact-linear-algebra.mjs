const ZERO = Object.freeze({ n: 0n, d: 1n });
const ONE = Object.freeze({ n: 1n, d: 1n });

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

export function rational(numerator, denominator = 1n) {
  if (denominator === 0n) throw new Error("A rational coefficient cannot have denominator zero.");
  if (denominator < 0n) { numerator = -numerator; denominator = -denominator; }
  const divisor = gcd(numerator, denominator);
  return { n: numerator / divisor, d: denominator / divisor };
}

export function parseRational(value) {
  if (typeof value !== "string" || value.length > 64
    || !/^-?(?:0|[1-9][0-9]{0,29})(?:\/[1-9][0-9]{0,29})?$/.test(value)) {
    throw new Error("Every coefficient must be an integer or fraction encoded as a string.");
  }
  const [numerator, denominator = "1"] = value.split("/");
  return rational(BigInt(numerator), BigInt(denominator));
}

export function add(a, b) {
  if (a.n === 0n) return b;
  if (b.n === 0n) return a;
  return rational(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function subtract(a, b) {
  return add(a, { n: -b.n, d: b.d });
}

export function multiply(a, b) {
  if (a.n === 0n || b.n === 0n) return ZERO;
  return rational(a.n * b.n, a.d * b.d);
}

export function divide(a, b) {
  if (b.n === 0n) throw new Error("Division by zero during exact elimination.");
  return rational(a.n * b.d, a.d * b.n);
}

export function isZero(value) { return value.n === 0n; }

export function rank(input) {
  if (!Array.isArray(input) || input.length === 0) return 0;
  const width = input[0].length;
  if (input.some((row) => !Array.isArray(row) || row.length !== width)) throw new Error("Matrix rows have inconsistent lengths.");
  const matrix = input.map((row) => row.map((value) => typeof value === "bigint" ? rational(value) : value));
  let pivotRow = 0;
  for (let column = 0; column < width && pivotRow < matrix.length; column += 1) {
    let selected = pivotRow;
    while (selected < matrix.length && isZero(matrix[selected][column])) selected += 1;
    if (selected === matrix.length) continue;
    [matrix[pivotRow], matrix[selected]] = [matrix[selected], matrix[pivotRow]];
    const pivot = matrix[pivotRow][column];
    for (let col = column; col < width; col += 1) matrix[pivotRow][col] = divide(matrix[pivotRow][col], pivot);
    for (let row = pivotRow + 1; row < matrix.length; row += 1) {
      const factor = matrix[row][column];
      if (isZero(factor)) continue;
      for (let col = column; col < width; col += 1) {
        matrix[row][col] = subtract(matrix[row][col], multiply(factor, matrix[pivotRow][col]));
      }
    }
    pivotRow += 1;
  }
  return pivotRow;
}

export { ZERO, ONE };
