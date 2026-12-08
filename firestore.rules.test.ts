/**
 * Phase 0 Security Test Specification for ZeroRun Studio Firestore Rules.
 * Verifies the 12 "Dirty Dozen" adversarial payloads against firestore.rules
 * when executed against the Firebase Emulator Suite (`@firebase/rules-unit-testing`).
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-tenant settings read',
    operation: 'get',
    path: '/users/userA/settings/main',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email user profile write',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: false },
    payload: { ownerId: 'userA', displayName: 'Spoof', role: 'creator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-assigned admin role on create',
    operation: 'create',
    path: '/users/userA',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', displayName: 'Creator', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow ghost field injection on winners',
    operation: 'create',
    path: '/users/userA/winners/win-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      engineId: 'satire-commentary',
      hook: 'Valid hook',
      scriptSnippet: 'Snippet',
      criticScore: 9,
      notes: 'Note',
      addedAt: '2026-12-07T00:00:00.000Z',
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'OwnerId spoofing on winner creation',
    operation: 'create',
    path: '/users/userA/winners/win-2',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userB',
      engineId: 'satire-commentary',
      hook: 'Spoofed owner',
      scriptSnippet: 'Snippet',
      criticScore: 9,
      notes: 'Note',
      addedAt: '2026-12-07T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Document ID poisoning with illegal characters',
    operation: 'create',
    path: '/users/userA/winners/bad$id..hack!',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      engineId: 'satire-commentary',
      hook: 'Valid hook',
      scriptSnippet: 'Snippet',
      criticScore: 8,
      notes: '',
      addedAt: '2026-12-07T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-forged backdated createdAt timestamp',
    operation: 'create',
    path: '/users/userA/history/hash1234',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      topicHash: 'hash1234',
      title: 'Backdated topic',
      engineId: 'satire-commentary',
      status: 'passed',
      loggedAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Silent edit of locked run keeping reviewStatus locked',
    operation: 'update',
    path: '/users/userA/runs/run-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      topicTitle: 'Silently altered title',
      revision: 2,
      editedByHuman: true,
      reviewStatus: 'locked',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Human edit without incrementing revision',
    operation: 'update',
    path: '/users/userA/runs/run-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      topicTitle: 'Altered without revision bump',
      revision: 1,
      editedByHuman: true,
      reviewStatus: 'needs_review',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable ownerId modification on settings',
    operation: 'update',
    path: '/users/userA/settings/main',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userB',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized hook string exceeding 500-char blueprint ceiling',
    operation: 'create',
    path: '/users/userA/winners/win-big',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      ownerId: 'userA',
      engineId: 'satire-commentary',
      hook: 'x'.repeat(1000),
      scriptSnippet: 'ok',
      criticScore: 9,
      notes: 'ok',
      addedAt: '2026-12-07T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Mutation of append-only aiUsage record',
    operation: 'update',
    path: '/users/userA/aiUsage/ai-1',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      totalTokens: 0,
      actualCostUsd: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
];
