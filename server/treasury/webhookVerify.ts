/**
 * Cryptographic Inbound Webhook Signature Verification & Payout Normalizers.
 *
 * Supports:
 * - Stripe (`Stripe-Signature: t=...,v1=...` HMAC-SHA256 with replay tolerance)
 * - Gumroad (HMAC-SHA256 hex / `sha256=` header or constant-time webhook secret token)
 * - Beehiiv (HMAC-SHA256 `X-Beehiiv-Signature` / `svix-signature` verification)
 * - Manual CSV payout imports
 *
 * Zero external dependencies — uses Node 22 built-in `crypto`.
 */

import crypto from 'crypto';
import type { EngineId } from '../../src/types.ts';

export type TreasurySource =
  | 'stripe'
  | 'gumroad'
  | 'beehiiv'
  | 'youtube_adsense'
  | 'affiliate'
  | 'manual_csv'
  | 'manual_api';

export type TreasuryEntryKind = 'payout' | 'refund' | 'ad_spend';

export interface NormalizedTreasuryEvent {
  externalEventId: string;
  source: TreasurySource;
  kind: TreasuryEntryKind;
  description: string;
  grossUsd: number;
  feeUsd: number;
  currency: string;
  engineId?: EngineId;
  runId?: string;
  verified: boolean;
  occurredAt: string;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies a Stripe webhook `Stripe-Signature` header (`t=<sec>,v1=<hex>`).
 * Rejects tampered payloads and timestamps outside `toleranceSec` (default 300s).
 */
export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string;
  secret?: string;
  toleranceSec?: number;
  nowSec?: number;
}): { valid: boolean; reason?: string } {
  const secret = params.secret?.trim();
  if (!secret) return { valid: false, reason: 'STRIPE_WEBHOOK_SECRET is not configured.' };
  const header = params.signatureHeader?.trim();
  if (!header) return { valid: false, reason: 'Missing Stripe-Signature header.' };

  let timestampStr = '';
  const v1Signatures: string[] = [];
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === 't') timestampStr = val;
    else if (key === 'v1' && val) v1Signatures.push(val);
  }

  const ts = Number(timestampStr);
  if (!Number.isFinite(ts) || ts <= 0 || v1Signatures.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }

  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSec ?? 300;
  if (Math.abs(nowSec - ts) > tolerance) {
    return { valid: false, reason: 'Stripe webhook timestamp outside replay tolerance window.' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestampStr}.${params.rawBody}`, 'utf8')
    .digest('hex');

  const matched = v1Signatures.some((sig) => timingSafeEqualStr(sig.toLowerCase(), expected));
  return matched ? { valid: true } : { valid: false, reason: 'Invalid Stripe HMAC signature.' };
}

/**
 * Verifies a Gumroad webhook using HMAC-SHA256 (`X-Gumroad-Signature` / `X-Signature-256`)
 * or an explicit shared token header (`X-Gumroad-Webhook-Token`).
 */
export function verifyGumroadWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string;
  tokenHeader?: string;
  secret?: string;
}): { valid: boolean; reason?: string } {
  const secret = params.secret?.trim();
  if (!secret) return { valid: false, reason: 'GUMROAD_WEBHOOK_SECRET is not configured.' };

  const sigRaw = params.signatureHeader?.trim();
  if (sigRaw) {
    const cleaned = sigRaw.replace(/^sha256=/i, '').toLowerCase();
    const expected = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
    return timingSafeEqualStr(cleaned, expected)
      ? { valid: true }
      : { valid: false, reason: 'Invalid Gumroad HMAC signature.' };
  }

  const token = params.tokenHeader?.trim();
  if (token) {
    return timingSafeEqualStr(token, secret)
      ? { valid: true }
      : { valid: false, reason: 'Invalid Gumroad webhook token.' };
  }

  return { valid: false, reason: 'Missing Gumroad signature or token header.' };
}

/**
 * Verifies a Beehiiv webhook using HMAC-SHA256 (`X-Beehiiv-Signature` or `X-Webhook-Signature`).
 */
export function verifyBeehiivWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string;
  timestampHeader?: string;
  secret?: string;
}): { valid: boolean; reason?: string } {
  const secret = params.secret?.trim();
  if (!secret) return { valid: false, reason: 'BEEHIIV_WEBHOOK_SECRET is not configured.' };
  const sigRaw = params.signatureHeader?.trim();
  if (!sigRaw) return { valid: false, reason: 'Missing Beehiiv signature header.' };

  const cleaned = sigRaw.replace(/^sha256=/i, '').toLowerCase();
  const payload = params.timestampHeader?.trim()
    ? `${params.timestampHeader.trim()}.${params.rawBody}`
    : params.rawBody;

  const expectedHex = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  if (timingSafeEqualStr(cleaned, expectedHex)) {
    return { valid: true };
  }
  // Fallback: body-only HMAC when timestamp header is present but not signed
  if (params.timestampHeader?.trim()) {
    const bodyOnlyHex = crypto
      .createHmac('sha256', secret)
      .update(params.rawBody, 'utf8')
      .digest('hex');
    if (timingSafeEqualStr(cleaned, bodyOnlyHex)) {
      return { valid: true };
    }
  }
  return { valid: false, reason: 'Invalid Beehiiv HMAC signature.' };
}

function roundUsd(amount: number): number {
  return Number((Number.isFinite(amount) ? amount : 0).toFixed(2));
}

function parseEngineHint(raw: unknown): EngineId | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 && trimmed.length <= 64 ? (trimmed as EngineId) : undefined;
}

/** Normalizes a verified Stripe webhook event payload into a treasury ledger event, or null if non-financial. */
export function normalizeStripeWebhookEvent(
  payload: Record<string, unknown>,
  now: Date = new Date()
): NormalizedTreasuryEvent | null {
  const eventType = String(payload.type ?? '');
  const eventId = String(payload.id ?? '').trim();
  const dataObj = ((payload.data as Record<string, unknown> | undefined)?.object ??
    {}) as Record<string, unknown>;
  const metadata = (dataObj.metadata as Record<string, unknown> | undefined) ?? {};

  const supportedPayoutEvents = new Set([
    'checkout.session.completed',
    'payment_intent.succeeded',
    'charge.succeeded',
    'invoice.paid',
    'payout.paid',
  ]);
  const isRefund = eventType === 'charge.refunded';
  if (!supportedPayoutEvents.has(eventType) && !isRefund) {
    return null;
  }

  const rawCents = Number(
    isRefund
      ? dataObj.amount_refunded ?? dataObj.amount
      : dataObj.amount_total ?? dataObj.amount_paid ?? dataObj.amount_received ?? dataObj.amount
  );
  if (!Number.isFinite(rawCents) || rawCents <= 0) return null;

  const grossUsd = roundUsd(rawCents / 100);
  const feeCents = Number(dataObj.application_fee_amount ?? 0);
  const feeUsd = Number.isFinite(feeCents) && feeCents > 0 ? roundUsd(feeCents / 100) : 0;
  const createdSec = Number(payload.created ?? dataObj.created);
  const occurredAt =
    Number.isFinite(createdSec) && createdSec > 0
      ? new Date(createdSec * 1000).toISOString()
      : now.toISOString();

  return {
    externalEventId: eventId || `stripe-${Date.now().toString(36)}`,
    source: 'stripe',
    kind: isRefund ? 'refund' : 'payout',
    description:
      String(dataObj.description || metadata.productName || `Stripe ${eventType}`).slice(0, 180),
    grossUsd,
    feeUsd,
    currency: String(dataObj.currency ?? 'usd').toUpperCase(),
    engineId: parseEngineHint(metadata.engineId ?? metadata.engine_id),
    runId: typeof metadata.runId === 'string' ? metadata.runId.trim() : undefined,
    verified: true,
    occurredAt,
  };
}

/** Normalizes a verified Gumroad Ping webhook payload into a treasury ledger event. */
export function normalizeGumroadWebhookEvent(
  payload: Record<string, unknown>,
  now: Date = new Date()
): NormalizedTreasuryEvent | null {
  const saleId = String(payload.sale_id ?? payload.id ?? '').trim();
  const rawPrice = Number(payload.price ?? payload.price_cents ?? 0);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return null;

  // Gumroad sends `price` in cents (e.g. 1900 = $19.00) unless `price_usd` is explicitly set
  const grossUsd =
    typeof payload.price_usd === 'number'
      ? roundUsd(payload.price_usd)
      : roundUsd(rawPrice >= 100 || Number.isInteger(rawPrice) ? rawPrice / 100 : rawPrice);
  const rawFee = Number(payload.gumroad_fee ?? 0);
  const feeUsd =
    Number.isFinite(rawFee) && rawFee > 0
      ? roundUsd(rawFee >= 100 || Number.isInteger(rawFee) ? rawFee / 100 : rawFee)
      : 0;

  const refunded =
    payload.refunded === true ||
    payload.refunded === 'true' ||
    String(payload.resource_name ?? '').toLowerCase() === 'refund';

  const customFields = (payload.custom_fields as Record<string, unknown> | undefined) ?? {};
  return {
    externalEventId: saleId ? `gumroad-${saleId}` : `gumroad-${Date.now().toString(36)}`,
    source: 'gumroad',
    kind: refunded ? 'refund' : 'payout',
    description: String(payload.product_name || 'Gumroad Digital Sale').slice(0, 180),
    grossUsd,
    feeUsd,
    currency: String(payload.currency ?? 'USD').toUpperCase(),
    engineId: parseEngineHint(customFields.engineId ?? payload.engineId) ?? 'vintage-comic',
    runId: typeof customFields.runId === 'string' ? customFields.runId.trim() : undefined,
    verified: true,
    occurredAt:
      typeof payload.sale_timestamp === 'string' && !Number.isNaN(Date.parse(payload.sale_timestamp))
        ? new Date(payload.sale_timestamp).toISOString()
        : now.toISOString(),
  };
}

/** Normalizes a verified Beehiiv monetization/sponsorship/boost webhook event. */
export function normalizeBeehiivWebhookEvent(
  payload: Record<string, unknown>,
  now: Date = new Date()
): NormalizedTreasuryEvent | null {
  const data = (payload.data as Record<string, unknown> | undefined) ?? payload;
  const eventId = String(payload.event_id ?? payload.id ?? data.id ?? '').trim();
  const rawUsd = Number(data.amount_usd ?? data.payout_usd ?? data.revenue_usd);
  const rawCents = Number(data.amount_cents ?? data.amount);
  const grossUsd =
    Number.isFinite(rawUsd) && rawUsd > 0
      ? roundUsd(rawUsd)
      : Number.isFinite(rawCents) && rawCents > 0
        ? roundUsd(rawCents / 100)
        : 0;
  if (grossUsd <= 0) return null;

  const feeUsd = Number.isFinite(Number(data.fee_usd)) ? roundUsd(Number(data.fee_usd)) : 0;
  return {
    externalEventId: eventId ? `beehiiv-${eventId}` : `beehiiv-${Date.now().toString(36)}`,
    source: 'beehiiv',
    kind: 'payout',
    description: String(
      data.description ?? data.campaign_name ?? payload.event_type ?? 'Beehiiv Newsletter Payout'
    ).slice(0, 180),
    grossUsd,
    feeUsd,
    currency: 'USD',
    engineId: parseEngineHint(data.engine_id ?? data.engineId) ?? 'seo-directory',
    runId: typeof data.run_id === 'string' ? data.run_id.trim() : undefined,
    verified: true,
    occurredAt:
      typeof data.occurred_at === 'string' && !Number.isNaN(Date.parse(data.occurred_at))
        ? new Date(data.occurred_at).toISOString()
        : now.toISOString(),
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses a manual CSV payout import into normalized treasury events.
 * Expected header columns (case-insensitive, order-independent):
 * `date,source,description,grossUsd,feeUsd,engineId,externalId,kind`
 */
export function parseTreasuryCsv(
  csvText: string,
  now: Date = new Date()
): NormalizedTreasuryEvent[] {
  const lines = String(csvText ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIdx = (names: string[]): number => headers.findIndex((h) => names.includes(h));

  const dateIdx = colIdx(['date', 'occurredat', 'timestamp']);
  const sourceIdx = colIdx(['source', 'provider', 'channel']);
  const descIdx = colIdx(['description', 'memo', 'product', 'title']);
  const grossIdx = colIdx(['grossusd', 'gross', 'amount', 'amountusd', 'revenue']);
  const feeIdx = colIdx(['feeusd', 'fee', 'fees']);
  const engineIdx = colIdx(['engineid', 'engine']);
  const extIdx = colIdx(['externalid', 'externaleventid', 'id', 'txid']);
  const kindIdx = colIdx(['kind', 'type']);

  if (grossIdx === -1) return [];

  const validSources = new Set<TreasurySource>([
    'stripe',
    'gumroad',
    'beehiiv',
    'youtube_adsense',
    'affiliate',
    'manual_csv',
    'manual_api',
  ]);

  const events: NormalizedTreasuryEvent[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r]);
    const grossRaw = Number((cols[grossIdx] ?? '').replace(/[$,]/g, ''));
    if (!Number.isFinite(grossRaw) || grossRaw === 0) continue;

    const feeRaw = feeIdx >= 0 ? Number((cols[feeIdx] ?? '0').replace(/[$,]/g, '')) : 0;
    const rawKind = kindIdx >= 0 ? (cols[kindIdx] ?? '').toLowerCase() : '';
    const kind: TreasuryEntryKind =
      rawKind === 'refund' || grossRaw < 0
        ? 'refund'
        : rawKind === 'ad_spend' || rawKind === 'spend'
          ? 'ad_spend'
          : 'payout';

    const rawSource = (sourceIdx >= 0 ? cols[sourceIdx] ?? '' : '').toLowerCase() as TreasurySource;
    const source: TreasurySource = validSources.has(rawSource) ? rawSource : 'manual_csv';

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : '';
    const occurredAt =
      rawDate && !Number.isNaN(Date.parse(rawDate))
        ? new Date(rawDate).toISOString()
        : now.toISOString();

    const description = (descIdx >= 0 ? cols[descIdx] : '') || `CSV import row ${r}`;
    const extRaw = extIdx >= 0 ? cols[extIdx] : '';
    const hashFallback = crypto
      .createHash('sha256')
      .update(`${occurredAt}|${source}|${description}|${grossRaw}|${feeRaw}`)
      .digest('hex')
      .slice(0, 16);

    events.push({
      externalEventId: extRaw || `csv-${hashFallback}`,
      source,
      kind,
      description: description.slice(0, 180),
      grossUsd: roundUsd(Math.abs(grossRaw)),
      feeUsd: Number.isFinite(feeRaw) && feeRaw > 0 ? roundUsd(feeRaw) : 0,
      currency: 'USD',
      engineId: engineIdx >= 0 ? parseEngineHint(cols[engineIdx]) : undefined,
      verified: false,
      occurredAt,
    });
  }

  return events;
}
