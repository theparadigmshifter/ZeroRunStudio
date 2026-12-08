# ZeroRun Studio — Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants & Master Source of Truth
- **Master Anchor**: `/users/{userId}` is the root workspace record. Every subcollection (`settings`, `winners`, `runs`, `history`, `aiUsage`, `roadmapItems`) enforces the Master Gate by verifying `get(/databases/$(database)/documents/users/$(userId)).data.ownerId == request.auth.uid`.
- **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`.
- **PII Isolation**: No email, phone, or physical address is stored in `/users/{userId}` or any subcollection, and no `allow list` exists on `/users`.
- **Immutability**: `ownerId`, `createdAt`, and `role` cannot be changed after creation.
- **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
- **Review Integrity on `runs`**:
  - Editing copy on an `approved` or `locked` run MUST increment `revision` by 1, set `editedByHuman == true`, and transition `reviewStatus` back to `needs_review`.
  - A `locked` run cannot skip directly to `draft` or silently change `artifact` without returning to `needs_review`.
- **Credential Isolation**: Social API keys and CMS secrets remain exclusively server-side (`.data/social-gates.json`) and are never stored in Firestore.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Cross-Tenant Read**: User B attempts `get` on `/users/userA/settings/main`.
2. **Unverified Email Write**: User A with `email_verified: false` attempts to create `/users/userA`.
3. **Role Self-Escalation**: User A attempts to create `/users/userA` with `{ role: "admin" }`.
4. **Shadow Ghost Field**: User A attempts to create `/users/userA/winners/win-1` with an extra key `isAdmin: true`.
5. **OwnerId Spoofing**: User A attempts to create `/users/userA/winners/win-1` with `ownerId: "userB"`.
6. **ID Poisoning**: User A attempts to create `/users/userA/winners/bad$id..with!chars` or >128 char ID.
7. **Client Timestamp Forgery**: User A attempts to create `/users/userA/history/abc123` with a backdated `createdAt` timestamp instead of `request.time`.
8. **Silent Edit of Locked Run**: User A updates `artifact` on a `locked` run while keeping `reviewStatus: "locked"`.
9. **Revision Tampering**: User A edits a run's `artifact` without incrementing `revision` (`revision: existing.revision`).
10. **Immutable Field Overwrite**: User A attempts to update `ownerId` or `createdAt` on `/users/userA/settings/main`.
11. **Oversized String / Denial of Wallet**: User A attempts to write a 3,000-character `hook` into `/users/userA/winners/win-2` (max 500).
12. **Unbounded Array Injection**: User A attempts to write 25 entries into `settings/main.subreddits` (max 20) or mutate an append-only `/users/userA/aiUsage/{id}` record.
