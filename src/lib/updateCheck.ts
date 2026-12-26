export const CURRENT_VERSION = '0.6.5n'
export const GITHUB_REPO = 'Lexapskov/Lathe_FigUI'
export const DISMISSED_VERSION_KEY = 'dismissed_update_version'

function parseVerParts(v: string): { nums: number[]; suffix: string } {
  const clean = v.trim().replace(/^v/i, '')
  const m = clean.match(/^(\d+(?:\.\d+)*)([a-z0-9_-]*)$/i)
  if (!m) return { nums: new Array<number>(), suffix: clean }
  return {
    nums: m[1].split('.').map(n => parseInt(n, 10) || 0),
    suffix: m[2].toLowerCase(),
  }
}

export function semverGt(a: string, b: string): boolean {
  const pa = parseVerParts(a)
  const pb = parseVerParts(b)
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const da = pa.nums[i] ?? 0
    const db = pb.nums[i] ?? 0
    if (da > db) return true
    if (da < db) return false
  }
  return pa.suffix > pb.suffix
}