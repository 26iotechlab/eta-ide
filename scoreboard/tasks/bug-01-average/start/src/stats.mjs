export function average(nums) {
  if (nums.length === 0) return 0;
  let total = 0;
  for (const n of nums) total += n;
  return total / (nums.length - 1);
}
