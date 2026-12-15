import crypto from 'node:crypto';

export function normalizeQuestionText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeSimilarityHash(text: string): string {
  const normalized = normalizeQuestionText(text);
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

function tokenize(text: string): Set<string> {
  const stopWords = new Set(['the', 'is', 'of', 'in', 'to', 'a', 'an', 'and', 'or', 'for', 'what', 'which', 'are', 'that', 'this']);
  const tokens = normalizeQuestionText(text)
    .split(' ')
    .filter((w) => w.length > 2 && !stopWords.has(w));
  return new Set(tokens);
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function findNearDuplicate(
  candidateText: string,
  existingQuestions: Array<{ id: number; questionText: string }>,
  threshold = 0.72
): { id: number; similarity: number } | null {
  let best: { id: number; similarity: number } | null = null;
  for (const item of existingQuestions) {
    const sim = jaccardSimilarity(candidateText, item.questionText);
    if (sim >= threshold && (!best || sim > best.similarity)) {
      best = { id: item.id, similarity: Number(sim.toFixed(2)) };
    }
  }
  return best;
}
