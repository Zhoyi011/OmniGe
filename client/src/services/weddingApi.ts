// client/src/services/weddingApi.ts
import { request } from './api';

export interface WeddingUser {
  _id: string;
  displayName?: string;
  username?: string;
  avatar?: string;
  level?: number;
}

export interface PhotoItem {
  url: string;
  caption?: string;
  likes: number;
}

export interface GuestBookEntry {
  _id?: string;
  name: string;
  signatureImg?: string;
  message: string;
  createdAt?: string;
}

export interface BlessingItem {
  _id?: string;
  userName: string;
  userAvatar?: string;
  message: string;
  giftType: string;
  createdAt?: string;
}

export interface CandyPool {
  totalCount: number;
  remainingDiamonds: number;
  claimedUsers: {
    user: string;
    amount: number;
    claimedAt: string;
  }[];
}

export interface WeddingData {
  _id: string;
  groom: WeddingUser;
  bride: WeddingUser;
  title: string;
  weddingTitle?: string;
  vows?: string;
  customVows?: string;
  scheduledTime?: string;
  venueTheme?: string;
  ringType?: string;
  groomConfirmed?: boolean;
  brideConfirmed?: boolean;
  themeColor?: string;
  bgmUrl?: string;
  photos: PhotoItem[];
  guestBook: GuestBookEntry[];
  status: 'preparing' | 'ongoing' | 'completed';
  ceremonyStage: 'waiting_for_couple' | 'welcome' | 'vows' | 'rings' | 'candy_drop' | 'afterparty';
  blessings: BlessingItem[];
  candyPool?: CandyPool;
  candyDropCount?: number;
  weddingDate?: string;
}

let inFlightDetailPromise: Promise<WeddingData | null> | null = null;

export const weddingApi = {
  /**
   * 获取婚礼列表
   */
  async getWeddingList(): Promise<WeddingData[]> {
    try {
      const res = await request<any>('/wedding/list', { silent: true } as any);
      if (res && res.success && Array.isArray(res.weddings)) {
        return res.weddings;
      }
      return [];
    } catch (err) {
      console.warn('⚡ [weddingApi] 获取婚礼列表错误:', err);
      return [];
    }
  },

  /**
   * 获取当前用户的 CP / 婚礼详情
   */
  async getMyWedding(): Promise<{ success: boolean; wedding?: WeddingData | null; message?: string }> {
    try {
      const wedding = await this.getWeddingDetail('latest');
      if (wedding) {
        return { success: true, wedding };
      }
      return { success: false, wedding: null };
    } catch (err: any) {
      return { success: false, wedding: null, message: err?.message };
    }
  },

  /**
   * 双新人确认准备就绪
   */
  async confirmStart(weddingId: string): Promise<{ success: boolean; bothConfirmed?: boolean; wedding?: WeddingData; message?: string }> {
    try {
      const res = await request<any>('/wedding/confirm-start', {
        method: 'POST',
        body: { weddingId }
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '确认失败' };
    }
  },
  /**
   * 获取最新或指定 ID 的婚礼信息
   */
  async getWeddingDetail(weddingId: string = 'latest'): Promise<WeddingData | null> {
    if (weddingId === 'latest' && inFlightDetailPromise) {
      return inFlightDetailPromise;
    }

    const promise = (async () => {
      try {
        const res = await request<any>(`/wedding/detail/${weddingId}`, { silent: true } as any);
        if (res && res.success) {
          return res.wedding || null;
        }
        return null;
      } catch (error) {
        console.warn('⚡ [weddingApi] 获取婚礼详情出错，静默返回 null:', error);
        return null;
      } finally {
        if (weddingId === 'latest') {
          inFlightDetailPromise = null;
        }
      }
    })();

    if (weddingId === 'latest') {
      inFlightDetailPromise = promise;
    }

    return promise;
  },

  /**
   * 发起婚礼 / 绑定新人
   */
  async createWedding(payload: {
    groomId?: string;
    brideId?: string;
    title?: string;
    weddingTitle?: string;
    vows?: string;
    customVows?: string;
    venueTheme?: string;
    ringType?: string;
    weddingDate?: string;
    scheduledTime?: string;
    roomId?: string;
    bgmUrl?: string;
  }): Promise<{ success: boolean; wedding?: WeddingData; message?: string }> {
    try {
      const res = await request<any>('/wedding/create', {
        method: 'POST',
        body: payload
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '发起婚礼失败' };
    }
  },

  /**
   * 发送祝福 / 礼物
   */
  async sendBlessing(payload: {
    weddingId: string;
    message: string;
    giftType: 'blessing' | 'flower' | 'ring' | 'diamond';
  }): Promise<{ success: boolean; blessing?: BlessingItem; remainingDiamonds?: number; message?: string }> {
    try {
      const res = await request<any>('/wedding/bless', {
        method: 'POST',
        body: payload
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '发送祝福失败' };
    }
  },

  /**
   * 电子手写签到
   */
  async signGuestbook(payload: {
    weddingId: string;
    name: string;
    signatureImg: string;
    message: string;
  }): Promise<{ success: boolean; entry?: GuestBookEntry; message?: string }> {
    try {
      const res = await request<any>('/wedding/sign-guestbook', {
        method: 'POST',
        body: payload
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '签到失败' };
    }
  },

  /**
   * 开启天降喜糖
   */
  async dropCandy(payload: {
    weddingId: string;
    totalCount?: number;
    totalDiamonds?: number;
  }): Promise<{ success: boolean; candyPool?: CandyPool; message?: string }> {
    try {
      const res = await request<any>('/wedding/drop-candy', {
        method: 'POST',
        body: payload
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '开启喜糖雨失败' };
    }
  },

  /**
   * 嘉宾抢喜糖
   */
  async claimCandy(weddingId: string): Promise<{ success: boolean; amount?: number; remainingDiamonds?: number; message?: string }> {
    try {
      const res = await request<any>('/wedding/claim-candy', {
        method: 'POST',
        body: { weddingId }
      });
      return res;
    } catch (error: any) {
      return { success: false, message: error?.message || '抢喜糖失败' };
    }
  },

  /**
   * 相册照片点赞
   */
  async likePhoto(weddingId: string, photoIndex: number): Promise<{ success: boolean; likes?: number }> {
    try {
      const res = await request<any>('/wedding/photo/like', {
        method: 'POST',
        body: { weddingId, photoIndex }
      });
      return res;
    } catch (_err) {
      return { success: false };
    }
  },

  /**
   * 添加照片到甜蜜相册
   */
  async addPhoto(weddingId: string, url: string, caption?: string): Promise<{ success: boolean; photos?: PhotoItem[] }> {
    try {
      const res = await request<any>('/wedding/photo/add', {
        method: 'POST',
        body: { weddingId, url, caption }
      });
      return res;
    } catch (_err) {
      return { success: false };
    }
  },

  /**
   * 切换婚礼仪式阶段
   */
  async updateStage(weddingId: string, stage: string): Promise<{ success: boolean; stage?: string }> {
    try {
      const res = await request<any>('/wedding/stage', {
        method: 'PUT',
        body: { weddingId, stage }
      });
      return res;
    } catch (_err) {
      return { success: false };
    }
  }
};
