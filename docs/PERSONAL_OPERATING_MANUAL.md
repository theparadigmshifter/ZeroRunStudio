# Personal Operating Manual & Developer Context (ZeroRun Studio Reference)

**Adopted into ZeroRun Studio:** 7 December 2026  
**Source Version:** Personal Operating Manual v1.0 (6 December 2026)  
**Companion Short Guide:** `CLAUDE.md`

> **Core operating principles**
> 1. Everything is connected to everything.
> 2. Modular development, forward-thinking expansion.
> 3. Budget, budget, budget.

---

## 1. How ZeroRun Studio Applies These Principles

ZeroRun Studio remains strictly focused on its $0/month multi-agent media and affiliate revenue mission, while adopting the shared architectural foundations defined in the Personal Operating Manual so core subsystems remain reusable across future products in the independent suite:

| Operating Principle | Concrete Enforcement in ZeroRun Studio |
| :--- | :--- |
| **Everything is connected** | One canonical `Pre-Delivery Validation Engine` (`src/lib/deliveryValidation.ts`) runs identically on both client UI and Express server dispatch routes. |
| **Modular now, expandable later** | Review lifecycle transitions, delivery rules, AI usage accounting, and external Social/CMS adapters live in dedicated domain modules separated from React views. |
| **Budget, budget, budget** | Centralized AI Usage & Budget Ledger records real Gemini `usageMetadata` tokens, enforces configurable daily call/token ceilings, blocks rapid duplicate requests, and keeps hosting at `$0/mo`. |
| **Human accountability** | Every run tracks `Draft → Needs Review → Approved → Locked`, revision number, synthetic voice provenance, and an audit trail. Editing approved content automatically returns it to `Needs Review`. |
| **Evidence over projections** | Overview revenue tracking separates realized logged payouts from modeled 12-month forecasts, exposing the exact live formula and editable assumptions. |

---

## 2. Executive & Engineering Standards Summary

- **Direction:** Building toward an independent, commercially viable suite of modular tools serving individual creators/professionals, studios, and enterprise teams.
- **Build in the right order:** Stabilize and validate the end-to-end user journey (`Scout → Generate → Review/Edit → Approve/Lock → Validate → Export/Publish`) before layering new features.
- **No silent failures or mock success paths:** Make errors actionable, never swallow save failures, and never show Social Auto-Post as Active when zero gates are connected.
- **Communication:** Warm, professional, concise, direct, constructively critical; separate facts, assumptions, risks, and recommendations.
- **Verification before done:** Run type checks, production build, and affected endpoint checks; never claim unverified work passed.

---

## 3. Shared Domain Contracts Designed for Reuse

1. **Human Review Lifecycle (`ReviewStatus`):**
   - `draft`: Initial unready or below-threshold artifact.
   - `needs_review`: AI-generated or recently edited content awaiting human sign-off.
   - `approved`: Human-reviewed and cleared for delivery.
   - `locked`: Finalized snapshot frozen for automated publishing or handoff.
2. **Pre-Delivery Validation Severities (`ValidationSeverity`):**
   - `block`: Hard gate preventing automated publishing (enforced server-side).
   - `review`: Advisory check surfaced with direct navigation to the affected setting.
   - `pass`: Verified check confirming readiness.
3. **Centralized AI Usage Ledger (`AiUsageEntry`):**
   - Records every LLM call's operation, served model (including fallback), real input/output token counts, latency, `$0.00` Free Tier spend, and paid-equivalent estimate.

*Original uploaded source archived at:* `public/assets/aistudio/PERSONAL_OPERATING_MANUAL_CLAUDE_CODE_572276b3.md`
