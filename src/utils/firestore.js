import { db } from '../firebase';
import {
  doc,
  setDoc,
  getDoc,
  updateDoc,
  collection,
  getDocs,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';

const STORAGE_PREFIX = 'apexwatch_v2_';
const getStorageKey = (userId, profileId, type) => `${STORAGE_PREFIX}${userId}_${profileId}_${type}`;
const getPendingKey = (userId, profileId) => `${STORAGE_PREFIX}pending_${userId}_${profileId}`;

function isGuestUser(userId) {
  return !userId || userId === 'mock-user';
}

function safeParse(json, fallback) {
  try {
    return JSON.parse(json);
  } catch {
    return fallback;
  }
}

function enqueuePending(userId, profileId, entry) {
  if (isGuestUser(userId)) return;
  try {
    const key = getPendingKey(userId, profileId);
    const list = safeParse(localStorage.getItem(key) || '[]', []);
    list.push({ ...entry, queuedAt: Date.now() });
    const capped = list.slice(-200);
    localStorage.setItem(key, JSON.stringify(capped));
  } catch {
    // ignore
  }
}

export function getPendingSyncCount(userId, profileId) {
  if (isGuestUser(userId)) return 0;
  try {
    const key = getPendingKey(userId, profileId);
    const list = safeParse(localStorage.getItem(key) || '[]', []);
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

export function clearPendingSync(userId, profileId) {
  if (isGuestUser(userId)) return;
  try {
    localStorage.removeItem(getPendingKey(userId, profileId));
  } catch {
    // ignore
  }
}

const localFallback = {
  save: (userId, profileId, type, id, data) => {
    const key = getStorageKey(userId, profileId, type);
    const stored = safeParse(localStorage.getItem(key) || '{}', {});
    stored[id] = { ...data, updatedAt: Date.now() };
    try {
      localStorage.setItem(key, JSON.stringify(stored));
    } catch {
      // ignore
    }
  },
  get: (userId, profileId, type, id) => {
    const key = getStorageKey(userId, profileId, type);
    const stored = safeParse(localStorage.getItem(key) || '{}', {});
    if (id) return stored[id] || null;
    return Object.entries(stored).map(([itemId, data]) => ({ id: itemId, ...data }));
  },
  remove: (userId, profileId, type, id) => {
    const key = getStorageKey(userId, profileId, type);
    const stored = safeParse(localStorage.getItem(key) || '{}', {});
    delete stored[id];
    try {
      localStorage.setItem(key, JSON.stringify(stored));
    } catch {
      // ignore
    }
  }
};

function errCode(error) {
  return error?.code || 'unknown';
}

export const firestoreService = {
  saveWatchProgress: async (userId, profileId, contentId, data) => {
    const progress = data.durationSeconds > 0
      ? Math.round((data.progressSeconds / data.durationSeconds) * 100)
      : 0;
    let enhancedData = { ...data, progress };

    if (isGuestUser(userId)) {
      const uid = 'guest';
      const pid = profileId || 'default';
      try {
        const key = getStorageKey(uid, pid, 'progress');
        const stored = safeParse(localStorage.getItem(key) || '{}', {});
        const existing = stored[contentId];
        if (existing && existing.season !== undefined && data.season !== undefined) {
          if ((data.season * 1000 + data.episode) < (existing.season * 1000 + existing.episode)) {
            enhancedData = { ...existing, updatedAt: Date.now() };
          }
        }
        localFallback.save(uid, pid, 'progress', contentId, enhancedData);
        return { ok: true, synced: true, queued: false };
      } catch {
        return { ok: false, synced: false, queued: false, error: 'storage_unavailable' };
      }
    }

    try {
      const progressRef = doc(db, 'users', userId, 'profiles', profileId, 'watchProgress', contentId);
      const existingSnap = await getDoc(progressRef);
      if (existingSnap.exists()) {
        const existing = existingSnap.data();
        if (existing.season !== undefined && data.season !== undefined) {
          if ((data.season * 1000 + data.episode) < (existing.season * 1000 + existing.episode)) {
            enhancedData = { ...existing };
          }
        }
      }
      await setDoc(progressRef, {
        ...enhancedData,
        updatedAt: serverTimestamp()
      }, { merge: true });
      return { ok: true, synced: true, queued: false };
    } catch (error) {
      enqueuePending(userId, profileId, { type: 'progress', contentId, data: enhancedData });
      return { ok: false, synced: false, queued: true, error: errCode(error) };
    }
  },

  getWatchProgress: async (userId, profileId, contentId) => {
    if (isGuestUser(userId)) return localFallback.get('guest', profileId || 'default', 'progress', contentId);
    try {
      const progressRef = doc(db, 'users', userId, 'profiles', profileId, 'watchProgress', contentId);
      const snap = await getDoc(progressRef);
      return snap.exists() ? snap.data() : null;
    } catch {
      return null;
    }
  },

  getAllWatchProgress: async (userId, profileId) => {
    if (isGuestUser(userId)) return localFallback.get('guest', profileId || 'default', 'progress');
    try {
      const progressRef = collection(db, 'users', userId, 'profiles', profileId, 'watchProgress');
      const snap = await getDocs(progressRef);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      return [];
    }
  },

  removeWatchProgress: async (userId, profileId, contentId) => {
    if (isGuestUser(userId)) {
      localFallback.remove('guest', profileId || 'default', 'progress', contentId);
      return { ok: true, synced: true };
    }
    try {
      const progressRef = doc(db, 'users', userId, 'profiles', profileId, 'watchProgress', contentId);
      await deleteDoc(progressRef);
      return { ok: true, synced: true };
    } catch (error) {
      enqueuePending(userId, profileId, { type: 'removeProgress', contentId });
      return { ok: false, synced: false, queued: true, error: errCode(error) };
    }
  },

  addToWatchlist: async (userId, profileId, contentId, contentType) => {
    const ct = contentType === 'archive' ? 'archive' : ((contentType === 'series' || contentType === 'tv') ? 'series' : 'movie');
    const data = { contentId, contentType: ct };
    if (isGuestUser(userId)) {
      localFallback.save('guest', profileId || 'default', 'watchlist', contentId, { ...data, addedAt: Date.now() });
      return { ok: true, synced: true, queued: false };
    }
    try {
      const itemRef = doc(db, 'users', userId, 'profiles', profileId, 'watchlist', contentId);
      await setDoc(itemRef, { ...data, addedAt: serverTimestamp() });
      return { ok: true, synced: true, queued: false };
    } catch (error) {
      enqueuePending(userId, profileId, { type: 'addWatchlist', contentId, data });
      return { ok: false, synced: false, queued: true, error: errCode(error) };
    }
  },

  removeFromWatchlist: async (userId, profileId, contentId) => {
    if (isGuestUser(userId)) {
      localFallback.remove('guest', profileId || 'default', 'watchlist', contentId);
      return { ok: true, synced: true };
    }
    try {
      const itemRef = doc(db, 'users', userId, 'profiles', profileId, 'watchlist', contentId);
      await deleteDoc(itemRef);
      return { ok: true, synced: true };
    } catch (error) {
      enqueuePending(userId, profileId, { type: 'removeWatchlist', contentId });
      return { ok: false, synced: false, queued: true, error: errCode(error) };
    }
  },

  getWatchlist: async (userId, profileId) => {
    if (isGuestUser(userId)) return localFallback.get('guest', profileId || 'default', 'watchlist');
    try {
      const watchlistRef = collection(db, 'users', userId, 'profiles', profileId, 'watchlist');
      const snap = await getDocs(watchlistRef);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      return [];
    }
  },

  updateUserProfile: async (userId, profileId, data) => {
    if (isGuestUser(userId)) return { ok: true, synced: false, queued: false };
    try {
      const profileRef = doc(db, 'users', userId, 'profiles', profileId);
      await updateDoc(profileRef, {
        ...data,
        updatedAt: serverTimestamp()
      });
      return { ok: true, synced: true, queued: false };
    } catch (error) {
      enqueuePending(userId, profileId, { type: 'updateProfile', data });
      return { ok: false, synced: false, queued: true, error: errCode(error) };
    }
  },

  createNewProfile: async (userId, name, isKid, avatarUrl = null) => {
    const profileId = Math.random().toString(36).slice(2, 11);
    const baseProfile = {
      name,
      isKid,
      avatarUrl: avatarUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random&size=200`,
      hasOnboarded: false
    };
    if (isGuestUser(userId)) {
      return { id: profileId, ...baseProfile, createdAt: Date.now(), updatedAt: Date.now(), _localOnly: true };
    }
    try {
      const profileRef = doc(db, 'users', userId, 'profiles', profileId);
      await setDoc(profileRef, {
        ...baseProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      return { id: profileId, ...baseProfile };
    } catch (error) {
      const e = new Error('profile_create_failed');
      e.code = errCode(error);
      throw e;
    }
  }
};
