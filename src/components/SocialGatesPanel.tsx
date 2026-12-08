import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  Lock,
  Mail,
  Plug,
  Send,
  Unplug,
  UserPlus,
} from 'lucide-react';
import type {
  HistoryEntry,
  PipelineRun,
  SocialGateId,
  SocialGateStatus,
  StudioConfig,
  StudioState,
} from '../types.ts';
import {
  connectSocialGateApi,
  disconnectSocialGateApi,
  dispatchToSocialGateApi,
  updateRunReviewStatusApi,
} from '../lib/api.ts';
import { evaluatePreDeliveryReport, getEffectiveReviewStatus } from '../lib/deliveryValidation.ts';
import { SocialAccountsGmailManager } from './SocialAccountsGmailManager.tsx';

interface SocialGatesPanelProps {
  gates: SocialGateStatus[];
  runs: PipelineRun[];
  config: StudioConfig;
  history: HistoryEntry[];
  onStateUpdate: (nextState: StudioState) => void;
}

export const SocialGatesPanel: React.FC<SocialGatesPanelProps> = ({
  gates,
  runs,
  config,
  history,
  onStateUpdate,
}) => {
  const [activeTab, setActiveTab] = useState<'accounts' | 'gmail' | 'gates'>('accounts');
  const [expandedGateId, setExpandedGateId] = useState<SocialGateId | null>(null);
  const [formValues, setFormValues] = useState<Record<string, Record<string, string>>>({});
  const [busyGateId, setBusyGateId] = useState<SocialGateId | null>(null);
  const [approvingRun, setApprovingRun] = useState(false);
  const [gateFeedback, setGateFeedback] = useState<
    Record<string, { ok: boolean; message: string; url?: string }>
  >({});
  const [selectedRunId, setSelectedRunId] = useState<string>(runs[0]?.id ?? '');

  const connectedGates = gates.filter((g) => g.connected);
  const directGates = gates.filter((g) => g.category === 'direct_api');
  const cmsGates = gates.filter((g) => g.category === 'creator_cms');

  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;
  const selectedRunReport = selectedRun
    ? evaluatePreDeliveryReport({
        run: selectedRun,
        config,
        socialGates: gates,
        history,
        requireConnectedGate: true,
      })
    : null;
  const selectedReviewStatus = selectedRun ? getEffectiveReviewStatus(selectedRun) : null;

  const updateField = (gateId: SocialGateId, key: string, value: string) => {
    setFormValues((prev) => ({
      ...prev,
      [gateId]: {
        ...(prev[gateId] ?? {}),
        [key]: value,
      },
    }));
  };

  const handleConnect = async (gate: SocialGateStatus, e: React.FormEvent) => {
    e.preventDefault();
    setBusyGateId(gate.id);
    setGateFeedback((prev) => {
      const next = { ...prev };
      delete next[gate.id];
      return next;
    });
    try {
      const updated = await connectSocialGateApi(gate.id, formValues[gate.id] ?? {});
      onStateUpdate(updated);
      setGateFeedback((prev) => ({
        ...prev,
        [gate.id]: {
          ok: true,
          message: 'Live verification passed. Gate is now connected.',
        },
      }));
      setFormValues((prev) => ({ ...prev, [gate.id]: {} }));
      setExpandedGateId(null);
    } catch (err) {
      setGateFeedback((prev) => ({
        ...prev,
        [gate.id]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Verification failed.',
        },
      }));
    } finally {
      setBusyGateId(null);
    }
  };

  const handleDisconnect = async (gateId: SocialGateId) => {
    setBusyGateId(gateId);
    try {
      const updated = await disconnectSocialGateApi(gateId);
      onStateUpdate(updated);
      setGateFeedback((prev) => ({
        ...prev,
        [gateId]: {
          ok: true,
          message: 'Disconnected gate credentials from studio.',
        },
      }));
    } finally {
      setBusyGateId(null);
    }
  };

  const handleDispatch = async (gateId: SocialGateId) => {
    const targetRunId = selectedRunId || runs[0]?.id;
    if (!targetRunId) {
      setGateFeedback((prev) => ({
        ...prev,
        [gateId]: {
          ok: false,
          message: 'Generate a pipeline run first so there is content to dispatch.',
        },
      }));
      return;
    }
    setBusyGateId(gateId);
    try {
      const res = await dispatchToSocialGateApi(gateId, targetRunId);
      setGateFeedback((prev) => ({
        ...prev,
        [gateId]: {
          ok: true,
          message: res.status,
          url: res.externalUrl,
        },
      }));
    } catch (err) {
      setGateFeedback((prev) => ({
        ...prev,
        [gateId]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Dispatch failed.',
        },
      }));
    } finally {
      setBusyGateId(null);
    }
  };

  const renderGateCard = (gate: SocialGateStatus) => {
    const isExpanded = expandedGateId === gate.id;
    const isBusy = busyGateId === gate.id;
    const feedback = gateFeedback[gate.id];
    const currentFields = formValues[gate.id] ?? {};

    return (
      <div
        key={gate.id}
        className={`rounded-lg border p-4 space-y-3 transition-colors ${
          gate.connected
            ? 'border-emerald-500/40 bg-[#111827]'
            : 'border-slate-800 bg-[#111827]'
        }`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{gate.label}</h3>
              <span className="font-mono text-[11px] text-slate-400">· {gate.authType}</span>
            </div>
            <p className="text-xs text-slate-400">{gate.engines}</p>
            <p className="font-mono text-[11px] tabular-nums">
              Status:{' '}
              {gate.connected ? (
                <span className="text-emerald-400 font-semibold">
                  Connected ({gate.accountLabel ?? 'Verified'})
                </span>
              ) : (
                <span className="text-slate-400">Not connected · Draft-Only</span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {gate.connected && runs.length > 0 && (
              <button
                type="button"
                disabled={isBusy || Boolean(selectedRunReport && !selectedRunReport.canPublish)}
                onClick={() => void handleDispatch(gate.id)}
                title={
                  selectedRunReport && !selectedRunReport.canPublish
                    ? 'Approve the selected run above to clear the Pre-Delivery Gate'
                    : 'Send approved run payload to this connected gate'
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-45 whitespace-nowrap"
              >
                {isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Push Approved Run</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpandedGateId(isExpanded ? null : gate.id)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                gate.connected
                  ? 'border-slate-700 bg-[#0A0E17] text-slate-200 hover:border-slate-500'
                  : 'border-emerald-600/60 bg-emerald-600 text-white hover:bg-emerald-500'
              }`}
            >
              <Plug className="h-3.5 w-3.5" />
              <span>{isExpanded ? 'Close' : gate.connected ? 'Update Gate' : 'Connect Gate'}</span>
            </button>

            {gate.connected && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleDisconnect(gate.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-xs font-medium text-red-300 hover:bg-red-950/50 disabled:opacity-50 whitespace-nowrap"
                title="Disconnect gate"
              >
                <Unplug className="h-3.5 w-3.5" />
                <span>Disconnect</span>
              </button>
            )}
          </div>
        </div>

        {(feedback || gate.lastError) && (
          <div
            className={`flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
              feedback?.ok
                ? 'border-emerald-500/35 bg-emerald-950/25 text-emerald-200'
                : 'border-amber-500/35 bg-amber-950/25 text-amber-200'
            }`}
          >
            <div className="flex items-start gap-2">
              {feedback?.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
              <span>{feedback?.message ?? gate.lastError}</span>
            </div>
            {feedback?.url && (
              <a
                href={feedback.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-emerald-300 hover:underline whitespace-nowrap shrink-0"
              >
                <span>View</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}

        {isExpanded && (
          <form
            onSubmit={(e) => void handleConnect(gate, e)}
            className="space-y-3 border-t border-slate-800 pt-3"
          >
            <p className="text-xs text-slate-400">{gate.docsHint}</p>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {gate.fields.map((field) => (
                <div key={field.key} className={gate.fields.length === 1 ? 'md:col-span-2' : ''}>
                  <label className="block text-xs font-medium text-slate-300">
                    {field.label}
                    {field.required ? ' *' : ''}
                  </label>
                  <input
                    type={field.secret ? 'password' : 'text'}
                    required={Boolean(field.required)}
                    value={currentFields[field.key] ?? ''}
                    onChange={(e) => updateField(gate.id, field.key, e.target.value)}
                    placeholder={field.placeholder}
                    className="mt-1 w-full rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                <Lock className="h-3 w-3" />
                <span>Verified server-side and isolated from browser storage.</span>
              </span>
              <button
                type="submit"
                disabled={isBusy}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying API...</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Verify & Connect Gate</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-400">
            Interactive Account Creator · Gmail Alias & Verification Manager · Verified API Gates
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-100">
            Social Accounts, Gmail Inbox & CMS Gates
          </h1>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#111827] px-3.5 py-2 font-mono text-xs tabular-nums">
          Connected Gates:{' '}
          <span className={connectedGates.length > 0 ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
            {connectedGates.length} / {gates.length}
          </span>
        </div>
      </div>

      {/* 3-Tab Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-[#111827] p-1">
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'accounts'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
          }`}
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Account Launcher</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('gmail')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'gmail'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          <span>Gmail Account Inbox</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('gates')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'gates'
              ? 'bg-emerald-600 text-white'
              : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
          }`}
        >
          <Plug className="h-3.5 w-3.5" />
          <span>API & CMS Gates ({connectedGates.length}/{gates.length})</span>
        </button>
      </div>

      {(activeTab === 'accounts' || activeTab === 'gmail') ? (
        <SocialAccountsGmailManager
          mode={activeTab}
          gates={gates}
          onLinkGate={(gateId) => {
            setActiveTab('gates');
            setExpandedGateId(gateId);
          }}
          onOpenGmailTab={() => setActiveTab('gmail')}
        />
      ) : (
        <div className="space-y-6">
          {connectedGates.length === 0 && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-950/20 p-4 text-xs text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-100">
                  No Social Channels or Creator CMS Connected
                </p>
                <p className="mt-0.5 text-amber-300/90">
                  Social Auto-Post remains paused in Draft-Only mode until at least one API gate or
                  Creator CMS (Buffer, Metricool, Ghost, WordPress, or Webhook bridge) passes live verification below.
                </p>
              </div>
            </div>
          )}

      {runs.length > 0 && connectedGates.length > 0 && selectedRun && selectedRunReport && (
        <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#111827] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-300">
              <span className="font-semibold text-slate-100">Manual Push Target:</span> Server
              enforces Pre-Delivery Gate before dispatching to any connected channel.
            </div>
            <select
              value={selectedRun.id}
              onChange={(e) => setSelectedRunId(e.target.value)}
              className="rounded-md border border-slate-700 bg-[#0A0E17] px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none max-w-sm"
            >
              {runs.slice(0, 15).map((r) => (
                <option key={r.id} value={r.id}>
                  [{getEffectiveReviewStatus(r)}] {r.topicTitle.slice(0, 48)} ({r.engineId})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-xs">
            <span className="font-mono text-[11px] tabular-nums">
              Pre-Delivery Gate:{' '}
              {selectedRunReport.canPublish ? (
                <span className="text-emerald-400 font-semibold">
                  Ready to Publish ({selectedReviewStatus})
                </span>
              ) : (
                <span className="text-red-400 font-semibold">
                  Blocked ({selectedRunReport.blockCount} blocking check
                  {selectedRunReport.blockCount === 1 ? '' : 's'})
                </span>
              )}
            </span>

            {!selectedRunReport.canPublish &&
              (selectedReviewStatus === 'draft' || selectedReviewStatus === 'needs_review') && (
                <button
                  type="button"
                  disabled={approvingRun}
                  onClick={async () => {
                    setApprovingRun(true);
                    try {
                      const updated = await updateRunReviewStatusApi(
                        selectedRun.id,
                        'approved',
                        'Approved from Social & CMS Gates dispatch check'
                      );
                      onStateUpdate(updated);
                    } finally {
                      setApprovingRun(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{approvingRun ? 'Approving...' : 'Approve Selected Run'}</span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Popular Creator Content Management Systems & Schedulers */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Creator Content Management Systems & Schedulers
          </h2>
          <p className="text-xs text-slate-400">
            Manage multi-platform queues, newsletters, and SEO blogs via Buffer, Metricool, Ghost, WordPress, or Make/Zapier/n8n/Ayrshare webhooks.
          </p>
        </div>
        <div className="space-y-3">{cmsGates.map(renderGateCard)}</div>
      </section>

      {/* Direct Social Publishing APIs */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Direct Social Channel APIs
          </h2>
          <p className="text-xs text-slate-400">
            Connect native channel tokens for YouTube Shorts, X, Threads, TikTok, and Beehiiv newsletters.
          </p>
        </div>
        <div className="space-y-3">{directGates.map(renderGateCard)}</div>
      </section>
        </div>
      )}
    </div>
  );
};
