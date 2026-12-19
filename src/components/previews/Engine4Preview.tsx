import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Edit3, ExternalLink, Loader2, Save } from 'lucide-react';
import type { Engine4Artifact, PipelineRun, StudioState } from '../../types.ts';
import { patchRunArtifactApi } from '../../lib/api.ts';
import { CreativeDirectionBanner } from '../CreativeDirectionBanner.tsx';
import { AiRewriteButton } from '../AiRewriteButton.tsx';
import type { PromotePayload } from './shared.ts';

export const Engine4Preview: React.FC<{
  run?: PipelineRun;
  artifact: Engine4Artifact;
  onStateUpdate?: (next: StudioState) => void;
}> = ({ run, artifact, onStateUpdate }) => {
  const [viewMode, setViewMode] = useState<'rendered' | 'markdown'>('rendered');
  const [copiedMd, setCopiedMd] = useState(false);
  const [editingSeo, setEditingSeo] = useState(false);
  const [seoTitleEdit, setSeoTitleEdit] = useState(artifact.pageTitle);
  const [seoMetaEdit, setSeoMetaEdit] = useState(artifact.metaDescription);
  const [seoVerdictEdit, setSeoVerdictEdit] = useState(artifact.introVerdict);
  const [savingSeo, setSavingSeo] = useState(false);

  useEffect(() => {
    setSeoTitleEdit(artifact.pageTitle);
    setSeoMetaEdit(artifact.metaDescription);
    setSeoVerdictEdit(artifact.introVerdict);
    setEditingSeo(false);
  }, [run?.id, artifact.pageTitle, artifact.metaDescription, artifact.introVerdict]);

  const handleDownloadMd = () => {
    const blob = new Blob([artifact.markdownContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.slug || 'directory-guide'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <CreativeDirectionBanner
        creativeDirection={artifact.creativeDirection}
        scriptPolish={artifact.scriptPolish}
      />

      <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#111827] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-mono text-xs text-slate-400">
            /{artifact.slug} · Keyword: {artifact.targetKeyword}
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-100">{artifact.pageTitle}</h3>
          <p className="mt-1 text-xs text-slate-400">{artifact.metaDescription}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {run && onStateUpdate && (
            <button
              type="button"
              onClick={() => setEditingSeo((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{editingSeo ? 'Close Edit' : 'Edit & AI'}</span>
            </button>
          )}
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A0E17] p-1">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'rendered'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Rendered Matrix
            </button>
            <button
              type="button"
              onClick={() => setViewMode('markdown')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'markdown'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Astro Markdown
            </button>
          </div>
          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.md</span>
          </button>
        </div>
      </div>

      {editingSeo && run && onStateUpdate && (
        <div className="rounded-lg border border-emerald-500/35 bg-[#0A0E17] p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Page Title</label>
                <AiRewriteButton
                  compact
                  currentText={seoTitleEdit}
                  fieldLabel="SEO Page Title"
                  engineId="seo-directory"
                  onApply={setSeoTitleEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <input
                type="text"
                value={seoTitleEdit}
                onChange={(e) => setSeoTitleEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-400">Meta Description</label>
                <AiRewriteButton
                  compact
                  currentText={seoMetaEdit}
                  fieldLabel="SEO Meta Description"
                  engineId="seo-directory"
                  onApply={setSeoMetaEdit}
                  onStateUpdate={onStateUpdate}
                />
              </div>
              <input
                type="text"
                value={seoMetaEdit}
                onChange={(e) => setSeoMetaEdit(e.target.value)}
                className="w-full rounded border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-slate-400">Intro Verdict</label>
              <AiRewriteButton
                compact
                currentText={seoVerdictEdit}
                fieldLabel="SEO Intro Verdict"
                engineId="seo-directory"
                onApply={setSeoVerdictEdit}
                onStateUpdate={onStateUpdate}
              />
            </div>
            <textarea
              rows={3}
              value={seoVerdictEdit}
              onChange={(e) => setSeoVerdictEdit(e.target.value)}
              className="w-full rounded border border-slate-700 bg-[#111827] p-2.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingSeo}
              onClick={async () => {
                setSavingSeo(true);
                try {
                  const updated = await patchRunArtifactApi(
                    run.id,
                    {
                      pageTitle: seoTitleEdit.trim(),
                      metaDescription: seoMetaEdit.trim(),
                      introVerdict: seoVerdictEdit.trim(),
                    },
                    'Updated SEO directory title, meta description & intro verdict.'
                  );
                  onStateUpdate(updated);
                  setEditingSeo(false);
                } finally {
                  setSavingSeo(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {savingSeo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span>Save SEO Copy</span>
            </button>
          </div>
        </div>
      )}

      {viewMode === 'rendered' ? (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 text-sm leading-relaxed text-slate-200">
            {artifact.introVerdict}
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#111827]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                  <th className="px-4 py-3">Product / Tool</th>
                  <th className="px-4 py-3">Best For</th>
                  <th className="px-4 py-3">Key Spec</th>
                  <th className="px-4 py-3 text-right">Price</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3 text-right">Affiliate Slot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-xs sm:text-sm">
                {artifact.products.map((prod) => (
                  <tr key={prod.name} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-100">{prod.name}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        + {prod.pros} · − {prod.cons}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{prod.bestFor}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">{prod.keySpec}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 tabular-nums whitespace-nowrap">
                      {prod.priceRange}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                      {prod.rating.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-400 whitespace-nowrap">
                        <span>{prod.affiliateSlotLabel}</span>
                        <ExternalLink className="h-3 w-3" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#111827] p-5 space-y-3">
            <h4 className="text-sm font-semibold text-slate-100">Buyer FAQs</h4>
            <div className="divide-y divide-slate-800">
              {artifact.faqItems.map((faq) => (
                <div key={faq.question} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm font-medium text-slate-100">{faq.question}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-[#0A0E17] p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="font-mono text-xs text-slate-400">{artifact.slug}.md</span>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(artifact.markdownContent);
                setCopiedMd(true);
                setTimeout(() => setCopiedMd(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              {copiedMd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedMd ? 'Copied Markdown' : 'Copy Markdown'}</span>
            </button>
          </div>
          <pre className="max-h-[480px] overflow-auto font-mono text-xs leading-relaxed text-slate-200">
            {artifact.markdownContent}
          </pre>
        </div>
      )}
    </div>
  );
};

