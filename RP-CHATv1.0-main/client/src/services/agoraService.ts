// @ts-ignore - 忽略类型声明问题
import AgoraRTC from 'agora-rtc-sdk-ng';

class AgoraService {
  private client: any = null;
  private localAudioTrack: any = null;
  private remoteUsers: Map<any, any> = new Map();
  private isJoined = false;
  private isAudioPublished = false;
  private onUserJoinedCallback: ((uid: any) => void) | null = null;
  private onUserLeftCallback: ((uid: any) => void) | null = null;
  private onConnectionStateChangeCallback: ((curState: string, revState: string, reason: string) => void) | null = null;

  async init(appId: string) {
    console.log('🎙️ 初始化 Agora Service...');
    
    if (!AgoraRTC) {
      console.error('AgoraRTC SDK 未加载');
      return;
    }
    
    AgoraRTC.setLogLevel(1); // 1 = info, 2 = warning, 3 = error
    
    // 如果已经有客户端，先销毁
    if (this.client) {
      this.destroy();
    }

    this.client = AgoraRTC.createClient({ 
      mode: 'live', 
      codec: 'vp8',
      role: 'audience' // 默认作为观众加入，听到声音但不发言
    });

    this.client.on('connection-state-change', (curState: string, revState: string, reason: string) => {
      console.log(`🔌 [Agora] 连接状态发生变化: 从 ${revState} 变为 ${curState}, 原因: ${reason}`);
      this.onConnectionStateChangeCallback?.(curState, revState, reason);
    });
    
    this.client.on('user-joined', async (user: any) => {
      console.log('👤 [Agora] 远程用户加入频道:', user.uid);
      this.onUserJoinedCallback?.(user.uid);
    });
    
    this.client.on('user-left', (user: any) => {
      console.log('👋 [Agora] 远程用户离开频道:', user.uid);
      this.remoteUsers.delete(user.uid);
      this.onUserLeftCallback?.(user.uid);
    });
    
    // 当其他主播开麦发布音频时
    this.client.on('user-published', async (user: any, mediaType: string) => {
      if (mediaType === 'audio') {
        try {
          console.log('📡 [Agora] 远程用户发布音频，开始订阅:', user.uid);
          await this.client?.subscribe(user, mediaType);
          const remoteAudioTrack = user.audioTrack;
          if (remoteAudioTrack) {
            this.remoteUsers.set(user.uid, remoteAudioTrack);
            remoteAudioTrack.play();
            console.log('🔊 [Agora] 成功播放远程用户音频:', user.uid);
          }
        } catch (err) {
          console.error('[Agora] 订阅音频轨道失败:', err);
        }
      }
    });

    this.client.on('user-unpublished', (user: any, mediaType: string) => {
      if (mediaType === 'audio') {
        console.log('🔇 [Agora] 远程用户取消发布音频:', user.uid);
        const track = this.remoteUsers.get(user.uid);
        if (track) {
          track.stop();
          this.remoteUsers.delete(user.uid);
        }
      }
    });
    
    console.log('✅ Agora Service 初始化完成');
  }

  // 1. 仅加入语音频道 (此时为观众模式，不申请/不占用麦克风权限)
  async joinChannel(appId: string, channelName: string, token: string | null, uid: number) {
    if (!this.client) {
      console.log('⚠️ [Agora] 客户端未初始化，尝试重新初始化...');
      await this.init(appId);
    }
    
    if (this.isJoined && this.client?.connectionState === 'CONNECTED') {
      console.log('🎙️ [Agora] 已经加入频道，跳过 join');
      return true;
    }

    if (this.client && this.client.connectionState !== 'DISCONNECTED') {
      try {
        console.log(`🔌 [Agora] 客户端处于非断开状态 (${this.client.connectionState})，先执行 leave...`);
        await this.client.leave();
      } catch (e) {
        console.warn('🔌 [Agora] 离开旧频道时异常:', e);
      }
      this.isJoined = false;
    }
    
    try {
      const numericUid = typeof uid === 'string' ? parseInt(uid, 10) : uid;
      console.log(`🎙️ [Agora] 正在加入频道: ${channelName}, 确认数字 UID: ${numericUid}`);
      
      // 设置角色为观众
      await this.client.setClientRole('audience');
      
      // 加入频道
      await this.client.join(appId, channelName, token, numericUid);
      this.isJoined = true;
      console.log('✅ [Agora] 成功作为观众加入语音频道:', channelName);
      return true;
    } catch (error: any) {
      console.error('[Agora] 加入频道失败:', error);
      this.isJoined = false;
      throw error;
    }
  }

  // 2. 上麦发言：申请麦克风权限并发布本地音频
  async publishMicrophone() {
    if (!this.client || !this.isJoined || this.client.connectionState !== 'CONNECTED') {
      console.warn('[Agora] 尚未加入频道，跳过发布麦克风');
      return false;
    }

    if (this.isAudioPublished) {
      console.log('[Agora] 麦克风已在发布中');
      return true;
    }

    try {
      console.log('🎙️ [Agora] 切换角色为 Host (主播)...');
      await this.client.setClientRole('host');

      console.log('🎙️ [Agora] 正在创建本地麦克风轨道...');
      this.localAudioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        encoderConfig: 'speech_standard',
      });

      console.log('🎙️ [Agora] 正在发布本地音频轨道...');
      await this.client.publish(this.localAudioTrack);
      this.isAudioPublished = true;
      console.log('✅ [Agora] 本地音频发布成功');
      return true;
    } catch (error) {
      console.error('[Agora] 创建/发布麦克风轨道失败:', error);
      // 失败了就把角色恢复成观众
      try { await this.client.setClientRole('audience'); } catch (e) {}
      return false;
    }
  }

  // 3. 下麦：取消发布本地音频并【彻底释放】麦克风，移除浏览器录音图标
  async unpublishMicrophone() {
    if (!this.client) return;

    try {
      if (this.isAudioPublished && this.localAudioTrack) {
        console.log('🎙️ [Agora] 正在取消发布音频轨道...');
        await this.client.unpublish(this.localAudioTrack);
      }
    } catch (e) {
      console.error('[Agora] 取消发布音频轨道失败:', e);
    }

    try {
      if (this.localAudioTrack) {
        console.log('🔌 [Agora] 正在关闭并释放本地音频轨道 (硬件占用释放)...');
        this.localAudioTrack.stop(); // 停止播放
        this.localAudioTrack.close(); // 彻底关闭
        this.localAudioTrack = null;
      }
    } catch (e) {
      console.error('[Agora] 关闭本地音频轨道失败:', e);
    }

    try {
      if (this.isJoined) {
        console.log('🎙️ [Agora] 切换角色为 Audience (观众)...');
        await this.client.setClientRole('audience');
      }
    } catch (e) {
      console.error('[Agora] 切换观众角色失败:', e);
    }

    this.isAudioPublished = false;
    console.log('✅ [Agora] 本地麦克风已彻底下麦和释放');
  }

  // 4. 彻底离开语音频道
  async leaveChannel() {
    console.log('🔌 [Agora] 离开语音频道中...');
    
    // 确保麦克风完全下麦并关闭
    await this.unpublishMicrophone();
    
    if (this.client && this.isJoined) {
      try {
        await this.client.leave();
        console.log('🔌 [Agora] 成功离开 Agora 频道');
      } catch (error) {
        console.error('[Agora] 离开频道时出错:', error);
      }
    }
    
    this.isJoined = false;
    this.remoteUsers.forEach((track) => {
      try { track.stop(); } catch (e) {}
    });
    this.remoteUsers.clear();
  }

  // 5. 静音/取消静音本地音频轨道 (使用 setMuted 是最快速、最标准的做法)
  async setMute(muted: boolean) {
    if (this.localAudioTrack) {
      try {
        console.log(`🎙️ [Agora] 本地麦克风设置为: ${muted ? '静音' : '开启'}`);
        await this.localAudioTrack.setMuted(muted);
        return true;
      } catch (err) {
        console.error('[Agora] 设置静音状态出错:', err);
        return false;
      }
    }
    return false;
  }

  isMuted(): boolean {
    return this.localAudioTrack ? this.localAudioTrack.muted : true;
  }

  getRemoteUserCount(): number {
    return this.remoteUsers.size;
  }

  onUserJoined(callback: (uid: any) => void) {
    this.onUserJoinedCallback = callback;
  }

  onUserLeft(callback: (uid: any) => void) {
    this.onUserLeftCallback = callback;
  }

  onConnectionStateChange(callback: (curState: string, revState: string, reason: string) => void) {
    this.onConnectionStateChangeCallback = callback;
  }

  destroy() {
    this.leaveChannel();
    if (this.client) {
      try { this.client.removeAllListeners(); } catch (e) {}
      this.client = null;
    }
  }
}

export const agoraService = new AgoraService();
