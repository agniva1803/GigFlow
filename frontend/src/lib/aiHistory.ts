import type { AiHistoryTurn } from '../types';

export interface ChatTurn {
  id: string;
  question: string;
  /** undefined while waiting; a string once answered. */
  answer?: string;
  failed?: boolean;
}

const MAX_TURNS = 20;
const MAX_CONTENT = 4000;
const MAX_TOTAL = 20000;

/**
 * Builds the plain-text history the server accepts: strictly user/assistant pairs,
 * starting with a user message and ending with an assistant message. Failed or
 * unanswered turns are left out so the alternation can never break.
 */
export const buildHistory = (turns: ChatTurn[]): AiHistoryTurn[] => {
  const pairs = turns
    .filter((t) => !t.failed && typeof t.answer === 'string' && t.answer.trim() !== '')
    .map<AiHistoryTurn[]>((t) => [
      { role: 'user', content: t.question.slice(0, MAX_CONTENT) },
      { role: 'assistant', content: (t.answer as string).slice(0, MAX_CONTENT) },
    ]);
  let kept = pairs.slice(-MAX_TURNS / 2);
  const size = (p: AiHistoryTurn[][]) => p.reduce((n, pair) => n + pair[0].content.length + pair[1].content.length, 0);
  while (kept.length > 0 && size(kept) > MAX_TOTAL) kept = kept.slice(1);
  return kept.flat();
};

export const errorText = (err: unknown): string => {
  const e = err as { response?: { status?: number; data?: { message?: string } }; code?: string };
  if (e?.response?.data?.message) return e.response.data.message;
  if (e?.code === 'ECONNABORTED') return 'The Copilot took too long to answer. Try a narrower question.';
  return 'Could not reach the server. Check your connection and try again.';
};
