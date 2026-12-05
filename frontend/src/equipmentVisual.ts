const types = [
  { image: 'tripod', pattern: /statyw|tripod/i },
  { image: 'camera', pattern: /sony.*a7/i },
  { image: 'vr', pattern: /quest/i },
  { image: 'microphone', pattern: /nt1/i },
  { image: 'console', pattern: /playstation\s*5|ps5/i },
]

export function productImage(name: string) {
  const match = types.find((type) => type.pattern.test(name))
  return match ? '/equipment/' + match.image + '.webp' : undefined
}
