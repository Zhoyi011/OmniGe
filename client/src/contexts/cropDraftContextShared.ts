// client/src/contexts/cropDraftContextShared.ts
import { createContext, useContext } from 'react';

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

export interface CropDraftContextValue {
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

export const CropDraftContext = createContext<CropDraftContextValue | null>(null);

export const useCropDraft = (): CropDraftContextValue => {
  const ctx = useContext(CropDraftContext);
  if (!ctx) {
    throw new Error('useCropDraft must be used within CropDraftProvider');
  }
  return ctx;
};
