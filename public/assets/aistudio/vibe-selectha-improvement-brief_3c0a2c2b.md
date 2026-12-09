# Vibe Selectha - improvement brief

Prepared 2026-12-02 from the current standalone prototype, roadmap, DnB/jungle playbook, and brand PDF.

## Bottom line

Vibe Selectha already has a distinctive product kernel: **a producer's second set of ears that protects the vibe while making the work visible and playful**. The reactive twin, local-first stem workflow, arrangement handoff, and DnB-specific coaching are a much stronger combination than a generic "AI mixing assistant."

The biggest risk is trying to ship a visualizer, stem splitter, coach, mastering tool, DAW bridge, selfie generator, and VST3 simultaneously. The next release should make one promise exceptionally reliable:

> **While I am producing, Vibe Selectha tells me what the track needs next - or when I should stop - and gives me a fast way to act on it.**

Treat the visual twin as the memorable interface and shareable output; treat the audio diagnosis and actionable coaching as the reason people keep it open.

## Strategic product split: one brand, two focused products

The strongest formulation is to make **Vibe Selectha Live** and **Vibe Selectha Studio** complementary products rather than forcing one interface to solve every job.

| Product | Primary setting | Core promise | Must be excellent at | Explicitly not responsible for in v1 |
|---|---|---|---|---|
| **Vibe Selectha Live** | DAW insert / live performance visual | *Keep the vibe alive while I make music.* | Real-time audio-reactive twin/art, Vibe State, concise coaching, checkpoints, DAW automation, capture-ready output | Stem separation, remastering, long offline analysis, file/library management |
| **Vibe Selectha Studio** | Standalone desktop/web workspace | *Take a finished or in-progress track apart and move it forward.* | Stems, remix/remaster workflows, reference analysis, arrangement packs, exports, batch/offline jobs | Zero-latency DAW monitoring or a dense plugin control surface |

This is not merely a packaging decision. It protects the central beta hypothesis: **does a producer want a live, personality-led companion open inside a session because it helps them make better decisions?** If that test succeeds, Studio becomes the deeper post-session workshop rather than a distraction from the live product.

Both products should share a common analysis/recommendation engine, visual language, account/license identity, project/checkpoint format, and preset/profile system. A checkpoint made in Live should open in Studio with its timestamp, Vibe State evidence, notes, and optional render/export path.

### Inspiration from Visual Lab Pro - learn the pattern, do not copy the product

Greyland Audio's Visual Lab Pro demonstrates a useful market pattern: an audio-reactive product can live both as a DAW plugin and standalone performance app, with visual modes, presets, DAW parameter automation, custom imagery/text, multi-view layouts, and performance/setlist control. Its product page positions it as an audio-reactive visual tool rather than a production coach. [Visual Lab Pro](https://greylandaudio.com/products/visual-lab-pro)

Vibe Selectha should borrow the **interaction grammar**, not the feature list or visual vocabulary:

- **Borrow:** a small, curated set of automatable visual scenes; saveable artist presets; fullscreen/OBS-safe output; MIDI/keyboard performance macros; per-track or master-bus listening; and a simple live-performance scene sequencer.
- **Differentiate:** every visual scene should have production meaning. The twin should communicate density, groove stability, low-end conflict, confidence, and “do not touch it” moments - not simply decorate the signal.
- **Avoid feature parity:** 80+ modes, huge color counts, and generic FX are a separate visualizer business. Start Vibe Selectha Live with 6-10 unmistakably branded scenes built around the twin, terminal, spectral terrain, scanner, and live checkpoint moments.
- **Keep it artist-safe:** use original visual designs, original presets, and rights-cleared user assets. If custom text/imagery is supported, make asset ownership and export rights clear.

### Live product beta: the job to prove

**Beta statement:** *“I keep Vibe Selectha Live on my master bus or a key group while writing because it helps me recognize when the groove is landing, warns me before I bury it, and gives me a striking visual I can record or perform with.”*

Test this in two contexts, but do not confuse them:

1. **Production mode:** a restrained, quiet coach. It delivers only high-confidence, reversible prompts and creates checkpoints.
2. **Performance/capture mode:** a fullscreen visual instrument. It follows audio, transport, MIDI/keyboard macros, and scene changes without interrupting the producer.

The key beta success signal is repeated in-session use: users insert it again next week, save checkpoints, and can name at least one decision it improved. Views or social shares are secondary validation, not the core proof.

## What is already working

- Strong identity: the CRT terminal, animated wireframe twin, "cook a beat" language, and DnB focus feel authored rather than like a dashboard with a mascot attached.
- A credible local-first message: local playback, browser-side separation, local idea storage, stem export, and no mandatory upload are meaningful trust advantages for producers.
- Useful workflow hooks already exist: stems, draggable/saved MIDI arrangements, MIDI clock, reference-ready master controls, loops, idea parking, sparks, and contextual tips.
- The playbook is structured enough to become a real recommendation engine: genre, producer state, and production stage are exactly the metadata required for ranked coaching.
- The roadmap correctly identifies the strongest “show, don’t tell” moments: reference A/B, stem-aware declutter, hum-to-MIDI, checkpoints, and a VST3 bridge.

## Priority plan

### Now: make the prototype dependable enough for a private beta

1. **Define the beta job-to-be-done.** Recruit DnB/jungle producers who have an in-progress mix, not people who merely like music tools. Ask them to complete three tasks: load a track, find one issue with the coach, and export/use one arrangement or stem result.
2. **Instrument locally and ethically.** With explicit opt-in, record only product events: feature used, time-to-first-play, stem completion/failure, recommendation shown/saved/dismissed, export success, and browser/device capability. Do not capture audio, filenames, ideas, or personal content by default.
3. **Add graceful capability gates.** Before a long stem job, show estimated RAM, GPU/CPU path, duration, cancellation behavior, and a “use existing stems instead” route. Detect unsupported browser features before a user commits time.
4. **Turn “Vibe State” into evidence plus action.** “Cluttered” should say why (for example, sustained low-mid density plus reduced transient contrast), confidence level, and give one reversible move: “temporarily mute the newest layer,” “compare in mono,” or “make a 2 dB dynamic dip around the competing band.”
5. **Add checkpointing before adding more features.** A checkpoint should save timestamp, settings, vibe readings, optional note, and an A/B pair. This is the natural answer to the product promise: preserve the moment before over-production begins.
6. **Make consent and privacy visible.** A short in-product privacy card should state which operations happen locally, which depend on a third-party CDN, how to clear local models/data, and what optional diagnostics collect.

### Next: build the product moat

1. **Reference-track analysis + loudness-matched A/B.** This is the highest-value production feature. Start with transparent, non-mystical comparisons: integrated/short-term loudness, low-end balance, mono correlation, spectral tilt, dynamic range, drop/build energy curve, and arrangement density. Never imply that matching a reference makes a track “correct.”
2. **Genre profiles and stem-aware recommendations.** DnB/jungle is the wedge. Build profiles from the playbook and audio features, then make advice conditional: source material, stage, target subgenre, detected confidence, and the user's target state. Example: “Your break and programmed snare overlap at the backbeat; audition this 2.5 dB dynamic dip while the snare lands.”
3. **Checkpoint + Vibe Rewind.** Show the producer the last two or three high-confidence moments, with visual/audio-state diffs. This can become the signature feature, and is more defensible than a generic EQ assistant.
4. **Complete the handoff loop.** Export an explicit “Vibe Pack”: MIDI arrangement, markers, stems/links, a short coaching report, detected BPM/key estimate, reference target, and checkpoint notes. Avoid claiming DAW interoperability beyond formats you actually test.
5. **Hum-to-MIDI as a constrained helper.** Start with single-line melody and clear “best effort” language. Let the user set scale/root, quantization, and target instrument; preserve the audio recording so they can compare.

### Later: expand only after retention proves the core

- Selfie-to-twin/template gallery: excellent acquisition and sharing feature, but not essential to validate weekly production value.
- “Ask the coach”: use retrieval over the curated playbook and return citations to the internal tip/source. It should ask one clarifying question when the mix context is weak rather than fabricate certainty.
- Batch pre-split: valuable for power users, but potentially expensive on browser memory and support burden.
- Render/FX engine: defer until analysis, recommendations, and interoperability are trusted. Processing creates higher expectations and support obligations.

## Product and UX edits

### Reduce cognitive load

The current rack is rich, but a first-time producer can see stems, arrangement, mastering, meters, mood states, idea capture, coaching, and visual controls at once. Keep the personality, but introduce **three modes**:

| Mode | Default surface | Success metric |
|---|---|---|
| Listen | Twin, transport, Vibe State, one next move | User understands the read in under 10 seconds |
| Make | Arrangement, Unstuck, Idea Parking, MIDI export | User captures or advances an idea |
| Finish | Reference/A-B, stems, checkpoints, export | User makes a confident production decision |

Advanced panels can remain discoverable, but should not compete with the first decision.

### Improve language and trust

- Rename or qualify processing controls so their scope is clear: “preview polish” is safer than “master chain” until metering and DSP are production-grade.
- For every AI-style recommendation, expose `what it heard`, `confidence`, `why this suggestion`, and `undo`. This turns a vibe-driven product into a trustworthy creative partner.
- Keep humor in the twin's voice, but never joke when a long local job fails. Use direct recovery language and preserve the user's place.
- Offer an optional “quiet coach” mode: only intervene at actionable, high-confidence moments. Constant nudges can become fatiguing during a long session.
- Add accessibility controls: reduced animation, no scanlines, high-contrast theme, larger type, keyboard map, screen-reader labels for meter values, and volume-safe defaults.

### Validate the visual twin

The face is an advantage, but it should reflect decisions rather than only amplitude. Map a small, explainable vocabulary to visual behavior: low-end conflict, transient clarity, density, groove stability, and confidence. In an expanded view, a user should be able to learn what the face means without guessing.

## Engineering recommendations

### Break the single-file prototype into testable boundaries

The standalone HTML is approximately half a megabyte and contains large inline scripts, embedded face data, UI, DSP, a worker payload, persistence, MIDI writing, and feature logic. It is a productive prototype shape, but costly to maintain and difficult to test or package.

Suggested package boundaries:

```text
apps/
  web/                  # browser UI and onboarding
  plugin/               # JUCE VST3/AU shell
packages/
  core/                 # feature extraction, rules, recommendation schema
  audio-dsp/            # analyzers and preview DSP, deterministic tests
  stems/                # model runner, chunking, progress/cancellation
  midi/                 # SMF writing/parsing and DAW-export tests
  knowledge/            # versioned playbook, sources, profiles
  design-tokens/        # visual themes and shared UI tokens
```

Use TypeScript for the web app, a build tool that supports code splitting, and a CI pipeline that runs linting, unit tests, a production build, and a browser smoke test. Keep a “single-file demo build” only as a generated artifact, not as the source of truth.

### Audio correctness and performance

- Keep real-time analysis separate from offline work. Metering/recommendations can run continuously; separation, pitch extraction, and any heavy model inference should be cancellable/backgrounded with strict memory limits.
- Replace timer-driven audio state where possible with audio-clock/worklet-safe scheduling. Never make the audio callback allocate, fetch, log, or run model inference.
- Define a fixed analysis window/hop, sample-rate conversion policy, channel policy, latency budget, and result smoothing rules. Test with 44.1/48/88.2/96 kHz, mono/stereo, clipped files, silence, and long files.
- Model separation needs explicit error taxonomy: unsupported hardware, browser unsupported, insufficient storage/RAM, timeout, model corruption, user cancellation, and partial-result recovery.
- Cache-bust/version models and verify integrity with a signed manifest plus SHA-256 before use. CDN fallbacks are good for resilience, but pin exact versions and use Subresource Integrity for web dependencies where feasible.
- Release object URLs, close/disconnect AudioNodes, stop media streams, terminate workers, clear intervals, and revoke Blob URLs on source change/unload. Long studio sessions are the test case.
- Add a technical benchmark suite: first meaningful UI, playback start, analysis CPU %, peak memory, model init, 30/180/600-second split time, cancel latency, and export success across supported hardware tiers.

### Security and privacy hardening

- Add a Content Security Policy and avoid remote code execution patterns. The current use of remote fonts/CDN model/runtime assets should be deliberate, pinned, and documented.
- Keep user-provided strings out of HTML sinks; prefer `textContent` and safe DOM construction. The icon-only `innerHTML` uses are low risk today, but establish a rule before user content reaches the interface.
- Put the worker in a separate, versioned file rather than a Blob source when moving beyond prototype. This improves CSP, debugging, caching, and source-map support.
- Provide a “Reset local data” command and a storage inspector showing model size, ideas, selected stem folder permission, and a safe disconnect option.
- Publish a plain-English privacy policy before public beta. “Nothing is uploaded” must remain true for all default paths, including crash reporting and analytics.

### Testing and quality gates

- Unit test MIDI output against parser fixtures in at least two DAWs; test tempo, time signature, markers, section labels, and file drag/save behavior.
- Use golden audio fixtures for analyzers: clean DnB mix, deliberately cluttered mix, quiet intro, vocal-heavy section, mono file, silence, and malformed audio.
- Add automated browser tests for first-run onboarding, model download/cancel, fallback to CPU, source switching, folder reconnection, MIDI export, and reduced-motion mode.
- Add telemetry-free local diagnostic reports users can copy into bug reports: browser version, capability flags, model version, error code, and timing - never audio content by default.
- Ship a compatibility matrix and minimum spec rather than discovering it through support tickets.

## VST3 preparation

### Build Vibe Selectha Live as the narrow VST3 v1

Do not port every browser feature into the first plugin. The recommended VST3 v1 is **Vibe Selectha Live**; “Vibe Guard” can be the focused coaching/checkpoint mode inside it:

- Input: host audio plus transport/tempo/playhead when available.
- Output: meter/analyzer UI, the reactive twin and a small scene library, Vibe State, confidence-ranked DnB coaching, checkpoints, and MIDI/notes export.
- Performance control: host-automatable scene and intensity parameters plus MIDI/keyboard triggers. Make the automation map stable and documented so it can be used in DAW sessions and capture/performance rigs.
- Optional: a clearly labeled non-destructive preview chain; bypass must be sample-accurate and level-matched.
- Exclude from v1: browser-style large-model stem separation, remastering/export queues, webcam/selfie capture, cloud chat, and destructive session editing.

This gets the product inside the DAW while keeping real-time safety, binary size, permissions, and support manageable. Stems, remastering, remixing, source-file management, and longer reference/render workflows belong in **Vibe Selectha Studio**, a companion desktop/web workspace that can import Live checkpoints.

### Live-to-Studio handoff

Create one portable `.vibe` project manifest from the beginning. It should contain no audio by default; it references user-controlled files and stores analysis summaries, profile/version identifiers, timestamps or bars, marker labels, notes, and parameter/scene states. Studio can then offer “Open this checkpoint for deeper work” without promising fragile direct DAW session editing.

### Architecture decisions to make before coding

1. **Use JUCE or an equivalent mature plugin framework.** Design around a shared C++ core for feature extraction/rules, with the web app as another client where practical.
2. **Separate audio and UI threads rigorously.** The audio thread must be lock-free, allocation-free, and bounded. Pass downsampled analysis frames through a lock-free FIFO/ring buffer; never update UI directly from the processor.
3. **Design state from day one.** Version all parameters, plugin state, presets, recommendation settings, and knowledge/profile versions. Treat host save/restore, automation, offline bounce, suspend/resume, and project portability as first-class tests.
4. **Host integration is variable.** Test VST3 against major hosts on Windows/macOS, including play/stop, loop, tempo changes, offline render, sidechain layouts, sample-rate changes, plugin delay compensation, and resizing/scaling.
5. **Plan formats deliberately.** VST3 is essential; AU/AUv3 and AAX each add platform/process burden. Do not promise any format until its release, signing, and validation path are funded.
6. **Make model delivery optional.** Large ONNX models should be a separate, integrity-checked content package with transparent disk use and offline install. Avoid downloading during an audio session. Consider a companion app for model management and non-real-time jobs.
7. **License and crash reporting need a privacy design.** Keep the plugin usable offline with a reasonable grace/activation policy; make reports opt-in and scrub host/project metadata.

### Plugin release checklist

- Code signing/notarization plan for macOS and signed Windows installer plan.
- Automated builds for Apple Silicon + Intel as required, and supported Windows architectures.
- Preset/state backward compatibility policy.
- CPU, XRUN/dropout, latency, and memory budgets established from real host tests.
- DAW-host test matrix and regression sessions committed to the repository.
- Installer/uninstaller, update channel, documentation, support bundle, privacy policy, EULA, and third-party license notice complete before paid release.

## Knowledge and AI-coach strategy

The playbook should not become an unbounded chatbot. Its strength is curated, contextual, production-safe guidance.

- Convert each tip into structured data: `id`, claim, conditions, genres, stage, evidence/source, confidence/limitations, recommended action, revert action, and user outcome.
- Maintain source provenance and a review date for every external claim. Some production “rules” are stylistic starting points, not universal truths; word them as such.
- Create an editorial policy: no plagiarism, no copying of long source phrasing, clear attribution, and a separate rights review for sample/culture/history claims.
- Build a deterministic recommendation layer first; add a language-model explanation layer second. The model should explain or compose from approved tips, not invent mix diagnostics.
- Gather beta feedback on every recommendation: helpful / not helpful / wrong context / too frequent. This becomes a defensible dataset and tuning loop.

## Marketing edges

### Positioning

Lead with the emotional payoff, then prove the utility:

> **Vibe Selectha is your second set of ears with a face - a real-time DnB studio companion that hears when the groove is working, flags when the mix is getting crowded, and helps you move forward without killing the vibe.**

Avoid leading with “AI.” Producers are weary of black-box promises. Lead with “keeps you from over-producing,” “knows DnB,” “private by default,” and “turns a session into a usable handoff.”

### Content that shows the product

1. **The Stop Adding Stuff series:** 15-30 second clips where the twin catches an over-layered drop, shows one diagnostic, and the producer fixes it with one move.
2. **Drop doctor:** submit a short, rights-cleared beta track; show one before/after decision, not a full magic makeover.
3. **Build with the Selectha:** streamer/producer sessions using the clean visualizer view as an OBS scene and a recap of saved checkpoints.
4. **DNB sessions, not generic demos:** a roller, a liquid tune, a jungle break workout, and a vocal-driven track. Each should show the different advice profile.
5. **Founder beta narrative:** “help us teach it when to shut up.” This is sharper and more human than a generic waitlist.

### Community and launch mechanics

- Run a 30-50 person design-partner cohort before a 100-person beta. Require a short intake on DAW/browser/hardware/subgenre and a feedback commitment.
- Reward useful feedback with founding access, a badge/preset pack, or a future discount - not lifetime promises you cannot support.
- Partner with trusted DnB educators and producers for critique sessions, not simple affiliate reads. Their workflow objections will improve the product.
- Build a simple landing page with one looping proof clip, one sentence, privacy stance, supported setup, waitlist, and two real beta quotes. Do not bury the core promise under feature lists.
- Collect case studies in a consistent format: starting problem, one Selectha prompt, action taken, outcome, and producer quote.

## SaaS and monetization viability

### Recommended business model: hybrid, not SaaS-first

Core real-time analysis and a basic plugin should be a one-time purchase or perpetual license with a meaningful free trial. This matches producer expectations and reinforces the local-first promise.

Good recurring value candidates:

- Optional cloud render queue for long stem separation or batch jobs.
- Premium, frequently updated genre packs/playbooks with documented expert contributors.
- Team/education workspace for coaching, shared checkpoints, feedback, and curriculum.
- Content/preset membership only if it delivers steady, tangible value rather than gating the base tool.

Avoid charging a monthly fee merely for a UI that listens locally. It creates churn pressure and undermines trust. If using credits for cloud compute, make the price and usage estimate visible before a job starts.

### Suggested packaging to test

| Tier | Offer | Commercial purpose |
|---|---|---|
| Free web beta | Reactive twin, basic analysis, limited local tips, arrangement sampler | Acquisition and learning |
| Live Creator | VST3 Vibe Selectha Live, checkpoints, scenes, full DnB profiles, DAW automation | Main one-time purchase |
| Studio / cloud credits | Vibe Selectha Studio, optional heavy compute, batch/stem/remix queue, deeper exports | Covers variable costs |
| Education / team | Multi-seat, shared reviews/checkpoints, lesson profiles | Higher-ARPA niche |

Test willingness to pay only after users return for the decision support. A good early signal is not downloads; it is the percentage of active testers who save a checkpoint or act on a recommendation in a second session.

## IP, rights, and brand protection

This is practical product guidance, not legal advice; retain an IP/music-tech attorney before public launch or filing.

1. **Trademark search and filing:** clear “Vibe Selectha” and “Sonic Architects” in the relevant software, audio-plugin, education, and entertainment classes in your launch territories. Secure matching domains and social handles; document first commercial use.
2. **Copyright and ownership:** keep clean contributor agreements assigning code, artwork, audio, face scans, playbook writing, and contractor deliverables to the right entity. Maintain a dated source/release archive.
3. **Face and likeness rights:** the current prototype references a specific person's face. Obtain written consent that covers product use, marketing, derivatives, and revocation/retirement procedure. Do not assume a friendly collaboration is sufficient for a commercial product.
4. **Open-source and model licenses:** inventory every dependency, ONNX model, font, SDK, data source, and code snippet. Verify commercial redistribution, model-weight distribution, attribution, patent clauses, and copyleft obligations before shipping. Generate a third-party notices file automatically.
5. **Music and sample rights:** never use unlicensed commercial tracks, breakbeats, demo loops, or user beta audio in marketing without explicit written permission. Provide a beta upload/feedback agreement that says exactly what happens to submitted material.
6. **Trade secrets:** keep proprietary recommendation rules, model tuning, annotated feedback data, and release process private; use repository access control, secrets management, signed builds, and contractor NDAs where appropriate. Trade-secret protection is operational discipline, not just an NDA.
7. **Patent triage:** do not rush into a patent filing for broad “AI music coach” concepts. Ask counsel for a focused prior-art and patentability review only after the technical differentiation is concrete (for example, a particular real-time diagnostic-to-creative-action workflow).
8. **No false exclusivity claims:** document competitive research and say “designed for” or “unlike typical…” rather than “the first” unless counsel can substantiate it.

## Measurements that decide what to build

- Activation: user loads audio and reaches a meaningful Vibe State in first session.
- Time to value: minutes until a user saves an idea, exports an arrangement, completes a split, or acts on a recommendation.
- Recommendation quality: helpful rate, dismiss rate, repeat-action rate, and “wrong context” reasons.
- Retention: second-session return within 7 days and weekly active producers, segmented by browser/hardware/subgenre.
- Reliability: split completion, cancellation, model initialization, export success, and crash/error rates by device class.
- Commercial readiness: percent who request plugin workflow, price sensitivity by feature bundle, and cloud-job willingness before setting a subscription.

## Suggested next 30 days

1. Freeze the current prototype as a tagged beta baseline and create a short privacy/capability disclosure.
2. Define the shared analysis, checkpoint, preset, and profile schemas; then split the source into Live-safe and Studio/offline capability boundaries.
3. Build one gold-standard Live loop: Vibe State evidence -> one concise reversible prompt -> checkpoint -> a recordable/performance-ready visual moment.
4. Recruit 30 DnB/jungle design partners and test production mode and performance/capture mode separately on real sessions.
5. Build the Studio loop only after that: import a Live checkpoint -> reference/stem/remix work -> arrangement/export pack. Do not make heavy compute a requirement for Live adoption.
6. Start trademark/licensing/likeness diligence before publishing launch assets or a paid beta.

## Final framing

The winning version is not “an AI that mixes your track.” It is **a recognizable creative companion that helps a producer hear the next honest move, protects the good moment, and leaves them in control.** If every feature reinforces that sentence, Vibe Selectha can be both lovable and commercially credible.
