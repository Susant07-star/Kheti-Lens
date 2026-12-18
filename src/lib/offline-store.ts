"use client";

import type { OfflinePendingCase } from "@/types/ui";

const DB_NAME = "kheti_lens_offline_db";
const DB_VERSION = 1;
const STORE_NAME = "pending_cases";
export const MAX_OFFLINE_CASE_PHOTOS = 6;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable in this browser."));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("Failed to open IndexedDB."));
  });
}

export async function listOfflineCases(): Promise<OfflinePendingCase[]> {
  try {
    const db = await openDb();
    return await new Promise<OfflinePendingCase[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflinePendingCase[]) || [];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveOfflineCase(
  pendingCase: OfflinePendingCase
): Promise<void> {
  const bounded: OfflinePendingCase = {
    ...pendingCase,
    photos: pendingCase.photos.slice(0, MAX_OFFLINE_CASE_PHOTOS),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(bounded);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteOfflineCase(caseId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(caseId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function markOfflineCaseSubmitted(caseId: string): Promise<void> {
  const cases = await listOfflineCases();
  const existing = cases.find((c) => c.id === caseId);
  if (!existing) return;
  await saveOfflineCase({ ...existing, status: "SUBMITTED" });
}
