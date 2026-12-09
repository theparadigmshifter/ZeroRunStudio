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
  const isGoogleSheet = params.mimeType === 'application/vnd.google-apps.spreadsheet';
  const endpoint = isGoogleDoc
    ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        params.fileId
      )}/export?mimeType=text/plain`
    : isGoogleSheet
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          params.fileId
        )}/export?mimeType=text/csv`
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

const FOLDER_MIME = 'application/vnd.google-apps.folder';

export function isReadableDriveDoc(name: string, mimeType: string): boolean {
  if (
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType === 'application/vnd.google-apps.spreadsheet' ||
    mimeType === 'text/markdown' ||
    mimeType === 'text/plain' ||
    mimeType === 'text/html' ||
    mimeType === 'text/csv' ||
    mimeType === 'application/json' ||
    mimeType === 'application/x-yaml' ||
    mimeType === 'text/yaml'
  ) {
    return true;
  }
  return /\.(md|markdown|txt|json|html|htm|csv|yaml|yml|prompt|rst|ts|tsx|js|py|cpp|h)$/i.test(
    name
  );
}

async function listFolderChildren(params: {
  token: string;
  folderId: string;
  signal?: AbortSignal;
}): Promise<DriveFileItem[]> {
  const all: DriveFileItem[] = [];
  let pageToken: string | undefined;

  do {
    if (params.signal?.aborted) {
      throw new Error('Drive folder scan cancelled.');
    }
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set(
      'q',
      `'${params.folderId}' in parents and trashed = false`
    );
    url.searchParams.set(
      'fields',
      'nextPageToken,files(id,name,mimeType,modifiedTime,size,webViewLink)'
    );
    url.searchParams.set('orderBy', 'folder,modifiedTime desc');
    url.searchParams.set('pageSize', '100');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    url.searchParams.set('supportsAllDrives', 'true');
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${params.token}` },
      signal: params.signal,
    });
    if (!resp.ok) {
      throw new Error(await parseDriveError(resp));
    }
    const data = (await resp.json()) as {
      files?: DriveFileItem[];
      nextPageToken?: string;
    };
    if (Array.isArray(data.files)) {
      all.push(...data.files);
    }
    pageToken = data.nextPageToken;
  } while (pageToken && all.length < 400);

  return all;
}

export async function resolveDriveFolderPath(params: {
  token: string;
  folderPath: string;
  signal?: AbortSignal;
}): Promise<{ id: string; name: string; resolvedPath: string }> {
  // Normalize Windows G:\My Drive\... or slash paths cleanly
  const normalized = params.folderPath
    .trim()
    .replace(/^[a-zA-Z]:[\\/]+/, '')
    .replace(/\\/g, '/')
    .replace(/^My Drive\/?/i, '')
    .replace(/^\/+|\/+$/g, '');

  if (!normalized) {
    return { id: 'root', name: 'My Drive', resolvedPath: 'My Drive' };
  }

  const segments = normalized
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  let currentId = 'root';
  const resolvedParts: string[] = [];

  for (const segment of segments) {
    if (params.signal?.aborted) {
      throw new Error('Drive folder resolution cancelled.');
    }
    const escaped = segment.replace(/'/g, "\\'");
    const exactQuery = `'${currentId}' in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('q', exactQuery);
    url.searchParams.set('fields', 'files(id,name,mimeType)');
    url.searchParams.set('pageSize', '100');
    url.searchParams.set('includeItemsFromAllDrives', 'true');
    url.searchParams.set('supportsAllDrives', 'true');

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${params.token}` },
      signal: params.signal,
    });
    if (!resp.ok) {
      throw new Error(await parseDriveError(resp));
    }
    const data = (await resp.json()) as { files?: DriveFileItem[] };
    const folders = data.files ?? [];
    const targetLower = segment.toLowerCase();
    let match =
      folders.find((f) => f.name.trim().toLowerCase() === targetLower) ??
      folders.find((f) => f.name.trim().toLowerCase().includes(targetLower));

    // If first segment isn't directly under root (e.g. shared folder or nested), search globally by name
    if (!match) {
      const globalUrl = new URL('https://www.googleapis.com/drive/v3/files');
      globalUrl.searchParams.set(
        'q',
        `name contains '${escaped}' and mimeType = '${FOLDER_MIME}' and trashed = false`
      );
      globalUrl.searchParams.set('fields', 'files(id,name,mimeType)');
      globalUrl.searchParams.set('pageSize', '25');
      globalUrl.searchParams.set('includeItemsFromAllDrives', 'true');
      globalUrl.searchParams.set('supportsAllDrives', 'true');
      const gResp = await fetch(globalUrl.toString(), {
        headers: { Authorization: `Bearer ${params.token}` },
        signal: params.signal,
      });
      if (gResp.ok) {
        const gData = (await gResp.json()) as { files?: DriveFileItem[] };
        const gFolders = gData.files ?? [];
        match =
          gFolders.find((f) => f.name.trim().toLowerCase() === targetLower) ??
          gFolders[0];
      }
    }

    if (!match) {
      throw new Error(
        `Could not find folder "${segment}" while resolving "${params.folderPath}". Check the folder name or scan a parent folder.`
      );
    }

    currentId = match.id;
    resolvedParts.push(match.name);
  }

  return {
    id: currentId,
    name: resolvedParts[resolvedParts.length - 1] ?? 'My Drive',
    resolvedPath: resolvedParts.join(' / '),
  };
}

export interface RecursiveScanProgress {
  foldersScanned: number;
  filesFound: number;
  readableFound: number;
  currentFolder: string;
}

export async function scanDriveFolderRecursive(params: {
  token: string;
  folderPath: string;
  maxDepth?: number;
  maxFiles?: number;
  signal?: AbortSignal;
  onProgress?: (progress: RecursiveScanProgress) => void;
}): Promise<{
  rootFolderId: string;
  resolvedPath: string;
  foldersVisited: string[];
  files: import('../types.ts').DriveScannedFile[];
}> {
  const maxDepth = params.maxDepth ?? 6;
  const maxFiles = params.maxFiles ?? 350;

  const root = await resolveDriveFolderPath({
    token: params.token,
    folderPath: params.folderPath,
    signal: params.signal,
  });

  const visited = new Set<string>([root.id]);
  const foldersVisited: string[] = [root.resolvedPath];
  const files: import('../types.ts').DriveScannedFile[] = [];
  const queue: Array<{ id: string; relFolder: string; depth: number }> = [
    { id: root.id, relFolder: '', depth: 0 },
  ];

  let foldersScanned = 0;
  let readableFound = 0;

  while (queue.length > 0 && files.length < maxFiles) {
    if (params.signal?.aborted) {
      throw new Error('Drive folder scan cancelled.');
    }
    const current = queue.shift()!;
    foldersScanned += 1;
    const displayFolder = current.relFolder
      ? `${root.resolvedPath} / ${current.relFolder}`
      : root.resolvedPath;

    params.onProgress?.({
      foldersScanned,
      filesFound: files.length,
      readableFound,
      currentFolder: displayFolder,
    });

    const children = await listFolderChildren({
      token: params.token,
      folderId: current.id,
      signal: params.signal,
    });

    for (const child of children) {
      if (child.mimeType === FOLDER_MIME) {
        if (!visited.has(child.id) && current.depth < maxDepth) {
          visited.add(child.id);
          const nextRel = current.relFolder
            ? `${current.relFolder}/${child.name}`
            : child.name;
          foldersVisited.push(`${root.resolvedPath} / ${nextRel}`);
          queue.push({ id: child.id, relFolder: nextRel, depth: current.depth + 1 });
        }
      } else {
        if (files.length >= maxFiles) break;
        const readable = isReadableDriveDoc(child.name, child.mimeType);
        if (readable) readableFound += 1;
        const folderPath = current.relFolder || '(Root)';
        const relativePath = current.relFolder
          ? `${current.relFolder}/${child.name}`
          : child.name;
        files.push({
          ...child,
          folderPath,
          relativePath,
          isReadableText: readable,
        });
      }
    }

    params.onProgress?.({
      foldersScanned,
      filesFound: files.length,
      readableFound,
      currentFolder: displayFolder,
    });
  }

  return {
    rootFolderId: root.id,
    resolvedPath: root.resolvedPath,
    foldersVisited,
    files,
  };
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
