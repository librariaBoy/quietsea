import type { MainlineGoal, SideQuest } from '../types';

function plainText(text: string) {
  return text.replace(/^\s*(?:[-*+>] |\d+[.)、]\s*)/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
}

export function questHighlights(q: SideQuest): string[] {
  if (q.status === 'parked') return [plainText(q.question) || '暂存探索'];
  const points = (q.takeaways ?? []).map(plainText).filter(Boolean);
  if (points.length) return [...new Set(points)];
  const short = plainText(q.minimalAnswer || q.mergeNote || '');
  if (short) return [short];

  // Prefer substantive prose over the report template's headings and tables.
  const prose = (q.markdownResult || '').replace(/```[\s\S]*?(?:```|$)/g, '')
    .split('\n').filter(line => !/^\s*(?:#|\||---)/.test(line))
    .map(plainText).filter(line => line && !/[：:]$/.test(line));
  return prose.length ? prose.slice(0, 3) : [plainText(q.question) || '未命名探索'];
}

// Chinese bigrams, Latin terms and decimal measurements work without a tokenizer.
function terms(text: string) {
  const tokens = new Set<string>();
  for (const [word] of text.toLowerCase().matchAll(/[a-z][a-z0-9_]+|\d+\.\d+|\p{Script=Han}+/gu)) {
    if (/^[a-z0-9]/.test(word)) tokens.add(word);
    else for (let i = 1; i < word.length; i++) tokens.add(word.slice(i - 1, i + 1));
  }
  return tokens;
}

export function mapQuests(mainline: MainlineGoal, quests: SideQuest[]): SideQuest[] {
  const steps = mainline.steps.map(step => ({
    id: step.id,
    title: terms(step.title),
    words: terms(step.title + ' ' + (step.description ?? '')),
  }));
  const frequency = new Map<string, number>();
  for (const step of steps) {
    for (const token of step.words) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  return quests.filter(q => q.mainlineId === mainline.id).map(q => {
    const tokens = terms(q.question + ' ' + questHighlights(q)[0]);
    const ranked = steps.map(step => {
      let score = 0;
      for (const token of tokens) {
        if (!step.words.has(token) || frequency.get(token) !== 1) continue;
        if (step.title.has(token) && token.length >= 4) score += 3;
        else score += step.title.has(token) || token.length >= 4 ? 2 : 1;
      }
      return { id: step.id, score };
    }).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    // Only override the default step for a clear match. Never change persisted bindings.
    if (!best || best.id === q.parentStepId || best.score < 3 ||
        best.score - (ranked[1]?.score ?? 0) < 2) return q;
    return { ...q, parentStepId: best.id };
  });
}
