/**
 * Pure line-by-line diff utility for side-by-side script revision review
 * (e.g. comparing Critic Pass 1 vs. Pass 2 / Final Edited Script).
 * Zero external dependencies — works identically in browser & Node 22 tests.
 */

import type { PipelineRun } from '../types.ts';
import { extractEditableFields } from './deliveryValidation.ts';

export type DiffLineKind = 'equal' | 'added' | 'removed';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  leftLineNumber?: number;
  rightLineNumber?: number;
}

export interface DiffStats {
  added: number;
  removed: number;
  unchanged: number;
}

function normalizeToLines(text: string): string[] {
  const cleaned = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  // If text has no newlines (single paragraph script), split on sentence boundaries for readable diffs
  if (!cleaned.includes('\n')) {
    return cleaned
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return cleaned.split('\n');
}

/**
 * Computes a minimal LCS-based line/sentence diff between `beforeText` and `afterText`.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = normalizeToLines(beforeText);
  const b = normalizeToLines(afterText);
  const m = a.length;
  const n = b.length;

  // Build LCS length table
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let leftLine = 1;
  let rightLine = 1;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({
        kind: 'equal',
        text: a[i],
        leftLineNumber: leftLine++,
        rightLineNumber: rightLine++,
      });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({
        kind: 'removed',
        text: a[i],
        leftLineNumber: leftLine++,
      });
      i++;
    } else {
      result.push({
        kind: 'added',
        text: b[j],
        rightLineNumber: rightLine++,
      });
      j++;
    }
  }

  while (i < m) {
    result.push({ kind: 'removed', text: a[i++], leftLineNumber: leftLine++ });
  }
  while (j < n) {
    result.push({ kind: 'added', text: b[j++], rightLineNumber: rightLine++ });
  }

  return result;
}

export function summarizeDiffStats(lines: DiffLine[]): DiffStats {
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const line of lines) {
    if (line.kind === 'added') added += 1;
    else if (line.kind === 'removed') removed += 1;
    else unchanged += 1;
  }
  return { added, removed, unchanged };
}

/**
 * Extracts a baseline draft vs. current final script pair for any PipelineRun so
 * the Review Queue can immediately show what changed between passes or edits.
 */
export function extractRunRevisionPair(run: PipelineRun): {
  beforeLabel: string;
  afterLabel: string;
  beforeText: string;
  afterText: string;
  hasRevisionChange: boolean;
} {
  const current = extractEditableFields(run);
  const a = run.artifact;

  if (a.kind === 'satire-commentary' && a.drafts.length >= 2) {
    const first = a.drafts[0];
    const winning = a.drafts[a.winningDraftIndex] ?? a.drafts[a.drafts.length - 1];
    const beforeText = `${first.hook}\n${first.script}`.trim();
    const afterText = `${winning.hook}\n${winning.script}`.trim();
    return {
      beforeLabel: `Draft Pass ${first.passNumber} (Critic ${first.criticScore}/10)`,
      afterLabel: `Selected Draft Pass ${winning.passNumber} (Critic ${winning.criticScore}/10)`,
      beforeText,
      afterText,
      hasRevisionChange: beforeText !== afterText,
    };
  }

  if (a.kind === 'trend-jacking' && a.candidates.length >= 2) {
    const rejectedOrFirst = a.candidates.find((c) => c.postText !== a.selectedPost) ?? a.candidates[0];
    const beforeText = rejectedOrFirst.postText;
    const afterText = a.selectedPost;
    return {
      beforeLabel: `Alternate Candidate (Critic ${rejectedOrFirst.criticScore}/10)`,
      afterLabel: `Selected Post (Final ${run.finalScore}/10)`,
      beforeText,
      afterText,
      hasRevisionChange: beforeText !== afterText,
    };
  }

  const singleText = [current.hook, current.body].filter(Boolean).join('\n');
  return {
    beforeLabel: 'Original Generation (Rev 1)',
    afterLabel: `Current Version (Rev ${run.revision ?? 1})`,
    beforeText: singleText,
    afterText: singleText,
    hasRevisionChange: false,
  };
}
