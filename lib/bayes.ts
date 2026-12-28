// Naive Bayes over single words. The weights are trained by scripts/clarity2.mjs and ship with the page,
// so a message is still checked without leaving the browser.
import { normalize } from "./spelling.ts";

export type Weights = { prior: number; words: Record<string, number> };

// Links have their own check. Words with digits are left out because the training set had personal data removed
// from its normal messages only, which would teach the classifier that any phone number means a scam.
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b(?:\/\S*)?/gi;

export function tokens(input: string): { word: string; start: number; end: number }[] {
  const { text, origin } = normalize(input.replace(LINK, (m) => " ".repeat(m.length)));
  return [...text.toLowerCase().matchAll(/[\p{L}\p{N}_]{2,}/gu)]
    .filter((m) => !/\d/.test(m[0]))
    .map((m) => ({ word: m[0], ...origin(m.index, m.index + m[0].length) }));
}

/** Log odds of scam against not scam, and the words that raised it, strongest first. */
export function classify(input: string, { prior, words }: Weights) {
  const known = tokens(input).filter((t) => Object.hasOwn(words, t.word));
  return {
    score: known.reduce((sum, t) => sum + words[t.word], prior),
    evidence: known.filter((t) => words[t.word] >= 1).sort((a, b) => words[b.word] - words[a.word]),
  };
}
