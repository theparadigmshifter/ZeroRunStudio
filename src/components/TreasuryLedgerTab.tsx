import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import type { EngineId, StudioState } from '../types.ts';
import {
  approvePromotionBriefApi,
  fetchTreasuryLedgerApi,
  generatePromotionBriefsApi,
  importTreasuryCsvApi,
  recordTreasuryEntryApi,
  rejectPromotionBriefApi,
  updateTreasuryConfigApi,
  type TreasuryLedgerResponseDto,
} from '../lib/api.ts';

interface TreasuryLedgerTabProps {
  killSwitchActive: boolean;
  onStateUpdate: (next: StudioState) => void;
}

export const TreasuryLedgerTab: React.FC<TreasuryLedgerTabProps> = ({
  killSwitchActive,
  onStateUpdate,
}) => {
  const [data, setData] = useState<TreasuryLedgerResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Manual entry form
  const [desc, setDesc] = useState('');
  const [grossUsd, setGrossUsd] = useState('');
  const [feeUsd, setFeeUsd] = useState('0');
  const [engineId, setEngineId] = useState<EngineId>('satire-commentary');
  const [csvText, setCsvText] = useState('');
  const [showCsv, setShowCsv] = useState(false);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTreasuryLedgerApi();
      setData(res);
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not load treasury ledger.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleRecordManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(grossUsd);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ kind: 'err', text: 'Enter a positive USD amount.' });
      return;
    }
    setBusy('manual');
    setNotice(null);
    try {
      const res = await recordTreasuryEntryApi({
        source: 'manual_api',
        kind: 'payout',
        description: desc.trim() || 'Manual realized payout',
        grossUsd: amount,
        feeUsd: Number(feeUsd) || 0,
        engineId,
      });
      if (res.state) onStateUpdate(res.state);
      setDesc('');
      setGrossUsd('');
      setFeeUsd('0');
      await loadLedger();
      setNotice({ kind: 'ok', text: `Recorded $${amount.toFixed(2)} realized payout into treasury ledger.` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to record entry.' });
    } finally {
      setBusy(null);
    }
  };

  const handleCsvImport = async () => {
    if (!csvText.trim()) return;
    setBusy('csv');
    setNotice(null);
    try {
      const res = await importTreasuryCsvApi(csvText);
      if (res.state) onStateUpdate(res.state);
      setCsvText('');
      setShowCsv(false);
      await loadLedger();
      setNotice({
        kind: 'ok',
        text: `Imported ${res.importedCount} realized entries (${res.deduplicatedCount} duplicate rows skipped).`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'CSV import failed.' });
    } finally {
      setBusy(null);
    }
  };

  const handleTogglePromoGuard = async () => {
    if (!data) return;
    setBusy('guard');
    setNotice(null);
    try {
      await updateTreasuryConfigApi({
        budgetGuard: { enabled: !data.budgetGuard.enabled },
      });
      await loadLedger();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to update guard.' });
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateBriefs = async () => {
    setBusy('generate');
    setNotice(null);
    try {
      const res = await generatePromotionBriefsApi();
      await loadLedger();
      setNotice({
        kind: 'ok',
        text:
          res.created.length > 0
            ? `Generated ${res.created.length} read-only promotion brief${res.created.length > 1 ? 's' : ''}. Explicit human approval required.`
            : res.skippedReasons[0] ?? 'No eligible runs for promotion right now.',
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Brief generation failed.' });
    } finally {
      setBusy(null);
    }
  };

  const handleApproveBrief = async (id: string) => {
    setBusy(`approve-${id}`);
    setNotice(null);
    try {
      await approvePromotionBriefApi(id);
      await loadLedger();
      setNotice({ kind: 'ok', text: `Approved promotion brief ${id} within hard budget caps.` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Approval blocked.' });
    } finally {
      setBusy(null);
    }
  };

  const handleRejectBrief = async (id: string) => {
    setBusy(`reject-${id}`);
    setNotice(null);
    try {
      await rejectPromotionBriefApi(id);
      await loadLedger();
      setNotice({ kind: 'ok', text: `Rejected promotion brief ${id}.` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Reject failed.' });
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
        <Loader2 className="mx-auto mb-2 h-4 w-4 animate-spin text-emerald-400" />
        Loading realized treasury ledger…
      </div>
    );
  }

  const summary = data?.summary;
  const split = data?.splitConfig;
  const guard = data?.budgetGuard;

  return (
    <div className="space-y-4">
      {notice && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            notice.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
              : 'border-red-500/40 bg-red-950/30 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Realized Revenue Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-emerald-400" />
            <h2 className="text-xs font-semibold text-slate-100">
              Realized Treasury Ledger (Strictly Separated from Modeled Projections)
            </h2>
          </div>
          <p className="text-[11px] text-slate-400">
            Ingests HMAC-verified Stripe, Gumroad &amp; Beehiiv webhooks plus manual CSV/API payouts · Profit split:{' '}
            <span className="font-mono text-slate-200">
              {split?.ownerReservePct ?? 70}% Owner / {split?.reinvestmentPoolPct ?? 30}% Reinvest
              {(split?.taxReservePct ?? 0) > 0 ? ` / ${split?.taxReservePct}% Tax` : ''}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLedger()}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-slate-600"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Realized Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">Realized Net Revenue</div>
            <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
              ${summary.totalNetUsd.toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-500">
              {summary.entryCount} entries ({summary.verifiedEntryCount} webhook-verified)
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">
              Owner Reserve ({split?.ownerReservePct ?? 70}%)
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-slate-100">
              ${summary.ownerReserveUsd.toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-500">Protected from ad spend</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">
              Reinvestment Pool ({split?.reinvestmentPoolPct ?? 30}%)
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-sky-300">
              ${summary.reinvestmentPoolUsd.toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-500">
              Spent: ${summary.totalAdSpendUsd.toFixed(2)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#111827] p-3.5">
            <div className="text-[11px] text-slate-400">Available to Promote</div>
            <div className="mt-1 font-mono text-lg font-bold text-amber-300">
              ${summary.availableReinvestmentUsd.toFixed(2)}
            </div>
            <div className="text-[10px] text-slate-500">
              Caps: ${guard?.dailySpendCapUsd ?? 10}/day · ${guard?.monthlySpendCapUsd ?? 50}/mo
            </div>
          </div>
        </div>
      )}

      {/* Manual Payout / CSV Import */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-100">Record Realized Payout / CSV Import</h3>
          <button
            type="button"
            onClick={() => setShowCsv((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600"
          >
            <Upload className="h-3 w-3" />
            <span>{showCsv ? 'Hide CSV Import' : 'Import CSV'}</span>
          </button>
        </div>

        <form onSubmit={handleRecordManual} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Description (e.g. YouTube AdSense Dec payout)"
            className="sm:col-span-4 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100"
          />
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={grossUsd}
            onChange={(e) => setGrossUsd(e.target.value)}
            placeholder="Gross USD"
            className="sm:col-span-2 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100"
          />
          <input
            type="number"
            step="0.01"
            min="0"
            value={feeUsd}
            onChange={(e) => setFeeUsd(e.target.value)}
            placeholder="Fee USD"
            className="sm:col-span-2 rounded-md border border-slate-700 bg-[#0A0E17] px-2.5 py-1.5 text-xs text-slate-100"
          />
          <select
            value={engineId}
            onChange={(e) => setEngineId(e.target.value as EngineId)}
            className="sm:col-span-2 rounded-md border border-slate-700 bg-[#0A0E17] px-2 py-1.5 text-xs text-slate-100"
          >
            <option value="satire-commentary">Engine 01 Satire</option>
            <option value="vintage-comic">Engine 02 Comic</option>
            <option value="trend-jacking">Engine 03 Trend</option>
            <option value="seo-directory">Engine 04 SEO</option>
          </select>
          <button
            type="submit"
            disabled={busy !== null}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        {showCsv && (
          <div className="space-y-2 border-t border-slate-800 pt-3">
            <textarea
              rows={3}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'date,source,description,grossUsd,feeUsd,engineId\n2026-12-19,gumroad,Comic Print Pack,49.00,4.90,vintage-comic'}
              className="w-full rounded-md border border-slate-700 bg-[#0A0E17] p-2.5 font-mono text-[11px] text-slate-100"
            />
            <button
              type="button"
              disabled={busy !== null || !csvText.trim()}
              onClick={() => void handleCsvImport()}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Import CSV Rows
            </button>
          </div>
        )}
      </div>

      {/* ROAS-Gated Promotion Briefs */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-100">
              ROAS-Gated Promotion Briefs (Human Approval + Hard Caps)
            </h3>
            <p className="text-[11px] text-slate-400">
              Read-only recommendations first · Floor {guard?.minHistoricalRoas ?? 1.5}x ROAS · Immediately frozen by Global Kill-Switch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleTogglePromoGuard()}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                guard?.enabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              {guard?.enabled ? 'Paid Promotion Guard: ENABLED' : 'Paid Promotion Guard: READ-ONLY'}
            </button>
            <button
              type="button"
              disabled={busy !== null || killSwitchActive}
              onClick={() => void handleGenerateBriefs()}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Generate Briefs</span>
            </button>
          </div>
        </div>

        {killSwitchActive && (
          <div className="flex items-center gap-2 rounded-md border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Global Kill-Switch is active — all promotion briefs are frozen and approvals blocked.</span>
          </div>
        )}

        {(data?.promotionBriefs ?? []).length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            No promotion briefs yet. Record realized revenue and click <strong>Generate Briefs</strong>.
          </div>
        ) : (
          <div className="divide-y divide-slate-800 rounded-lg border border-slate-800">
            {(data?.promotionBriefs ?? []).map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        b.status === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : b.status === 'frozen_by_kill_switch'
                            ? 'bg-red-500/20 text-red-300'
                            : b.status === 'rejected'
                              ? 'bg-slate-800 text-slate-400'
                              : 'bg-sky-500/20 text-sky-300'
                      }`}
                    >
                      {b.status.replace(/_/g, ' ')}
                    </span>
                    <span className="font-semibold text-slate-100">{b.topicTitle}</span>
                    <span className="font-mono text-emerald-300">
                      ${b.proposedBudgetUsd.toFixed(2)} · {b.projectedRoas}x est ROAS
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{b.rationale}</p>
                </div>

                {b.status === 'proposed' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy !== null || killSwitchActive || !guard?.enabled}
                      onClick={() => void handleApproveBrief(b.id)}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-45"
                      title={
                        guard?.enabled
                          ? 'Approve within hard spend caps'
                          : 'Enable Paid Promotion Guard first'
                      }
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleRejectBrief(b.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:border-red-500/50 hover:text-red-300"
                    >
                      <XCircle className="h-3 w-3" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
