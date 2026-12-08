export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

async function parseDriveError(resp: Response): Promise<string> {
  try {
    const json = (await resp.json()) as { error?: { message?: string } };
    if (json.error?.message) return json.error.message;
  } catch {
    // Fallback below
  }
  return `Google Drive API returned HTTP ${resp.status}`;
}

export async function listDriveFiles(params: {
  token: string;
  query?: string;
  pageSize?: number;
}): Promise<DriveFileItem[]> {
  const filters = ['trashed = false'];
  if (params.query && params.query.trim()) {
    const escaped = params.query.trim().replace(/'/g, "\\'");
    filters.push(`name contains '${escaped}'`);
  }

  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', filters.join(' and '));
  url.searchParams.set(
    'fields',
    'files(id,name,mimeType,modifiedTime,size,webViewLink)'
  );
  url.searchParams.set('orderBy', 'modifiedTime desc');
  url.searchParams.set('pageSize', String(params.pageSize ?? 25));

  const resp = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (!resp.ok) {
    throw new Error(await parseDriveError(resp));
  }
  const data = (await resp.json()) as { files?: DriveFileItem[] };
  return data.files ?? [];
}

export async function readDriveFileContent(params: {
  token: string;
  fileId: string;
  mimeType: string;
}): Promise<string> {
  const isGoogleDoc = params.mimeType === 'application/vnd.google-apps.document';
  const endpoint = isGoogleDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        params.fileId
      )}/export?mimeType=text/plain`
    : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        params.fileId
      )}?alt=media`;

  const resp = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${params.token}` },
  });
  if (!resp.ok) {
    throw new Error(await parseDriveError(resp));
  }
  return resp.text();
}

export async function ensureZeroRunFolder(token: string): Promise<string> {
  const q = encodeURIComponent(
    "name = 'ZeroRun Studio' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
  );
  const searchResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!searchResp.ok) {
    throw new Error(await parseDriveError(searchResp));
  }
  const existing = (await searchResp.json()) as { files?: Array<{ id: string }> };
  if (existing.files && existing.files.length > 0) {
    return existing.files[0].id;
  }

  const createResp = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'ZeroRun Studio',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createResp.ok) {
    throw new Error(await parseDriveError(createResp));
  }
  const created = (await createResp.json()) as { id: string };
  return created.id;
}

export async function upsertDriveTextFile(params: {
  token: string;
  folderId: string;
  name: string;
  content: string;
  mimeType?: string;
}): Promise<{ file: DriveFileItem; action: 'created' | 'updated' }> {
  const escapedName = params.name.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and '${params.folderId}' in parents and trashed = false`
  );
  const checkResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${params.token}` } }
  );
  if (!checkResp.ok) {
    throw new Error(await parseDriveError(checkResp));
  }
  const found = (await checkResp.json()) as { files?: Array<{ id: string }> };
  const existingId = found.files?.[0]?.id;

  const boundary = 'zerorun_drive_boundary_7f92a';
  const fileMime = params.mimeType ?? 'text/plain';
  const metadata = existingId
    ? { name: params.name, mimeType: fileMime }
    : { name: params.name, mimeType: fileMime, parents: [params.folderId] };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${fileMime}; charset=UTF-8\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const uploadUrl = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingId
      )}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`;

  const resp = await fetch(uploadUrl, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!resp.ok) {
    throw new Error(await parseDriveError(resp));
  }
  const file = (await resp.json()) as DriveFileItem;
  return { file, action: existingId ? 'updated' : 'created' };
}

export async function upsertDriveBinaryFile(params: {
  token: string;
  folderId?: string;
  name: string;
  bytes: Uint8Array;
  mimeType: string;
}): Promise<{ file: DriveFileItem; action: 'created' | 'updated' }> {
  const escapedName = params.name.replace(/'/g, "\\'");
  const parentFilter = params.folderId
    ? `'${params.folderId}' in parents`
    : `'root' in parents`;
  const q = encodeURIComponent(
    `name = '${escapedName}' and ${parentFilter} and trashed = false`
  );
  const checkResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`,
    { headers: { Authorization: `Bearer ${params.token}` } }
  );
  if (!checkResp.ok) {
    throw new Error(await parseDriveError(checkResp));
  }
  const found = (await checkResp.json()) as { files?: Array<{ id: string }> };
  const existingId = found.files?.[0]?.id;

  const boundary = 'zerorun_drive_bin_boundary_9c41e';
  const metadata = existingId
    ? { name: params.name, mimeType: params.mimeType }
    : params.folderId
      ? { name: params.name, mimeType: params.mimeType, parents: [params.folderId] }
      : { name: params.name, mimeType: params.mimeType };

  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}\r\n\r\n`;
  const epilogue = `\r\n--${boundary}--`;

  const safeBytes = new Uint8Array(params.bytes.byteLength);
  safeBytes.set(params.bytes);
  const body = new Blob([preamble, safeBytes, epilogue], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const uploadUrl = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingId
      )}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`;

  const resp = await fetch(uploadUrl, {
    method: existingId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!resp.ok) {
    throw new Error(await parseDriveError(resp));
  }
  const file = (await resp.json()) as DriveFileItem;
  return { file, action: existingId ? 'updated' : 'created' };
}

export async function deleteDriveFile(params: {
  token: string;
  fileId: string;
}): Promise<void> {
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${params.token}` },
    }
  );
  if (!resp.ok) {
    throw new Error(await parseDriveError(resp));
  }
}
