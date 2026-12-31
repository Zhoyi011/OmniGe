// client/src/services/agoraService.ts
// 声网 Agora RTC 客户端服务：支持 audience/host 动态切换、音量波纹采集、麦克风设备切换及移动端自动播放解锁
import AgoraRTC, {
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type IMicrophoneAudioTrack,
  type IRemoteAudioTrack,
  type MicrophoneAudioTrackInitConfig,
} from 'agora-rtc-sdk-ng';
import type { VoiceAudioDevice } from './voiceTypes';

class AgoraService {
  private client: IAgoraRTCClient | null = null;
  private localAudioTrack: IMicrophoneAudioTrack | null = null;
  private remoteUsers: Map<number | string, IRemoteAudioTrack> = new Map();
  private isJoined = false;
  private currentChannelName: string | null = null;
  private isAudioPublished = false;
  private clientRole: 'audience' | 'host' = 'audience';
  private micOpSeq = 0;
  private desiredMuted = true;
  private remoteAudioMuted = false;
  private preferredDeviceId: string = '';
  private lifecycleEpoch = 0;
  private joinInFlight: Promise<boolean> | null = null;
  private publishInFlight: Promise<boolean> | null = null;
  private volumeIndicatorEnabled = false;

  private onUserJoinedCallback: ((uid: number | string) => void) | null = null;
  private onUserLeftCallback: ((uid: number | string) => void) | null = null;
  private onConnectionStateChangeCallback:
    | ((curState: string, revState: string, reason: string) => void)
    | null = null;
  private onVolumeIndicatorCallback: ((levels: Map<number | string, number>) => void) | null = null;
  private onAutoplayBlockedCallback: ((blocked: boolean) => void) | null = null;
  private onDevicesChangedCallback: ((devices: VoiceAudioDevice[]) => void) | null = null;
  private boundDeviceChangeHandler: (() => void) | null = null;

  async init(appId?: string) {
    if (!AgoraRTC) {
      throw new Error('AgoraRTC SDK 未加载');
    }
    if (appId !== undefined && !appId.trim()) {
      throw new Error('Agora AppID 不能为空');
    }

    AgoraRTC.setLogLevel(2); // warning & error

    if (this.client) {
      await this.destroy();
    }

    this.client = AgoraRTC.createClient({
      mode: 'live',
      codec: 'vp8',
      role: 'audience',
    });

    AgoraRTC.onAudioAutoplayFailed = () => {
      this.onAutoplayBlockedCallback?.(true);
    };

    AgoraRTC.onMicrophoneChanged = () => {
      void this.emitMicrophoneList();
    };

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.boundDeviceChangeHandler = () => {
        void this.emitMicrophoneList();
      };
      navigator.mediaDevices.addEventListener('devicechange', this.boundDeviceChangeHandler);
    }

    this.client.on(
      'connection-state-change',
      (curState: string, revState: string, reason?: string) => {
        if (curState === 'CONNECTED') {
          if (this.localAudioTrack) {
            if (this.isLocalTrackEnded() && !this.desiredMuted) {
              void this.recreateAndPublishEndedTrack();
            } else {
              void this.localAudioTrack.setMuted(this.desiredMuted).catch(() => {});
            }
          }
        }
        this.onConnectionStateChangeCallback?.(curState, revState, reason || '');
      }
    );

    this.client.on('user-joined', (user: IAgoraRTCRemoteUser) => {
      this.onUserJoinedCallback?.(user.uid);
    });

    this.client.on('user-left', (user: IAgoraRTCRemoteUser) => {
      const track = this.remoteUsers.get(user.uid);
      if (track) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.remoteUsers.delete(user.uid);
      this.onUserLeftCallback?.(user.uid);
    });

    this.client.on(
      'user-published',
      async (user: IAgoraRTCRemoteUser, mediaType: 'audio' | 'video' | 'datachannel') => {
        if (mediaType !== 'audio' || !this.client) return;
        try {
          await this.client.subscribe(user, mediaType);
          const remoteAudioTrack = user.audioTrack;
          if (remoteAudioTrack) {
            this.remoteUsers.set(user.uid, remoteAudioTrack);
            try {
              remoteAudioTrack.setVolume(this.remoteAudioMuted ? 0 : 100);
              remoteAudioTrack.play();
            } catch {
              this.onAutoplayBlockedCallback?.(true);
            }
          }
        } catch (err) {
          console.error('[Agora] 订阅音频轨道失败:', err);
        }
      }
    );

    this.client.on(
      'user-unpublished',
      (user: IAgoraRTCRemoteUser, mediaType: 'audio' | 'video' | 'datachannel') => {
        if (mediaType !== 'audio') return;
        const track = this.remoteUsers.get(user.uid);
        if (track) {
          try {
            track.stop();
          } catch {
            // ignore
          }
          this.remoteUsers.delete(user.uid);
        }
      }
    );

    // 启用音量指示器，采集本地与远端说话波纹电平 (0-100)（每个客户端实例仅启用一次）
    this.volumeIndicatorEnabled = false;
    this.enableVolumeIndicatorOnce();
    try {
      this.client.on(
        'volume-indicator',
        (volumes: Array<{ uid: number | string; level: number }>) => {
          const map = new Map<number | string, number>();
          for (const item of volumes || []) {
            map.set(item.uid, Number(item.level || 0));
          }
          this.onVolumeIndicatorCallback?.(map);
        }
      );
    } catch {
      // ignore if unsupported in environment
    }
  }

  private enableVolumeIndicatorOnce() {
    if (!this.client || this.volumeIndicatorEnabled) return;
    try {
      this.client.enableAudioVolumeIndicator();
      this.volumeIndicatorEnabled = true;
    } catch {
      // ignore if unsupported or already enabled
    }
  }

  private async emitMicrophoneList() {
    const list = await this.getMicrophones();
    if (
      this.preferredDeviceId &&
      list.length > 0 &&
      !list.some((d) => d.deviceId === this.preferredDeviceId)
    ) {
      this.preferredDeviceId = '';
    }
    this.onDevicesChangedCallback?.(list);
  }

  async getMicrophones(): Promise<VoiceAudioDevice[]> {
    try {
      const mics = (await AgoraRTC.getMicrophones()) as Array<{
        deviceId: string;
        label: string;
      }>;
      return (mics || []).map((m, idx) => ({
        deviceId: m.deviceId,
        label: m.label?.trim() || `麦克风设备 ${idx + 1}`,
      }));
    } catch {
      return [];
    }
  }

  getPreferredDeviceId(): string {
    return this.preferredDeviceId;
  }

  async setMicrophoneDevice(deviceId: string): Promise<boolean> {
    this.preferredDeviceId = deviceId;
    if (this.localAudioTrack && deviceId) {
      try {
        await this.localAudioTrack.setDevice(deviceId);
        return true;
      } catch (err) {
        console.error('[Agora] 切换麦克风设备失败:', err);
        return false;
      }
    }
    return true;
  }

  async resumeAudioPlayback(): Promise<void> {
    this.remoteUsers.forEach((track) => {
      try {
        track.setVolume(this.remoteAudioMuted ? 0 : 100);
        track.play();
      } catch {
        // ignore
      }
    });
    this.onAutoplayBlockedCallback?.(false);
  }

  setRemoteAudioMuted(muted: boolean): boolean {
    this.remoteAudioMuted = muted;
    const volume = muted ? 0 : 100;
    this.remoteUsers.forEach((track) => {
      try {
        track.setVolume(volume);
      } catch {
        // ignore
      }
    });
    return this.remoteAudioMuted;
  }

  isRemoteAudioMuted(): boolean {
    return this.remoteAudioMuted;
  }

  isJoinedToChannel(channelName: string): boolean {
    return Boolean(
      this.isJoined &&
        this.client &&
        this.currentChannelName === channelName &&
        this.client.connectionState !== 'DISCONNECTED'
    );
  }

  async joinChannel(appId: string, channelName: string, token: string | null, uid: number) {
    if (this.joinInFlight) {
      return this.joinInFlight;
    }

    const task = (async () => {
      const joinEpoch = this.lifecycleEpoch;
      if (!this.client) {
        await this.init(appId);
      }

      if (joinEpoch !== this.lifecycleEpoch || !this.client) {
        return false;
      }

      if (
        this.isJoined &&
        this.currentChannelName === channelName &&
        this.client.connectionState === 'CONNECTED'
      ) {
        return true;
      }

      if (this.client.connectionState !== 'DISCONNECTED') {
        try {
          await this.client.leave();
        } catch {
          // ignore
        }
        this.isJoined = false;
      }

      if (joinEpoch !== this.lifecycleEpoch || !this.client) {
        return false;
      }

      const numericUid = typeof uid === 'string' ? parseInt(uid, 10) : uid;
      await this.client.setClientRole('audience');
      this.clientRole = 'audience';
      if (joinEpoch !== this.lifecycleEpoch || !this.client) {
        return false;
      }

      await this.client.join(appId, channelName, token || null, numericUid);
      if (joinEpoch !== this.lifecycleEpoch || !this.client) {
        try {
          await this.client?.leave();
        } catch {
          // ignore
        }
        this.isJoined = false;
        return false;
      }

      this.isJoined = true;
      this.currentChannelName = channelName;
      this.enableVolumeIndicatorOnce();

      return true;
    })();

    this.joinInFlight = task;
    try {
      return await task;
    } finally {
      if (this.joinInFlight === task) {
        this.joinInFlight = null;
      }
    }
  }

  async publishMicrophone(initialMuted?: boolean): Promise<boolean> {
    if (typeof initialMuted === 'boolean') {
      this.desiredMuted = initialMuted;
    }
    if (this.publishInFlight) {
      const ok = await this.publishInFlight;
      if (ok && this.localAudioTrack) {
        await this.localAudioTrack.setMuted(this.desiredMuted).catch(() => {});
      }
      return ok;
    }

    const opSeq = ++this.micOpSeq;
    const task = (async () => {
      const publishEpoch = this.lifecycleEpoch;
      if (!this.client || !this.isJoined || this.client.connectionState !== 'CONNECTED') {
        return false;
      }

      if (this.isAudioPublished && this.localAudioTrack && !this.isLocalTrackEnded()) {
        await this.localAudioTrack.setMuted(this.desiredMuted).catch(() => {});
        return true;
      }

      if (this.localAudioTrack && this.isLocalTrackEnded()) {
        try {
          if (this.isAudioPublished) {
            await this.client.unpublish(this.localAudioTrack).catch(() => {});
          }
          this.localAudioTrack.stop();
          this.localAudioTrack.close();
        } catch {
          // ignore
        }
        this.localAudioTrack = null;
        this.isAudioPublished = false;
      }

      try {
        if (this.clientRole !== 'host') {
          await this.client.setClientRole('host');
          this.clientRole = 'host';
        }
        if (
          publishEpoch !== this.lifecycleEpoch ||
          opSeq !== this.micOpSeq ||
          !this.client ||
          !this.isJoined
        ) {
          return false;
        }

        const trackConfig: MicrophoneAudioTrackInitConfig = {
          encoderConfig: 'speech_standard',
          AEC: true,
          ANS: true,
          AGC: true,
        };
        if (this.preferredDeviceId) {
          trackConfig.microphoneId = this.preferredDeviceId;
        }

        let createdTrack: IMicrophoneAudioTrack;
        try {
          createdTrack = await AgoraRTC.createMicrophoneAudioTrack(trackConfig);
        } catch (firstErr) {
          if (trackConfig.microphoneId) {
            delete trackConfig.microphoneId;
            this.preferredDeviceId = '';
            createdTrack = await AgoraRTC.createMicrophoneAudioTrack(trackConfig);
          } else {
            throw firstErr;
          }
        }

        if (
          publishEpoch !== this.lifecycleEpoch ||
          opSeq !== this.micOpSeq ||
          !this.client ||
          !this.isJoined
        ) {
          try {
            createdTrack.stop();
            createdTrack.close();
          } catch {
            // ignore
          }
          return false;
        }

        // 关键修复：必须在 publish 之前应用静音状态，避免上麦瞬间泄露麦克风声音或造成“假静音”
        await createdTrack.setMuted(this.desiredMuted).catch(() => {});

        this.localAudioTrack = createdTrack;
        await this.client.publish(this.localAudioTrack);

        if (
          publishEpoch !== this.lifecycleEpoch ||
          opSeq !== this.micOpSeq ||
          !this.client
        ) {
          try {
            await this.unpublishMicrophone();
          } catch {
            // ignore
          }
          return false;
        }

        // 再次确认发布后的静音态与期望值一致
        await this.localAudioTrack.setMuted(this.desiredMuted).catch(() => {});

        this.isAudioPublished = true;
        void this.emitMicrophoneList();
        return true;
      } catch (error) {
        console.error('[Agora] 创建/发布麦克风轨道失败:', error);
        try {
          if (this.localAudioTrack) {
            this.localAudioTrack.stop();
            this.localAudioTrack.close();
            this.localAudioTrack = null;
          }
        } catch {
          // ignore
        }
        try {
          await this.client.setClientRole('audience');
          this.clientRole = 'audience';
        } catch {
          // ignore
        }
        return false;
      }
    })();

    this.publishInFlight = task;
    try {
      return await task;
    } finally {
      if (this.publishInFlight === task) {
        this.publishInFlight = null;
      }
    }
  }

  private async recreateAndPublishEndedTrack(): Promise<void> {
    const savedMuted = this.desiredMuted;
    await this.unpublishMicrophone();
    if (!savedMuted && this.isJoined && this.client?.connectionState === 'CONNECTED') {
      await this.publishMicrophone(false);
    }
  }

  async unpublishMicrophone(): Promise<void> {
    this.micOpSeq += 1;
    this.desiredMuted = true;
    if (!this.client) {
      this.isAudioPublished = false;
      this.clientRole = 'audience';
      return;
    }

    const pendingPublish = this.publishInFlight;
    if (pendingPublish) {
      try {
        await pendingPublish;
      } catch {
        // ignore publish error during teardown
      }
    }

    if (!this.isAudioPublished && !this.localAudioTrack && this.clientRole === 'audience') {
      return;
    }

    try {
      if (this.isAudioPublished && this.localAudioTrack) {
        await this.client.unpublish(this.localAudioTrack);
      }
    } catch (e) {
      console.error('[Agora] 取消发布音频轨道失败:', e);
    }

    try {
      if (this.localAudioTrack) {
        this.localAudioTrack.stop();
        this.localAudioTrack.close();
        this.localAudioTrack = null;
      }
    } catch (e) {
      console.error('[Agora] 关闭本地音频轨道失败:', e);
    }

    try {
      if (this.isJoined && this.client && this.clientRole !== 'audience') {
        await this.client.setClientRole('audience');
      }
    } catch {
      // ignore
    }

    this.clientRole = 'audience';
    this.isAudioPublished = false;
    this.desiredMuted = true;
  }

  async leaveChannel(): Promise<void> {
    this.lifecycleEpoch += 1;
    await this.unpublishMicrophone();

    if (this.client && (this.isJoined || this.client.connectionState !== 'DISCONNECTED')) {
      try {
        await this.client.leave();
      } catch (error) {
        console.error('[Agora] 离开频道时出错:', error);
      }
    }

    this.isJoined = false;
    this.isAudioPublished = false;
    this.clientRole = 'audience';
    this.desiredMuted = true;
    this.remoteAudioMuted = false;
    this.currentChannelName = null;
    this.joinInFlight = null;
    this.publishInFlight = null;
    this.remoteUsers.forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore
      }
    });
    this.remoteUsers.clear();
  }

  async setMute(muted: boolean): Promise<boolean> {
    this.desiredMuted = muted;
    if (!this.localAudioTrack) {
      return muted;
    }
    try {
      await this.localAudioTrack.setMuted(muted);
      return Boolean(this.localAudioTrack.muted) === muted;
    } catch (err) {
      console.error('[Agora] 设置静音状态出错:', err);
      return false;
    }
  }

  isMuted(): boolean {
    return this.localAudioTrack ? Boolean(this.localAudioTrack.muted) : true;
  }

  isLocalTrackEnded(): boolean {
    if (!this.localAudioTrack) return false;
    try {
      const mediaTrack = (
        this.localAudioTrack as unknown as {
          getMediaStreamTrack?: () => MediaStreamTrack | undefined;
        }
      ).getMediaStreamTrack?.();
      return Boolean(mediaTrack && mediaTrack.readyState === 'ended');
    } catch {
      return false;
    }
  }

  isPublishingAudio(): boolean {
    return Boolean(this.isAudioPublished && this.localAudioTrack && !this.isLocalTrackEnded());
  }

  getConnectionState(): string {
    return this.client?.connectionState || 'DISCONNECTED';
  }

  getRemoteUserCount(): number {
    return this.remoteUsers.size;
  }

  onUserJoined(callback: ((uid: number | string) => void) | null) {
    this.onUserJoinedCallback = callback;
  }

  onUserLeft(callback: ((uid: number | string) => void) | null) {
    this.onUserLeftCallback = callback;
  }

  onConnectionStateChange(
    callback: ((curState: string, revState: string, reason: string) => void) | null
  ) {
    this.onConnectionStateChangeCallback = callback;
  }

  onVolumeIndicator(callback: ((levels: Map<number | string, number>) => void) | null) {
    this.onVolumeIndicatorCallback = callback;
  }

  onAutoplayBlocked(callback: ((blocked: boolean) => void) | null) {
    this.onAutoplayBlockedCallback = callback;
  }

  onDevicesChanged(callback: ((devices: VoiceAudioDevice[]) => void) | null) {
    this.onDevicesChangedCallback = callback;
  }

  async destroy(): Promise<void> {
    this.lifecycleEpoch += 1;
    this.currentChannelName = null;
    this.isJoined = false;
    await this.leaveChannel();
    if (
      this.boundDeviceChangeHandler &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.removeEventListener
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.boundDeviceChangeHandler);
      this.boundDeviceChangeHandler = null;
    }
    if (this.client) {
      try {
        this.client.removeAllListeners();
      } catch {
        // ignore
      }
      this.client = null;
    }
    this.volumeIndicatorEnabled = false;
  }
}

export const agoraService = new AgoraService();
