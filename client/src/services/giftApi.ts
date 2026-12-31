// client/src/services/giftApi.ts
// 礼物赠送与记录接口（代理至 shopApi 云端实现）

import type { GiftRecord, SendGiftRequest, SendGiftResponse } from '../types/gift';
import { shopApi } from './shopApi';

export const sendGift = async (data: SendGiftRequest): Promise<SendGiftResponse> => {
  const res = await shopApi.gift({
    toPersonaId: data.toPersonaId,
    itemId: data.itemId,
    message: data.message,
    fromPersonaId: data.fromPersonaId,
  });
  return res as unknown as SendGiftResponse;
};

export const getReceivedGifts = async (
  page = 1
): Promise<{
  gifts: GiftRecord[];
  total: number;
  page: number;
  totalPages: number;
}> => {
  const res = await shopApi.getReceivedGifts(page);
  return res as unknown as {
    gifts: GiftRecord[];
    total: number;
    page: number;
    totalPages: number;
  };
};

export const getSentGifts = async (
  page = 1
): Promise<{
  gifts: GiftRecord[];
  total: number;
  page: number;
  totalPages: number;
}> => {
  const res = await shopApi.getSentGifts(page);
  return res as unknown as {
    gifts: GiftRecord[];
    total: number;
    page: number;
    totalPages: number;
  };
};