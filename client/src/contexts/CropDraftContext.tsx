import React, { createContext, useContext, useState, useCallback, useRef } from 'react';

export type CropPresetKey = 'avatar' | 'emoji' | 'portrait' | 'cover' | 'free';

export interface CropJob {
  id: string;
  scope: string;
  imageSrc: string;
  returnTo: string;
  title?: string;
  defaultPreset?: CropPresetKey;
  aspect?: number;
  cropShape?: 'rect' | 'round';
  meta?: Record<string, unknown>;
}

export interface CropResult {
  jobId: string;
  scope: string;
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  meta?: Record<string, unknown>;
}

interface CropDraftContextValue {
  pendingJob: CropJob | null;
  startCropJob: (job: Omit<CropJob, 'id'> & { id?: string }) => string;
  cancelCropJob: () => string | null;
  finishCropJob: (result: Omit<CropResult, 'jobId' | 'scope'>) => CropJob | null;
  peekCropResult: (scope: string) => CropResult | null;
  clearCropResult: (scope: string, jobId?: string) => void;
  consumeCropResult: (scope: string) => CropResult | null;
  hasCropResult: (scope: string) => boolean;
  saveDraft: <T>(key: string, data: T, options?: { persist?: boolean }) => void;
  getDraft: <T>(key: string) => T | null;
  clearDraft: (key: string) => void;
  setMemoryPayload: <T>(key: string, data: T) => void;
  getMemoryPayload: <T>(key: string) => T | null;
  clearMemoryPayload: (key: string) => void;
}

const STORAGE_PREFIX = 'omnige_form_draft_v1:';

const CropDraftContext = createContext<CropDraftContextValue | null>(null);

export const CropDraftProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pendingJob, setPendingJob] = useState<CropJob | null>(null);
  const resultsRef = useRef<Map<string, CropResult>>(new Map());
  const memoryDraftsRef = useRef<Map<string, unknown>>(new Map());
  const memoryPayloadsRef = useRef<Map<string, unknown>>(new Map());
  const [, setVersion] = useState(0);

  const startCropJob = useCallback((job: Omit<CropJob, 'id'> & { id?: string }) => {
    const id = job.id || `crop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const fullJob: CropJob = { ...job, id };
    setPendingJob(fullJob);
    return id;
  }, []);

  const cancelCropJob = useCallback(() => {
    const returnTo = pendingJob?.returnTo || null;
    setPendingJob(null);
    return returnTo;
  }, [pendingJob]);

  const finishCropJob = useCallback(
    (result: Omit<CropResult, 'jobId' | 'scope'>) => {
      if (!pendingJob) return null;
      const finishedJob = pendingJob;
      resultsRef.current.set(finishedJob.scope, {
        ...result,
        jobId: finishedJob.id,
        scope: finishedJob.scope,
        meta: finishedJob.meta,
      });
      setPendingJob(null);
      setVersion((v) => v + 1);
      return finishedJob;
    },
    [pendingJob]
  );

  const peekCropResult = useCallback((scope: string): CropResult | null => {
    return resultsRef.current.get(scope) || null;
  }, []);

  const clearCropResult = useCallback((scope: string, jobId?: string) => {
    const existing = resultsRef.current.get(scope);
    if (!existing) return;
    if (!jobId || existing.jobId === jobId) {
      resultsRef.current.delete(scope);
      setVersion((v) => v + 1);
    }
  }, []);

  const consumeCropResult = useCallback((scope: string): CropResult | null => {
    const res = resultsRef.current.get(scope) || null;
    if (res) {
      resultsRef.current.delete(scope);
    }
    return res;
  }, []);

  const hasCropResult = useCallback((scope: string): boolean => {
    return resultsRef.current.has(scope);
  }, []);

  const saveDraft = useCallback(<T,>(key: string, data: T, options?: { persist?: boolean }) => {
    memoryDraftsRef.current.set(key, data);
    if (options?.persist !== false) {
      const serialized = JSON.stringify(data);
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
      } catch {
        try {
          sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
        } catch {
          // Ignore storage quota issues; in-memory draft remains intact
        }
      }
    }
  }, []);

  const getDraft = useCallback(<T,>(key: string): T | null => {
    if (memoryDraftsRef.current.has(key)) {
      return memoryDraftsRef.current.get(key) as T;
    }
    try {
      const storageKey = `${STORAGE_PREFIX}${key}`;
      const raw = localStorage.getItem(storageKey) ?? sessionStorage.getItem(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as T;
      memoryDraftsRef.current.set(key, parsed);
      return parsed;
    } catch {
      return null;
    }
  }, []);

  const clearDraft = useCallback((key: string) => {
    memoryDraftsRef.current.delete(key);
    const storageKey = `${STORAGE_PREFIX}${key}`;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  }, []);

  const setMemoryPayload = useCallback(<T,>(key: string, data: T) => {
    memoryPayloadsRef.current.set(key, data);
  }, []);

  const getMemoryPayload = useCallback(<T,>(key: string): T | null => {
    return (memoryPayloadsRef.current.get(key) as T) || null;
  }, []);

  const clearMemoryPayload = useCallback((key: string) => {
    memoryPayloadsRef.current.delete(key);
  }, []);

  return (
    <CropDraftContext.Provider
      value={{
        pendingJob,
        startCropJob,
        cancelCropJob,
        finishCropJob,
        peekCropResult,
        clearCropResult,
        consumeCropResult,
        hasCropResult,
        saveDraft,
        getDraft,
        clearDraft,
        setMemoryPayload,
        getMemoryPayload,
        clearMemoryPayload,
      }}
    >
      {children}
    </CropDraftContext.Provider>
  );
};

export const useCropDraft = (): CropDraftContextValue => {
  const ctx = useContext(CropDraftContext);
  if (!ctx) {
    throw new Error('useCropDraft must be used within CropDraftProvider');
  }
  return ctx;
};
