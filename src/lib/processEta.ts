import { useEffect, useRef, useState } from 'react';

/**
 * Formats a short millisecond countdown cleanly for live studio processes
 * (e.g., "~4s", "~1m 12s").
 */
export function formatShortDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

/**
 * Formats a projected local clock completion time for remaining work hours
 * (e.g., "~9:52 AM" for tasks finishing today, or "Tomorrow ~10:15 AM").
 */
export function formatProjectedClockEta(hoursFromNow: number): string {
  if (!Number.isFinite(hoursFromNow) || hoursFromNow <= 0) return 'now';
  if (hoursFromNow > 36) {
    const days = Math.max(1, Math.round((hoursFromNow / 8) * 2) / 2);
    return `~${Number.isInteger(days) ? String(days) : days.toFixed(1)} work days`;
  }
  const target = new Date(Date.now() + hoursFromNow * 3_600_000);
  const now = new Date();
  const timeStr = target.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  const isSameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  if (isSameDay) return `~${timeStr}`;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    target.getFullYear() === tomorrow.getFullYear() &&
    target.getMonth() === tomorrow.getMonth() &&
    target.getDate() === tomorrow.getDate();
  return isTomorrow ? `Tomorrow ${timeStr}` : target.toLocaleDateString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

/**
 * Formats a remaining hours value concisely (e.g., "~10 min", "~1.5 hrs", "~1 day").
 */
export function formatRemainingHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0 min';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `~${mins} min`;
  }
  if (hours < 8) {
    const rounded = Math.max(0.5, Math.round(hours * 2) / 2);
    return `~${Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)} hrs`;
  }
  const days = Math.max(0.5, Math.round((hours / 8) * 2) / 2);
  return `~${Number.isInteger(days) ? String(days) : days.toFixed(1)} ${days === 1 ? 'day' : 'days'}`;
}

export interface RemainingWorkEta {
  remainingHours: number;
  remainingLabel: string;
  finishClockLabel: string;
  combinedLabel: string;
}

/**
 * Calculates remaining ETA for a Roadmap milestone given its total effective hours
 * and current completion percent (0-100).
 */
export function computeRemainingWorkEta(
  effectiveHours: number,
  progressPct: number
): RemainingWorkEta {
  const clampedPct = Math.max(0, Math.min(100, Number(progressPct) || 0));
  if (clampedPct >= 100 || !Number.isFinite(effectiveHours) || effectiveHours <= 0) {
    return {
      remainingHours: 0,
      remainingLabel: 'Done',
      finishClockLabel: 'Complete',
      combinedLabel: 'Complete',
    };
  }
  const remainingHours = Math.max(0.02, effectiveHours * (1 - clampedPct / 100));
  const remainingLabel = `${formatRemainingHours(remainingHours)} left`;
  const finishClockLabel = formatProjectedClockEta(remainingHours);
  const combinedLabel =
    remainingHours <= 12
      ? `ETA ${remainingLabel} (${finishClockLabel})`
      : `ETA ${remainingLabel}`;
  return {
    remainingHours,
    remainingLabel,
    finishClockLabel,
    combinedLabel,
  };
}

export interface LiveProcessEta {
  elapsedMs: number;
  remainingMs: number;
  isOvertime: boolean;
  /** e.g. "~6s left" or "finalizing (9s)" */
  etaLabel: string;
  /** Ultra-compact for buttons, e.g. "~6s" or "9s" */
  compactEta: string;
  /** Elapsed time formatted, e.g. "4s" */
  elapsedLabel: string;
}

/**
 * Live countdown ETA hook for any active async process (AI calls, workflows, video renders, VO synth).
 * - Zero timers/CPU when `active` is false.
 * - Automatically blends real measured pace with the baseline estimate when `progressPct` (10-95) is provided.
 */
export function useProcessEta(
  active: boolean,
  estimatedDurationMs: number,
  progressPct?: number
): LiveProcessEta {
  const safeEstMs = Math.max(1500, estimatedDurationMs);
  const startedAtRef = useRef<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!active) {
      startedAtRef.current = null;
      setElapsedMs(0);
      return;
    }
    const now = Date.now();
    startedAtRef.current = now;
    setElapsedMs(0);
    const id = window.setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedMs(Date.now() - startedAtRef.current);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [active]);

  if (!active) {
    return {
      elapsedMs: 0,
      remainingMs: safeEstMs,
      isOvertime: false,
      etaLabel: `~${formatShortDurationMs(safeEstMs)}`,
      compactEta: `~${formatShortDurationMs(safeEstMs)}`,
      elapsedLabel: '0s',
    };
  }

  let remainingMs: number;
  if (typeof progressPct === 'number' && progressPct >= 12 && progressPct < 98) {
    const baselineRemaining = safeEstMs * ((100 - progressPct) / 100);
    if (elapsedMs >= 1500) {
      const paceRemaining = (elapsedMs * (100 - progressPct)) / progressPct;
      // Smoothly weight measured pace higher as progress advances
      const paceWeight = Math.min(0.75, Math.max(0.25, progressPct / 100));
      remainingMs = paceRemaining * paceWeight + baselineRemaining * (1 - paceWeight);
    } else {
      remainingMs = baselineRemaining;
    }
  } else {
    remainingMs = safeEstMs - elapsedMs;
  }

  const isOvertime = remainingMs <= 0;
  const clampedRemMs = Math.max(0, remainingMs);
  const elapsedLabel = formatShortDurationMs(elapsedMs);

  return {
    elapsedMs,
    remainingMs: clampedRemMs,
    isOvertime,
    etaLabel: isOvertime
      ? `finalizing (${elapsedLabel})`
      : `~${formatShortDurationMs(clampedRemMs)} left`,
    compactEta: isOvertime ? `${elapsedLabel}` : `~${formatShortDurationMs(clampedRemMs)}`,
    elapsedLabel,
  };
}
