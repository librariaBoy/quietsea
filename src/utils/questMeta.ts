import type { SideQuest } from '../types';

export type QuestBucket = 'todo' | 'running' | 'parked' | 'archived';

export function getQuestBucket(q: SideQuest): QuestBucket {
  if (q.status === 'queued' || q.status === 'working' || q.status === 'tool_use') {
    return 'running';
  }
  if (q.merged || q.status === 'mastered' || q.status === 'cancelled') {
    return 'archived';
  }
  if (q.status === 'parked') {
    return 'parked';
  }
  // Unmerged waiting_challenge and error items both need user action
  return 'todo';
}

export function deriveQuestTitle(question: string, maxLen = 40): string {
  const clean = (question || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '未命名探索';
  if (clean.length <= maxLen) return clean;

  const sepMatch = clean.match(
    /^(.{6,44}?)(?:[：:？?；;。\n]|，(?=请|要求|并|输出|帮助|覆盖|优先|不要|禁止))/,
  );
  if (sepMatch && sepMatch[1]) {
    const head = sepMatch[1].trim();
    if (head.length >= 6) return head;
  }

  return `${clean.slice(0, maxLen).trim()}…`;
}
