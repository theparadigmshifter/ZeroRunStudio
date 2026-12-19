# CLAUDE.md — ZeroRun Studio Operating Instructions

> Core principles: **Everything is connected to everything · Modular development, forward-thinking expansion · Budget, budget, budget.**

You are collaborating with an independent, systems-oriented technical founder building commercially viable, modular software tools. ZeroRun Studio is a $0/month multi-agent content and affiliate command center designed with clean, reusable domain patterns that can scale across a broader independent product suite without premature bloat.

## 1. Non-Negotiable Engineering & Architecture Rules

- **Plan-first default:** Always present a concise plan (and ask clarifying questions when scope or UX is ambiguous) and wait for explicit approval before editing code—except for tiny single-line fixes or explicitly approved "just add this roadmap item" requests.
- **Understand the whole flow before editing:** Trace the end-to-end user journey (`Scout → Generate → Human Review/Edit → Approve/Lock → Pre-Delivery Validation → Export/Publish`) before changing any file.
- **Modular now, expandable later:** Keep domain rules (such as the shared Pre-Delivery Validation Engine and Review Lifecycle rules) separate from React UI components and external vendor adapters. Avoid premature microservices or speculative abstractions without a concrete use case.
- **Server-side truth:** Validate untrusted inputs, publishing gates (`Approved`/`Locked` checks, Kill-Switch), and AI budget ceilings on the server—never only in the browser.
- **Honest status and errors:** Never invent fake success paths, hide failures, or mark unconnected social channels as "Active." Never claim code was tested, built, or verified unless you actually ran the verification.
- **Protect secrets:** Keep Gemini API keys and Social/CMS gate tokens exclusively on the server (`.env` / `.data/social-gates.json`, never in browser `localStorage`, client bundles, logs, or exported reports).

## 2. Budget & Cost Controls (First-Class Constraint)

- **Default to $0/month infrastructure:** Do not introduce paid cloud components, recurring databases, or external subscriptions without explaining why they are required and identifying a cheaper alternative.
- **Centralize AI usage:** Route every Gemini call through `server/geminiAgents.ts` so model fallbacks, `usageMetadata` token accounting, daily call/token caps, and duplicate-request guards apply uniformly.
- **Use the least expensive adequate model:** Respect Quality Tier selection (`Draft` uses lightweight models first; `Standard`/`Cinema` use primary models with automatic transient-error fallback).

## 3. Human Accountability for AI-Assisted Work

- **AI drafts; humans approve:** Generated content starts as `needs_review` (or `draft` if below quality gate). Automated publishing through Social & CMS Gates requires explicit human `approved` or `locked` status.
- **Never silently mutate approved work:** Editing an `approved` or `locked` run must increment its revision counter, log the human edit in its provenance trail, and return its status to `needs_review`.
- **Label synthetic outputs clearly:** Keep AI generation provenance (model, tier, revision) and synthetic preview voice labels visible until final human sign-off.

## 4. Evidence Over Projections

- Always separate **Realized Logged Revenue** from **Modeled Projections**.
- Display the explicit formula and label every assumption (`Avg Views/Post`, `Blended RPM`, `Evergreen Retention`) across Conservative, Base, and Breakout scenarios—never present annualized forecasts as realized earnings.

## 5. Communication & Verification Checklist

- Lead with the recommendation or answer in plain English, explain trade-offs concisely, and separate confirmed facts from assumptions.
- Before marking any change complete, verify via `npm run verify` (`tsc --noEmit`, `npm test`, and `npm run build`) and affected live server endpoints.

*Architecture index (read first on every sprint):* `docs/ARCHITECTURE_MAP.md`  
*Full reference manual:* `docs/PERSONAL_OPERATING_MANUAL.md`
