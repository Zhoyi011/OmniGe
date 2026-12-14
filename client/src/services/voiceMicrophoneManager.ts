// client/src/services/voiceMicrophoneManager.ts
import toast from 'react-hot-toast';
import { voiceRealtimeService } from './voiceRealtimeService';
import type { VoiceSeat } from './voiceTypes';

export class VoiceMicrophoneManager {
  private userId: string;
  private roomId: string;
  private creatorId: string;

  constructor(userId: string, roomId: string, creatorId = '') {
    this.userId = userId;
    this.roomId = roomId;
    this.creatorId = creatorId;
  }

  /**
   * 确保同一个账号在语音房内只能同时开启一个角色麦克风。
   * 尝试开麦目标麦位时，若同账号其他麦位正处于未静音状态，自动将旧麦位静音并提示。
   */
  async enforceSingleMicrophone(
    seats: Array<Pick<VoiceSeat, 'index' | 'persona' | 'userId' | 'muted'> & { index: number | string }>,
    targetSeatIndex: number | string,
    targetMuted: boolean
  ): Promise<boolean> {
    if (targetMuted) return true;

    const myUserKey = this.userId.toString();
    const otherActiveSeat = seats.find(
      (s) =>
        s.userId === myUserKey &&
        String(s.index) !== String(targetSeatIndex) &&
        !s.muted &&
        Boolean(s.persona)
    );

    if (otherActiveSeat) {
      const otherName =
        otherActiveSeat.persona?.displayName ||
        otherActiveSeat.persona?.name ||
        `${Number(otherActiveSeat.index) + 1}号麦`;

      toast(`已自动静音「${otherName}」，同一时间仅允许一个角色开麦`, {
        icon: '🎙️',
        duration: 3500,
        id: 'voice-mic-conflict-warning',
      });

      await voiceRealtimeService
        .performAction(this.roomId, this.creatorId, 'seat_toggle_mute', {
          seatIndex: otherActiveSeat.index,
          muted: true,
        })
        .catch(() => {});
    }

    return true;
  }
}
