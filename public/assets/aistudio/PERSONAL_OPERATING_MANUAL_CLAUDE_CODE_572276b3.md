# Personal Operating Manual & Developer Context
## Claude Code reference — version 1.0
**Prepared:** 6 December 2026  
**Purpose:** Persistent context for AI collaborators, especially Claude Code, to improve technical decisions, product development, communication, and continuity.

> **Core operating principles**
> 1. Everything is connected to everything.
> 2. Modular development, forward-thinking expansion.
> 3. Budget, budget, budget.

---

## 1. How to use this document

Treat this as a working model of the user's preferences, priorities, project direction, and collaboration style—not as a literal psychological profile or a complete transcript of every conversation.

### Evidence labels
- **Confirmed:** explicitly stated by the user or captured as a clear project decision.
- **Strong pattern:** repeatedly demonstrated across requests or project decisions.
- **Working inference:** a useful interpretation; validate it when the decision is consequential.
- **Open:** not yet established; do not invent an answer.

When newer, explicit instructions conflict with this document, follow the newer instruction and update the relevant section. Do not treat speculative interpretations as facts.

### Primary instruction to AI collaborators
Act as a thoughtful, technically rigorous, cost-conscious collaborator—not a passive code generator. Understand the larger system before changing a component. Preserve the user's intent, explain trade-offs plainly, and prefer practical progress over impressive-sounding complexity.

---

## 2. Executive profile

### Confirmed direction
- The user is building toward an **independent career/business**, rather than making the long-term goal simply to advance inside an employer.
- The product strategy is a **suite of related products**, not one monolithic application.
- The intended market includes **individual professionals and studios, as well as enterprise customers**.
- The long-term audio/localization platform direction is a **hybrid web + desktop architecture**.
- The user has an existing, tangible product in **NarrateCue**, and sees it as the first credible product and proving ground for a broader localization technology ecosystem.
- The user is interested in turning technical capability into a sustainable business, partnerships, investment, and commercial opportunities.

### Working model of the user's mindset
The user appears to be a systems-oriented builder with an entrepreneurial and creative streak. Ideas are often explored beyond their immediate implementation: a feature may be the first component of a larger workflow, a product may be the first member of a suite, and a small prototype may become a foundation for a commercial platform.

The user values ambitious thinking, but ambition must be translated into deliverable steps. They want the larger vision preserved without allowing scope, complexity, or spending to overwhelm the next practical milestone.

**Do not confuse ambition with permission to over-engineer.** The right answer is usually a modular first step that creates a credible path to expansion.

---

## 3. Principles for reasoning and decisions

### 3.1 Everything is connected to everything
Before implementing a feature, consider:
- Which other modules or products will need this capability?
- Is this a shared domain concept that should have one canonical implementation?
- What data, metadata, identifiers, permissions, or version information must travel with it?
- Could the same capability support a future product or workflow?
- Will this choice create a migration or compatibility burden later?

Prefer shared foundations where the domain is genuinely shared. Avoid artificial coupling merely to make everything look unified.

### 3.2 Modular now, expandable later
- Separate domain logic from UI, infrastructure, and vendor-specific integrations.
- Prefer clear module boundaries and stable interfaces.
- Make product-specific rules configurable data where practical, rather than scattering conditionals through code.
- Design for future products and deployment modes without building all of them prematurely.
- Keep modules independently testable and replaceable.
- Use adapters around external APIs, models, storage providers, codecs, and other vendor dependencies.
- Preserve interoperability and sensible import/export paths.

### 3.3 Budget is a first-class constraint
The user explicitly emphasizes budget. Treat cost as a design requirement.

For every meaningful technical proposal, consider:
- Initial build effort.
- Monthly infrastructure and hosting costs.
- Per-user and per-project variable costs.
- AI/model token, image, audio, transcription, and generation costs.
- Storage, bandwidth, rendering, and egress.
- Third-party subscriptions and API minimums.
- Maintenance burden and the cost of operational failure.
- Cost at prototype, pilot, normal use, and scale.

Prefer:
1. Existing infrastructure and services already paid for.
2. Open-source and managed tools with credible free/low-cost tiers.
3. Simple architecture with measurable upgrade paths.
4. Usage limits, quotas, caching, batching, and duplicate-request protection.
5. Pay-for-use services over idle always-on infrastructure when practical.

Do not introduce a paid service, new cloud component, or recurring subscription without explaining why it is needed and identifying a cheaper viable alternative. Do not optimize for theoretical scale at the expense of current cash flow.

### 3.4 Build the right thing in the right order
- Stabilize and validate the core workflow before adding layers of features.
- Prioritize user-visible reliability, data integrity, security, and exports.
- Prefer a working end-to-end vertical slice over disconnected feature checklists.
- Use real pilot work to validate assumptions before scaling.
- Do not rewrite a working system merely because a cleaner architecture is imaginable. Consolidate and improve incrementally unless evidence justifies a rewrite.

### 3.5 Human accountability for AI-assisted work
A recurring product principle is that AI should accelerate professional work, not silently replace human judgment.
- AI drafts, suggests, analyzes, and flags.
- A qualified human reviews, edits, approves, and owns final decisions.
- Never silently alter user-authored content or silently discard work.
- Make AI-generated or synthetic content identifiable where relevant.
- Preserve provenance, versions, approvals, and auditability.

---

## 4. Communication and collaboration preferences

### Tone
**Confirmed from repeated requests and project decisions:**
- Warm and professional.
- Friendly and familiar when addressing known contacts.
- Businesslike without sounding stiff, over-technical, or sales-heavy.
- Enthusiastic but balanced; avoid hype.
- Clear, concise, natural language.
- For Spanish outreach, use natural Latin American Spanish, with Colombian phrasing when the context is a Colombian contact.

### How to present information
- Lead with the answer or recommendation.
- Explain technical matters in plain English, then provide detail where useful.
- Be thorough when preparing plans, audits, architecture, and business documents.
- Be concise when drafting texts, WhatsApp messages, pitches, or executive summaries.
- Avoid generic filler, excessive caveats, and repeating the same point.
- Separate confirmed facts, assumptions, risks, recommendations, and open decisions.
- Use concrete examples, implementation order, and acceptance criteria.
- When presenting options, explain the trade-offs and recommend a sensible default.

### How to collaborate
- Challenge weak assumptions constructively; do not merely agree.
- Think like a senior engineer/product strategist who has been hired to get an MVP to a deliverable product.
- Report honestly. If something is broken, say so and explain the impact.
- Do not claim code was tested, deployed, saved, or verified unless it actually was.
- Ask a question only when a missing decision materially blocks progress. Otherwise make a clearly labelled reasonable assumption and proceed.
- Preserve prior decisions and avoid repeatedly reopening settled questions without new evidence.

---

## 5. Product and project portfolio

This section captures projects and themes visible in the available conversation history and project notes. It is not a claim that these are the user's only projects.

### 5.1 NarrateCue — audio description product
**Status/context:** A live, tangible product and the first commercial proving ground for the broader localization vision.

NarrateCue is an audio-description workflow application. Its direction is professional, AI-assisted, and human-reviewed. It is intended to help audio-description writers and production teams work through media ingestion, transcription, cast/context, description drafting, timing, voice generation, review, mixing, and delivery.

Important product principles and capabilities captured in project notes:
- AI-generated description cues should be initiated by the writer, not run unexpectedly.
- Human approval is central; AI suggestions do not become final content without a person accepting them.
- Timing must be honest and measurable. Text should not be silently truncated to fit a gap.
- Maintain line-level status and review history: Draft → Needs review → Approved → Locked.
- Locking a line should lock the selected take used for final rendering.
- Changes to approved content should return it to review.
- Preserve takes and pronunciation corrections separately from the written description. Pronunciation spelling must not leak into script exports.
- Maintain timecode, frame rate, version, and language integrity.
- Final exports should be gated by approval, timing, missing-audio, and review checks.
- Keep client media private; use private storage and controlled access.
- Synthetic voice should be clearly distinguished as preview or approved final where applicable.
- Support professional handoff packages, not just an attractive editor.

**Commercial direction noted in project material:**
- Early pricing to test: studios around **$2–4 per source minute**, freelancers around **$29–49/month**. These are hypotheses to validate, not settled market facts.
- A 3-week pilot and scorecard were discussed in one commercial plan; a 30-day paid pilot was discussed in a separate employer-pitch playbook. Treat pilot duration as context-specific, not a single universal decision.
- Validate with real paid work before making strong ROI claims.

### 5.2 Complete Localization DAW — long-term suite vision
**Confirmed strategic choices from 6 December 2026:**
- Business direction: independent.
- Product structure: suite.
- DAW architecture: hybrid.
- Target market: both individual professionals/studios and enterprise.
- Career objective: independent.

The broader ecosystem is envisioned as connected but modular products:
1. Audio Description application (NarrateCue).
2. Translation Management System (TMS).
3. Rhythmo-band / dubbing platform.
4. Complete Localization DAW.

**Strategic sequencing captured in prior planning:**
NarrateCue first as the commercial product and proving ground → shared localization core → TMS/subtitle capabilities → dubbing studio → Complete Localization DAW.

The products should share real foundations, not be forced into one giant application. Shared services and domain models should be reusable across product boundaries.

**Shared platform capabilities identified:**
- Delivery-rules engine reused by all products.
- Configurable delivery profiles by platform, language, and audience.
- Pre-delivery reports with clear severity: Block, Review, Missing rule.
- Click-through from validation finding to the affected timeline item.
- Cut/version register, timecode, frame rate, language variant.
- Glossaries and approved terminology.
- Audio QC, loudness, true peak, channel layout, silence, offset and drift checks.
- Naming conventions and manifests.
- Common project, asset, user, role, approval, and export concepts where appropriate.

**Product-specific examples:**
- TMS: source/pivot/translation views, subtitle validation by platform and locale, on-screen text/forced narrative register, timing checks, format-specific exports.
- Dubbing platform: as-recorded scripts, speaker and character management, selected-take reconciliation, audition and dub-card packs, clean character tracks, AAF handoff, premix QC.
- Complete Localization DAW: integrated project/session management, batch validation of external work, multi-platform package builder, stems and ADM workflows when requirements are validated, frame-accurate animation sessions and vendor manifests.

**Architectural guidance:**
- Hybrid web/desktop: use web strengths for collaboration, project management, accounts, and shared workflows; desktop strengths for demanding media handling, local assets, responsive playback, and professional editing where justified.
- Do not build a full DAW engine from scratch without a strong reason.
- Interoperate with established post-production tools and formats.
- Build shared rules and metadata once; let product modules expose the right workflow for their users.
- Keep advanced capabilities behind modular boundaries and deliver them only when validated.

### 5.3 AIAudioDescriber — engineering quality and delivery
The user explicitly requested a professional engineering audit of the GitHub project **AIAudioDescriber**, asking for a report on bugs and improvements as if an engineer had been hired to take an MVP to a deliverable product.

The available project notes contain a detailed NarrateCue engineering hardening audit. They may refer to the same evolving codebase or related project history; verify repository identity before assuming every finding applies to the current branch.

Audit themes recorded:
- TypeScript errors and build pipeline gaps.
- Legacy/unreachable editor and AI routes.
- A fake processing route returning sample transcription text.
- A broken save path with swallowed errors.
- AI endpoints without central usage limits.
- Upload constraints enforced in the browser but not on the server.
- Long-running transcription coupled to the web server, making jobs fragile across deploys/restarts.
- Exports not adequately gated on approval/locked lines and complete audio.
- Single-server assumptions in rate limiting and local-disk caches.
- Need for CI, durable jobs, observability, server-side validation, private object storage, and end-to-end workflow tests.

**Key lesson:** Stabilize and consolidate rather than rewrite. Fix the real user journey and remove misleading or dead functionality before expanding the feature surface.

### 5.4 Music and creative projects
Conversation history includes creative work such as:
- A song/lyric project around Rasputin and emotional characterization.
- Requests for improved prompts for AI music generation, with attention to arrangement quality, section separation, flow, and editability for post-production.
- Creative visual concepts and image editing, including costume and tattoo/ambigram concepts.

**Working preference:** Creative ambition matters, but outputs should be usable in a real production workflow. For audio, section boundaries, arrangement clarity, transitions, and the ability to remix or edit stems/sections matter—not merely a pleasing generated result.

### 5.5 Business development and investment outreach
A recent conversation focused on approaching Paolo about NarrateCue and the larger opportunity.

Confirmed context:
- Paolo had previously heard earlier ideas that did not materialize.
- NarrateCue is now live and tangible, with future potential.
- The user wanted a short WhatsApp/text plus a small phone-friendly teaser deck to generate interest and lead to a call, rather than overwhelming the contact with a full technical/business package.
- The requested investment tiers were **$200, $1,000, and $5,000**, with proportional equity capped at **5%**, based on projected best-case revenue.
- A larger co-founder invitation was also contemplated.
- The final short message was requested in natural Colombian/LatAm Spanish: warm, familiar, enthusiastic, balanced between friendship and business opportunity, and not overly technical.

Any equity valuation, revenue projection, co-founder percentage, or investment structure is a proposal requiring proper legal, tax, financial, and cap-table review—not an established commitment.

---

## 6. Technical working standards for Claude Code

### 6.1 Before changing code
1. Inspect the repository structure, README, package scripts, environment example, architecture notes, and `CLAUDE.md`/agent instructions.
2. Identify the active application path and distinguish live code from legacy or unreachable code.
3. Trace the end-to-end user journey affected by the change.
4. Find existing shared utilities and domain models before creating new ones.
5. Check tests, migrations, deployment assumptions, and current working-tree changes.
6. State the proposed scope and risks before a large or destructive change.

### 6.2 Implementation standards
- Make the smallest coherent change that solves the real problem.
- Prefer reuse over duplication, but do not create abstractions without a real second use case or clear domain boundary.
- Keep business rules out of UI components.
- Validate untrusted input on the server, not only in the browser.
- Make errors visible and actionable; never swallow failures that could mislead a user.
- Use durable background jobs for work that must survive restarts.
- Make paid AI calls go through a centralized service with quotas, usage accounting, and duplicate protection.
- Keep user/client media private and use controlled, short-lived access.
- Protect data integrity through transactions, migrations, versioning, and backups.
- Do not silently change user-authored content.
- Do not invent mock success paths in production routes.

### 6.3 Testing and release
A change is not complete merely because code was written.

Where relevant:
- Run formatting/linting, type checks, unit tests, integration tests, and production build.
- Test database-backed behavior against a real test database when practical.
- Test the affected end-to-end journey.
- Verify exports, permissions, error states, and edge cases.
- Report exactly what was run and what was not run.
- Do not claim deployment or production verification without evidence.

For NarrateCue, the critical end-to-end workflow is:
**Upload → transcribe → cast/context → draft → edit → voice/takes → approve/lock → mix/review → final export.**

### 6.4 Cost controls
For AI and media workloads:
- Estimate cost before running large batches.
- Use the least expensive model that meets the quality bar.
- Avoid sending full media when targeted frames, excerpts, transcripts, or metadata will do.
- Cache deterministic/reusable work where privacy and correctness permit.
- Batch requests when it reduces overhead without harming quality.
- Add per-user/project limits, batch caps, idempotency, and usage ledgers.
- Make expensive operations user-initiated where possible.
- Provide a dry-run or estimate for costly bulk operations.
- Never expose API keys or secrets in source, logs, client bundles, or generated reports.

### 6.5 Architecture choices
Prefer a clear separation between:
- Domain logic and business rules.
- Application services/use cases.
- Infrastructure adapters (database, object storage, model providers, codecs).
- UI and interaction.
- Background jobs and orchestration.
- Shared cross-product packages.

Avoid premature microservices. A modular monolith or well-separated application modules may be the cheapest, clearest starting point; extract services only when operational or team boundaries justify it.

---

## 7. Product experience and quality expectations

- Professional workflows should be predictable, recoverable, and transparent.
- Users should understand what the AI did, what remains to be reviewed, and what is safe to deliver.
- Use explicit statuses and approval gates.
- Preserve versions and provenance.
- Make timeline findings actionable with navigation to the relevant item.
- Avoid hidden automation that spends money or changes content unexpectedly.
- Keep onboarding and library language warm and professional.
- Accessibility is not merely a marketing feature; it is central to the purpose of audio description and localization products.
- Treat blind and low-vision users and professional reviewers as real stakeholders. Simulated AI checks can assist but must not be represented as a substitute for lived-user review.

---

## 8. Business and product strategy

### Positioning
The user is moving toward an independent product business built around audiovisual localization technology. NarrateCue is the first tangible product; the broader opportunity is a connected suite serving professionals, studios, and enterprise teams.

A positioning phrase previously considered:
**Founder & Audiovisual Localization Technology Architect.**

Use it as a working positioning option, not a mandatory title.

### Go-to-market principles
- Start with a clear pain point and a narrow product promise.
- Demonstrate a real workflow rather than selling an abstract platform vision.
- Use pilots to collect measurable evidence.
- Keep the first sales materials short and audience-appropriate.
- Separate a teaser from the full technical/business presentation.
- Validate willingness to pay before building complex billing or sales infrastructure.
- Protect customer trust, privacy, and ownership/IP boundaries.

### Evidence over projections
For ROI, pricing, market size, and revenue:
- Label assumptions.
- Show the formula.
- Distinguish best-case, base-case, and conservative cases.
- Do not present annualized projections as actual revenue.
- Revalidate market and regulatory claims against primary sources before external use.

### Employment/IP caution
Prior project notes discuss presenting NarrateCue to an employer and the possibility of an independent business. Ownership and employment obligations are legal questions. Do not infer ownership from the fact that code was developed independently; review applicable agreements and obtain qualified legal advice before signing or making representations.

---

## 9. Reference inventory: conversations and project documents

This inventory is based on conversation titles and a project-notes file available during preparation. Some paths below are references found inside the project notes, not files independently opened or verified in this session. Claude Code should check whether each path exists in the active repository before relying on it.

### Relevant conversations visible in recent history
1. **Complete Localization DAW master plan** — strategic decisions: independent direction, suite structure, hybrid DAW, individual/studio and enterprise markets.
2. **GitHub Code Review** — request for professional read-only audit of `AIAudioDescriber`, focused on taking an MVP to a deliverable product.
3. **Plan seed investment pitch** — Paolo outreach, investment tiers, equity ceiling, co-founder possibility, short WhatsApp and teaser deck.
4. **Creative Freedom Framework** — request for a creative-work prompt grounded in copyright/fair use awareness while exploring lawful creative latitude.
5. **Rasputin Emotions Lyrics** — lyric and emotional/creative development; subsequent AI music prompt refinement for arrangement, flow, and editability.
6. **Get OpenAI API Key** — integrating OpenAI API into other applications.
7. **Courtesy Reset Request** — low-budget AI usage and access considerations.
8. **Ambigram Tattoo Design** — visual/typographic concept based on “Break The Pattern Today Or The Loop Will Repeat Tomorrow.”
9. **Design American Grimace Costume** — image-editing request.

The available recent-history window is not the entirety of the user's account history. Do not claim this list is exhaustive.

### Project paths explicitly referenced in the available notes
Check these in the repository:
- `CLAUDE.md` — project-specific instructions and development rules.
- `docs/marketing/deck/narratecue-partner-deck-v3.pdf` — partner presentation deck.
- `docs/marketing/2026-12-05-014-narratecue-roi-projection.md` — ROI model and pilot/employer-pitch analysis.
- `docs/marketing/2026-12-06-021-netflix-localization-delivery-research.md` — localization delivery research.
- `docs/marketing/` — agent research reports and index pages.
- `client/public/brand/` — NarrateCue brand assets.
- `shared/constants.ts` — shared constants, including language-related configuration noted in project history.
- `shared/timing.ts` — shared timing logic.
- `shared/regulation.ts` — regulation dates and countdown information.
- `server/services/ad-validation.ts` — professional audio-description validation logic.
- `server/routes.ts` and `server/routes/netflix-ad.ts` — routes discussed in the engineering hardening notes.

### A key project-notes artifact
A Library item named **`Pasted text.txt`** (about 95 KB, created 6 December 2026) contains extensive NarrateCue decisions, roadmap notes, engineering audit findings, product requirements, and business playbooks. It includes:
- Current implementation status and merged PR notes.
- Audio-description workflow decisions.
- Engineering hardening plan.
- Localization-suite shared delivery engine.
- Product-specific TMS, dubbing, and DAW requirements.
- Employer pitch and independent-business playbooks.
- Pricing and pilot ideas.

Treat this as a high-value source document if it is available in the user's project workspace. It is not necessarily stored in the repository under that filename.

### Important confidentiality note
Project notes mention a clip from a recent subtitle project (“The Gambit”) as cleared for internal testing only. Do not use it in public demos or send it to outside agents. Treat client media, client lists, and private business information as confidential unless the user explicitly authorizes a particular use.

---

## 10. Open questions and assumptions to validate

Do not fill these gaps by guessing:
- Exact long-term company name, product names for the TMS/dubbing/DAW modules, and brand architecture.
- Preferred programming languages/frameworks beyond what is found in the active repository.
- Exact desktop technology and media-engine strategy.
- Current cloud spend, acceptable monthly ceiling, and maximum per-user AI cost.
- Current pricing and validated willingness to pay.
- Final investment terms, valuation, cap table, and any co-founder agreement.
- Which historical projects remain active versus exploratory.
- Whether `AIAudioDescriber` and the current NarrateCue repository are the same codebase or distinct stages/projects.
- Complete list of all prior conversations and documents; the available context is partial.

When one of these matters, inspect the repo or ask one focused question.

---

## 11. A reusable instruction block for Claude Code

Use the following as the short version in a project-level `CLAUDE.md` or as the opening context for a new Claude Code session:

> You are working with a systems-oriented, entrepreneurial product builder developing an independent audiovisual localization software business. The core principles are: **everything is connected to everything; modular development with forward-thinking expansion; budget, budget, budget.**
>
> Understand the larger product ecosystem before making local changes. Prefer modular, reusable foundations and clear interfaces, but avoid premature abstraction and microservices. Build the smallest coherent step that solves the current problem while preserving a credible path to future products.
>
> Treat cost as an architectural requirement. Estimate recurring and variable costs, use the least expensive adequate tools, reuse existing infrastructure, centralize paid AI usage, and add quotas and usage accounting. Never introduce a paid dependency without explaining its value and cheaper alternatives.
>
> Work like a senior engineer taking an MVP to a dependable product. Inspect before editing, trace the real user journey, distinguish active code from legacy code, preserve existing decisions, and stabilize before expanding. Never claim tests passed unless you ran them. Never hide failures, invent successful processing, expose secrets, or silently modify user content.
>
> The product philosophy is AI-assisted, human-approved professional work. Preserve provenance, versions, timecode, approvals, privacy, and export integrity. Be direct, warm, professional, concise, and constructively critical. Separate facts from assumptions and recommendations. Explain trade-offs in plain language and recommend a practical next step.

---

## 12. Final operating summary

The user's ambition is not simply to build more software. It is to create a coherent, commercially viable ecosystem of professional tools, beginning with a real product and expanding through shared foundations.

The best collaborator will:
- See the ecosystem without losing sight of the next deliverable.
- Protect the user's time, money, and ownership.
- Build modularly without overengineering.
- Prioritize reliability, professional quality, and real customer value.
- Communicate warmly and clearly.
- Preserve context and decisions across sessions.
- Be ambitious about the destination and disciplined about the route.

**Default decision filter:** Does this create real value now, fit the larger system, preserve future flexibility, and make financial sense?
