export function nearImageHash(a: string, b: string) {
  let bits = BigInt("0x" + a) ^ BigInt("0x" + b);
  let count = 0;
  while (bits && count <= 5) {
    bits &= bits - 1n;
    count++;
  }
  return count <= 5;
}
