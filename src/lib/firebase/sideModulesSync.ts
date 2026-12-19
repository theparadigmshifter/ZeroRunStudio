import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase.ts';
import type {
  MusicDistributionState,
  MusicOutreachTarget,
  MusicReleaseRecord,
  VibeCheckpoint,
} from '../../types.ts';
import { sanitizeId } from './sanitizers.ts';
// ============================================================================
// Paradigm Shifter DnB · Music Releases & Outreach Cloud Sync
// ============================================================================

function clip(value: string | undefined, maxLen: number): string {
  return String(value ?? '').trim().slice(0, maxLen);
}

function buildMusicReleaseFields(release: MusicReleaseRecord): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    title: clip(release.title || 'Untitled Release', 180),
    releaseType: release.releaseType,
    subgenre: release.subgenre,
    bpm: Math.max(60, Math.min(240, Math.round(Number(release.bpm) || 174))),
    musicalKey: clip(release.musicalKey || 'F Minor', 40),
    releaseDate: clip(release.releaseDate || '', 20),
    distributor: clip(release.distributor || 'DistroKid + Bandcamp', 120),
    isrc: clip(release.isrc || '', 40),
    status: release.status,
    moodNotes: clip(release.moodNotes || '', 1000),
    bandcampUrl: clip(release.bandcampUrl || '', 300),
    spotifyUrl: clip(release.spotifyUrl || '', 300),
    checklist: {
      master24BitReady: Boolean(release.checklist?.master24BitReady),
      instrumentalAndStemsReady: Boolean(release.checklist?.instrumentalAndStemsReady),
      isrcAndUpcAssigned: Boolean(release.checklist?.isrcAndUpcAssigned),
      proAndSplitsCleared: Boolean(release.checklist?.proAndSplitsCleared),
      oneStopSyncCleared: Boolean(release.checklist?.oneStopSyncCleared),
      spotifyEditorialPitched: Boolean(release.checklist?.spotifyEditorialPitched),
      tiktok3HooksCut: Boolean(release.checklist?.tiktok3HooksCut),
      bandcampVipLive: Boolean(release.checklist?.bandcampVipLive),
      syncOneSheetReady: Boolean(release.checklist?.syncOneSheetReady),
    },
    releaseUpdatedAt: clip(release.updatedAt || new Date().toISOString(), 40),
  };
  if (release.pitchPack) {
    fields.pitchPack = release.pitchPack;
  }
  return fields;
}

export async function loadMusicDistributionFromCloud(
  uid: string
): Promise<MusicDistributionState | null> {
  const relPath = `users/${uid}/musicReleases`;
  const outPath = `users/${uid}/musicOutreach`;
  try {
    const [relSnap, outSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'users', uid, 'musicReleases'), where('ownerId', '==', uid), limit(100))
      ),
      getDocs(
        query(collection(db, 'users', uid, 'musicOutreach'), where('ownerId', '==', uid), limit(100))
      ),
    ]);

    const releases: MusicReleaseRecord[] = relSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title ?? 'Untitled Release'),
        releaseType: (data.releaseType as MusicReleaseRecord['releaseType']) ?? 'Single',
        subgenre: (data.subgenre as MusicReleaseRecord['subgenre']) ?? 'Roller / Techstep',
        bpm: Number(data.bpm ?? 174),
        musicalKey: String(data.musicalKey ?? 'F Minor'),
        releaseDate: String(data.releaseDate ?? ''),
        distributor: String(data.distributor ?? 'DistroKid + Bandcamp'),
        isrc: String(data.isrc ?? ''),
        status: (data.status as MusicReleaseRecord['status']) ?? 'in_production',
        moodNotes: String(data.moodNotes ?? ''),
        bandcampUrl: String(data.bandcampUrl ?? ''),
        spotifyUrl: String(data.spotifyUrl ?? ''),
        checklist: (data.checklist as MusicReleaseRecord['checklist']) ?? {
          master24BitReady: false,
          instrumentalAndStemsReady: false,
          isrcAndUpcAssigned: false,
          proAndSplitsCleared: false,
          oneStopSyncCleared: false,
          spotifyEditorialPitched: false,
          tiktok3HooksCut: false,
          bandcampVipLive: false,
          syncOneSheetReady: false,
        },
        pitchPack: data.pitchPack as MusicReleaseRecord['pitchPack'] | undefined,
        updatedAt: String(data.releaseUpdatedAt ?? new Date().toISOString()),
      };
    });

    const outreach: MusicOutreachTarget[] = outSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? ''),
        channel: (data.channel as MusicOutreachTarget['channel']) ?? 'Spotify Playlist',
        contactHandle: String(data.contactHandle ?? ''),
        releaseId: typeof data.releaseId === 'string' ? data.releaseId : undefined,
        status: (data.status as MusicOutreachTarget['status']) ?? 'to_pitch',
        pitchNote: String(data.pitchNote ?? ''),
        nextFollowUpDate: String(data.nextFollowUpDate ?? ''),
        updatedAt: String(data.targetUpdatedAt ?? new Date().toISOString()),
      };
    });

    releases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    outreach.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    return {
      releases,
      outreach,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${relPath} | ${outPath}`);
    return null;
  }
}

export async function syncMusicReleaseToCloud(
  uid: string,
  release: MusicReleaseRecord
): Promise<void> {
  const id = sanitizeId(release.id);
  const path = `users/${uid}/musicReleases/${id}`;
  const ref = doc(db, 'users', uid, 'musicReleases', id);
  const fields = buildMusicReleaseFields(release);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMusicReleaseFromCloud(
  uid: string,
  releaseId: string
): Promise<void> {
  const id = sanitizeId(releaseId);
  const path = `users/${uid}/musicReleases/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'musicReleases', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncMusicOutreachToCloud(
  uid: string,
  target: MusicOutreachTarget
): Promise<void> {
  const id = sanitizeId(target.id);
  const path = `users/${uid}/musicOutreach/${id}`;
  const ref = doc(db, 'users', uid, 'musicOutreach', id);
  const fields: Record<string, unknown> = {
    name: clip(target.name || 'Target', 160),
    channel: target.channel,
    contactHandle: clip(target.contactHandle || '', 160),
    status: target.status,
    pitchNote: clip(target.pitchNote || '', 600),
    nextFollowUpDate: clip(target.nextFollowUpDate || '', 20),
    targetUpdatedAt: clip(target.updatedAt || new Date().toISOString(), 40),
  };
  if (target.releaseId) {
    fields.releaseId = sanitizeId(target.releaseId);
  }
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMusicOutreachFromCloud(
  uid: string,
  targetId: string
): Promise<void> {
  const id = sanitizeId(targetId);
  const path = `users/${uid}/musicOutreach/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'musicOutreach', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Sonic Architects · Vibe Selectha Checkpoints Cloud Sync
// ============================================================================

export async function loadVibeCheckpointsFromCloud(uid: string): Promise<VibeCheckpoint[]> {
  const path = `users/${uid}/vibeCheckpoints`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'vibeCheckpoints'), where('ownerId', '==', uid), limit(100))
    );
    const items: VibeCheckpoint[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? 'Checkpoint'),
        trackLabel: String(data.trackLabel ?? ''),
        vibeState: (data.vibeState as VibeCheckpoint['vibeState']) ?? 'groove',
        bpm: Number(data.bpm ?? 174),
        lufsShort: Number(data.lufsShort ?? -9),
        declutterDb: Number(data.declutterDb ?? 0),
        note: String(data.note ?? ''),
        masterParams: data.masterParams as VibeCheckpoint['masterParams'],
        createdAt: String(data.checkpointCreatedAt ?? new Date().toISOString()),
      };
    });
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function syncVibeCheckpointToCloud(
  uid: string,
  cp: VibeCheckpoint
): Promise<void> {
  const id = sanitizeId(cp.id);
  const path = `users/${uid}/vibeCheckpoints/${id}`;
  const ref = doc(db, 'users', uid, 'vibeCheckpoints', id);
  const fields: Record<string, unknown> = {
    name: clip(cp.name || 'Checkpoint', 140),
    trackLabel: clip(cp.trackLabel || '', 160),
    vibeState: cp.vibeState,
    bpm: Math.max(60, Math.min(240, Math.round(Number(cp.bpm) || 174))),
    lufsShort: Number.isFinite(cp.lufsShort) ? Number(cp.lufsShort) : -9,
    declutterDb: Number.isFinite(cp.declutterDb) ? Number(cp.declutterDb) : 0,
    note: clip(cp.note || '', 500),
    masterParams: cp.masterParams,
    checkpointCreatedAt: clip(cp.createdAt || new Date().toISOString(), 40),
  };
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteVibeCheckpointFromCloud(
  uid: string,
  checkpointId: string
): Promise<void> {
  const id = sanitizeId(checkpointId);
  const path = `users/${uid}/vibeCheckpoints/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'vibeCheckpoints', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


