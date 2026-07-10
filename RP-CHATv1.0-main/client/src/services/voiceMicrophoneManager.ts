import { socketService } from './socket';
import toast from 'react-hot-toast';

export interface Seat {
  index: number;
  persona: {
    _id: string;
    name: string;
    displayName: string;
    avatar: string;
    sameNameNumber: number;
    title: string;
  } | null;
  userId: string | null;
  muted: boolean;
  isLocked: boolean;
  isMutedByHost: boolean;
}

export class VoiceMicrophoneManager {
  private userId: string;
  private roomId: string;

  constructor(userId: string, roomId: string) {
    this.userId = userId;
    this.roomId = roomId;
  }

  /**
   * 检查并确保同一个用户在语音房内只能有一个角色开麦。
   * 如果试图开麦目标座位，而其他座位已经开麦，则自动将其他座位静音，并向用户显示提示信息。
   * @param seats 麦位状态列表
   * @param targetSeatIndex 目标开麦的麦位
   * @param targetMuted 目标静音状态 (false 代表要开麦)
   * @returns 是否允许此次操作
   */
  enforceSingleMicrophone(seats: Seat[], targetSeatIndex: number, targetMuted: boolean): boolean {
    if (targetMuted) {
      // 如果是关麦 (设为静音)，不会产生冲突，直接允许
      return true;
    }

    const myUserKey = this.userId.toString();

    // 寻找当前用户在该房间占用的、且已经开麦（!muted）的其他麦位
    const otherActiveSeat = seats.find(
      (s) => s.userId === myUserKey && s.index !== targetSeatIndex && !s.muted
    );

    if (otherActiveSeat) {
      const otherName = otherActiveSeat.persona?.displayName || otherActiveSeat.persona?.name || `${otherActiveSeat.index + 1}号麦`;
      
      // 显示提示 UI 反馈 (Toast 通知)
      toast(`⚠️ 声波安全警报：已为您自动静音角色「${otherName}」，确保同一时间仅允许一个角色处于发言状态！`, {
        icon: '🎙️',
        duration: 5000,
        id: 'voice-mic-conflict-warning' // 避免 Toast 重叠堆积
      });

      // 1. 同步向服务器发送 socket 消息将另一个冲突麦位静音
      socketService.emit('voice:seat:toggle-mute', {
        roomId: this.roomId,
        seatIndex: otherActiveSeat.index,
        muted: true,
      });
    }

    return true;
  }
}
