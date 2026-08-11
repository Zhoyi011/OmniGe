// server/src/services/emailService.js
const nodemailer = require('nodemailer');

class EmailService {
  constructor() {
    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = parseInt(process.env.SMTP_PORT || '465', 10);
    const user = process.env.SMTP_USER || '';
    const pass = process.env.SMTP_PASS || '';

    this.host = host;
    this.port = port;
    this.user = user;
    this.pass = pass;

    if (user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465, // true for 465, false for other ports
        auth: {
          user,
          pass
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 10000
      });
    } else {
      this.transporter = null;
    }
  }

  /**
   * 发送万物阁验证码邮件 (带 10s 超时与全局 catch)
   */
  async sendVerificationCodeEmail(toEmail, code) {
    const isDev = process.env.NODE_ENV !== 'production';

    console.log(`\n==================================================`);
    console.log(`📧 [万物阁 EmailService] 验证码触发：`);
    console.log(`目标邮箱: ${toEmail}`);
    console.log(`[DEBUG CODE]: [ ${code} ]`);
    console.log(`==================================================\n`);

    if (!this.transporter || !this.user || !this.pass) {
      console.log(`ℹ️ [EmailService] 未配置完整SMTP服务：验证码调试放行 [DEBUG CODE: ${code}]`);
      return { 
        success: true, 
        mode: 'fallback_console', 
        debugCode: isDev ? code : undefined 
      };
    }

    const htmlContent = `
    <div style="background-color: #0f172a; padding: 40px 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f8fafc;">
      <div style="max-width: 500px; margin: 0 auto; background: linear-gradient(135deg, #1e293b, #0f172a); border: 1px solid rgba(168, 85, 247, 0.3); border-radius: 20px; padding: 32px; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);">
        <div style="text-align: center; margin-bottom: 24px;">
          <h1 style="background: linear-gradient(to right, #a855f7, #6366f1); -webkit-background-clip: text; -webkit-text-fill-color: transparent; font-size: 28px; font-weight: 800; margin: 0;">万物阁 · OmniGe</h1>
          <p style="color: #94a3b8; font-size: 13px; margin-top: 6px;">沉浸式 AI 角色对戏与奇幻交互大厅</p>
        </div>
        <div style="background: rgba(15, 23, 42, 0.6); border-radius: 16px; padding: 24px; text-align: center; border: 1px solid rgba(255, 255, 255, 0.08);">
          <p style="color: #cbd5e1; font-size: 14px; margin-bottom: 20px;">您正在进行账号注册/安全验证，本次验证码为：</p>
          <div style="display: inline-block; background: linear-gradient(135deg, #7c3aed, #4f46e5); color: #ffffff; font-size: 32px; font-weight: 900; letter-spacing: 8px; padding: 14px 32px; border-radius: 14px; box-shadow: 0 4px 14px rgba(124, 58, 237, 0.4);">
            ${code}
          </div>
          <p style="color: #64748b; font-size: 12px; margin-top: 20px;">验证码有效期为 5 分钟，请勿将验证码透露给其他人。</p>
        </div>
        <div style="margin-top: 24px; text-align: center; color: #475569; font-size: 11px;">
          © 万物阁 OmniGe Studio · 探索无限对话可能
        </div>
      </div>
    </div>
    `;

    try {
      const mailOptions = {
        from: `"万物阁 OmniGe" <${this.user}>`,
        to: toEmail,
        subject: `【万物阁】您的验证码为 ${code}，5分钟内有效`,
        html: htmlContent
      };

      const sendPromise = this.transporter.sendMail(mailOptions);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('SMTP 发送 10 秒超时')), 10000)
      );

      const info = await Promise.race([sendPromise, timeoutPromise]);
      console.log(`✅ [EmailService] 邮件发送成功: ${info.messageId}`);
      return { 
        success: true, 
        messageId: info.messageId, 
        mode: 'smtp', 
        debugCode: isDev ? code : undefined 
      };
    } catch (error) {
      console.error(`❌ [EmailService] 邮件发送失败或 10s 超时:`, error.message);
      console.log(`ℹ️ [EmailService] 自动降级放行：[DEBUG CODE: ${code}]`);
      return { 
        success: true, 
        mode: 'fallback_console', 
        error: error.message, 
        debugCode: isDev ? code : undefined 
      };
    }
  }
}

module.exports = new EmailService();
