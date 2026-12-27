// client/src/services/redpacketApi.ts
// 红包功能接口（已按重构规范关闭模拟红包）

import type {
  RedPacket,
  SendRedPacketRequest,
  SendRedPacketResponse,
  ClaimRedPacketResponse,
} from '../types/gift';

export interface RedPacketDetailResponse {
  redPacket: {
    _id: string;
    type: 'random' | 'fixed' | 'personal';
    totalAmount: number;
    remainingAmount: number;
    count: number;
    remainingCount: number;
    message: string;
    status: string;
    sender: {
      _id: string;
      name: string;
      displayName: string;
      avatar?: string;
    };
    targetPersona?: {
      _id: string;
      name: string;
      displayName: string;
    };
    createdAt: string;
    expiresAt: string;
  };
  records: {
    personaId: string;
    personaName: string;
    amount: number;
    createdAt: string;
    isLucky?: boolean;
  }[];
  hasClaimed: boolean;
  isExpired: boolean;
}

export const sendRedPacket = async (
  _data: SendRedPacketRequest
): Promise<SendRedPacketResponse> => {
  void _data;
  throw new Error('聊天室红包功能暂未开放云端派发');
};

export const claimRedPacket = async (_redPacketId?: string): Promise<ClaimRedPacketResponse> => {
  void _redPacketId;
  throw new Error('暂无可领取的云端红包');
};

export const getRedPacketDetail = async (
  redPacketId: string
): Promise<RedPacketDetailResponse> => {
  throw new Error(`未找到红包记录 (${redPacketId})`);
};

export const getRoomRedPackets = async (
  _roomId: string,
  page = 1
): Promise<{
  redPackets: RedPacket[];
  total: number;
  page: number;
  totalPages: number;
}> => ({
  redPackets: [],
  total: 0,
  page,
  totalPages: 1,
});