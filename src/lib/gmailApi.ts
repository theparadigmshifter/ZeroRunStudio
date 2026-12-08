const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailProfile {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
}

export interface GmailLabel {
  id: string;
  name: string;
  type?: string;
  messagesTotal?: number;
  messagesUnread?: number;
}

export interface GmailFilter {
  id: string;
  criteria?: {
    from?: string;
    to?: string;
    subject?: string;
    query?: string;
  };
  action?: {
    addLabelIds?: string[];
    removeLabelIds?: string[];
  };
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  detectedCode?: string;
}

async function gmailFetch<T>(
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const resp = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await resp.text();
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  if (!resp.ok) {
    const errObj = parsed as { error?: { message?: string; status?: string } };
    throw new Error(
      errObj.error?.message ?? `Gmail API request failed (HTTP ${resp.status})`
    );
  }
  return parsed as T;
}

function decodeBase64Url(data?: string): string {
  if (!data) return '';
  try {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
  headers?: Array<{ name: string; value: string }>;
}

function extractPlainTextFromPayload(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractPlainTextFromPayload(part);
      if (nested) return nested;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

function extractVerificationCode(text: string): string | undefined {
  const contextual =
    text.match(/(?:code|otp|verify|verification|pin|passcode)[^0-9A-Z]{0,18}([0-9]{4,8})/i) ??
    text.match(/\b([0-9]{6})\b/);
  return contextual?.[1];
}

export async function getGmailProfile(token: string): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(token, '/profile');
}

export async function listGmailLabels(token: string): Promise<GmailLabel[]> {
  const res = await gmailFetch<{ labels?: GmailLabel[] }>(token, '/labels');
  return res.labels ?? [];
}

export async function createOrFindGmailLabel(
  token: string,
  name: string
): Promise<{ label: GmailLabel; created: boolean }> {
  const existing = await listGmailLabels(token);
  const found = existing.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (found) return { label: found, created: false };

  const created = await gmailFetch<GmailLabel>(token, '/labels', {
    method: 'POST',
    body: JSON.stringify({
      name,
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show',
    }),
  });
  return { label: created, created: true };
}

export async function listGmailFilters(token: string): Promise<GmailFilter[]> {
  const res = await gmailFetch<{ filter?: GmailFilter[] }>(token, '/settings/filters');
  return res.filter ?? [];
}

export async function createGmailAliasFilter(params: {
  token: string;
  aliasEmail: string;
  labelId: string;
}): Promise<GmailFilter> {
  return gmailFetch<GmailFilter>(params.token, '/settings/filters', {
    method: 'POST',
    body: JSON.stringify({
      criteria: {
        to: params.aliasEmail,
      },
      action: {
        addLabelIds: [params.labelId],
      },
    }),
  });
}

export async function listGmailMessages(params: {
  token: string;
  query?: string;
  maxResults?: number;
}): Promise<GmailMessageSummary[]> {
  const qs = new URLSearchParams({
    maxResults: String(params.maxResults ?? 15),
  });
  if (params.query?.trim()) {
    qs.set('q', params.query.trim());
  }
  const list = await gmailFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    params.token,
    `/messages?${qs.toString()}`
  );
  const ids = (list.messages ?? []).slice(0, params.maxResults ?? 15);
  if (ids.length === 0) return [];

  const details = await Promise.all(
    ids.map(async (item) => {
      const msg = await gmailFetch<{
        id: string;
        threadId: string;
        labelIds?: string[];
        snippet?: string;
        payload?: GmailPayloadPart;
      }>(params.token, `/messages/${encodeURIComponent(item.id)}?format=full`);

      const headers = msg.payload?.headers ?? [];
      const header = (name: string) =>
        headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

      const bodyText = extractPlainTextFromPayload(msg.payload) || msg.snippet || '';
      const subject = header('Subject') || '(No subject)';
      const combinedForCode = `${subject} ${msg.snippet ?? ''} ${bodyText.slice(0, 1200)}`;

      return {
        id: msg.id,
        threadId: msg.threadId,
        labelIds: msg.labelIds ?? [],
        from: header('From') || 'Unknown sender',
        to: header('To') || '',
        subject,
        date: header('Date') || '',
        snippet: msg.snippet ?? '',
        bodyText: bodyText.slice(0, 4000),
        detectedCode: extractVerificationCode(combinedForCode),
      } satisfies GmailMessageSummary;
    })
  );

  return details;
}

export async function sendGmailMessage(params: {
  token: string;
  to: string;
  subject: string;
  body: string;
}): Promise<{ id: string; threadId: string }> {
  const rawMessage = [
    `To: ${params.to.trim()}`,
    `Subject: ${params.subject.trim()}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    params.body,
  ].join('\r\n');

  return gmailFetch<{ id: string; threadId: string }>(params.token, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({
      raw: encodeBase64Url(rawMessage),
    }),
  });
}

export async function archiveGmailMessage(token: string, messageId: string): Promise<void> {
  await gmailFetch(token, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    body: JSON.stringify({
      removeLabelIds: ['INBOX'],
    }),
  });
}

export async function trashGmailMessage(token: string, messageId: string): Promise<void> {
  await gmailFetch(token, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: 'POST',
  });
}

export function buildGmailAlias(baseEmail: string, channelSlug: string): string {
  const cleaned = baseEmail.trim();
  const atIndex = cleaned.indexOf('@');
  const slug = channelSlug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20);
  if (atIndex <= 0) {
    return `studio+${slug || 'channel'}@gmail.com`;
  }
  const local = cleaned.slice(0, atIndex).split('+')[0];
  const domain = cleaned.slice(atIndex + 1);
  return `${local}+zerorun-${slug || 'channel'}@${domain}`;
}
