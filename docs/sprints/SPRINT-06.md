# Sprint 06 — Frontend Modularization, `src/modules/` Toggle & Unified Review Queue UI

- **Branch:** `sprint/06-frontend-modules-queue-ui`
- **Status:** Done
- **Owner Decisions Honored:** Kept `VibeSelectha / JUCE`, `ParadigmShifter DnB`, and `PersonalClientMockup` inside ZeroRunStudio behind isolated, lazy-loaded `src/modules/` feature toggles (defaulting to clean core navigation, 1-click toggle to enable).

## 1. Goal
Decompose oversized frontend files into cohesive modules, isolate optional side-studio modules behind a lazy feature-toggle drawer, and deliver a streamlined daily creator view (`Review & Diff → Cached MP4 → Upload-Post Publish Queue → Critic Calibration`).

## 2. Delivered Scope
- **Isolated Side-Studio Modules (`src/modules/`):**
  - [`src/modules/moduleRegistry.ts`](../../src/modules/moduleRegistry.ts): Feature flags (`vibeSelectha`, `paradigmShifterDnb`, `personalClientMockup`), localStorage persistence, engine filter helpers (`filterEnginesByModules`, `isEngineDisabledByModules`).
  - [`src/modules/lazyModules.tsx`](../../src/modules/lazyModules.tsx): Code-split `React.lazy` entrypoints (`LazyVibeSelecthaLivePanel`, `LazyJucePluginKitPanel`, `LazyParadigmShifterChainPanel`, `LazyPersonalClientMockupView`, `LazyLiveStorefrontMockup`) + `<ModuleLoadingFallback />`.
  - [`src/modules/ModuleToggleDrawer.tsx`](../../src/modules/ModuleToggleDrawer.tsx): 1-click toggle drawer mounted in the sidebar footer (`Side Modules N/3`).
  - Wired into [`src/App.tsx`](../../src/App.tsx), [`src/components/EngineWorkspace.tsx`](../../src/components/EngineWorkspace.tsx), and [`src/components/RoadmapPanel.tsx`](../../src/components/RoadmapPanel.tsx).
- **Frontend Modularization (Zero Regression, Backwards-Compatible Barrels):**
  - [`src/components/EnginePreviews.tsx`](../../src/components/EnginePreviews.tsx) (1,884L → 9L barrel) split into `src/components/previews/{shared,Engine1Preview,Engine2Preview,Engine3Preview,Engine4Preview}.tsx`.
  - [`src/lib/firebaseSync.ts`](../../src/lib/firebaseSync.ts) (1,704L → 31L barrel) split into `src/lib/firebase/{sanitizers,workspaceSync,sideModulesSync}.ts`.
  - Extracted [`src/components/playback/playbackCanvas.ts`](../../src/components/playback/playbackCanvas.ts) (316L) from [`VideoPlaybackSuite.tsx`](../../src/components/VideoPlaybackSuite.tsx).
  - Extracted [`src/components/roadmap/roadmapConstants.ts`](../../src/components/roadmap/roadmapConstants.ts) (385L) from [`RoadmapPanel.tsx`](../../src/components/RoadmapPanel.tsx).
  - Extracted [`src/components/layout/studioNavConfig.ts`](../../src/components/layout/studioNavConfig.ts) and [`src/components/layout/StudioErrorBoundary.tsx`](../../src/components/layout/StudioErrorBoundary.tsx) from [`App.tsx`](../../src/App.tsx).
- **Unified Review, Publish Queue & Critic Calibration UI:**
  - [`src/lib/revisionDiff.ts`](../../src/lib/revisionDiff.ts): Pure LCS line/sentence diff & `extractRunRevisionPair`.
  - [`src/components/ReviewPublishQueuePanel.tsx`](../../src/components/ReviewPublishQueuePanel.tsx): Batch approve/archive, side-by-side revision diff, cached Media Vault MP4 player, live Upload-Post/CMS publish queue with free-tier monthly quota bar, and Critic vs. Real Performance calibration + self-tuner triggers.
  - Added typed client API helpers in [`src/lib/api.ts`](../../src/lib/api.ts) (`fetchPublishQueueApi`, `enqueuePublishJobApi`, `processPublishQueueApi`, `cancelPublishJobApi`, `checkRunCachedMediaApi`, `fetchAnalyticsCalibrationApi`, `runAnalyticsTuneApi`).
- **Verification & Tests:**
  - Added [`tests/modulesAndRevisionDiff.test.ts`](../../tests/modulesAndRevisionDiff.test.ts) (5 new tests; total 65/65 passing via `npm test`).
  - Verified full `npm run verify` (`tsc --noEmit && npm test && vite build`) in GitHub Actions CI.
