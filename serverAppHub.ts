import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { APP_INTEGRATION_CATALOG, ANDROID_KOTLIN_STARTER_FILES } from './src/data/appCatalog.ts';
import type { AutonomousSchedulerService } from './serverScheduler.ts';

interface AppTokenSession {
  spotify?: {
    accessToken: string;
    accountLabel: string;
    expiresAt: number;
  };
  discord?: {
    accessToken?: string;
    botToken?: string;
    accountLabel: string;
  };
  telegram?: {
    botToken: string;
    botUsername: string;
    accountLabel: string;
  };
  whatsappCloud?: {
    accessToken: string;
    phoneNumberId: string;
    accountLabel: string;
  };
  meta?: {
    accessToken: string;
    accountLabel: string;
  };
}

interface PendingOAuthState {
  sessionId: string;
  provider: 'spotify' | 'discord' | 'meta';
  appId: string;
  createdAt: number;
}

const sessionStore = new Map<string, AppTokenSession>();
const oauthStateStore = new Map<string, PendingOAuthState>();

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function getAppBaseUrl(req: Request): string {
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '127.0.0.1:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function ensureAppSession(req: Request, res: Response): { sid: string; session: AppTokenSession } {
  const cookies = parseCookies(req.headers.cookie);
  const headerSid = String(req.headers['x-jarvis-app-session'] || '').trim();
  let sid = cookies.jarvis_app_sid || headerSid;
  if (!sid || !/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) {
    sid = crypto.randomBytes(16).toString('hex');
  }
  if (!sessionStore.has(sid)) {
    sessionStore.set(sid, {});
  }
  const baseUrl = getAppBaseUrl(req);
  const isHttps = baseUrl.startsWith('https://');
  res.cookie('jarvis_app_sid', sid, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return { sid, session: sessionStore.get(sid)! };
}

function getOAuthCredentials(provider: 'spotify' | 'discord' | 'meta'): {
  configured: boolean;
  clientId: string;
  clientSecret: string;
} {
  if (provider === 'spotify') {
    const clientId = String(process.env.SPOTIFY_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.SPOTIFY_CLIENT_SECRET || '').trim();
    return { configured: Boolean(clientId && clientSecret), clientId, clientSecret };
  }
  if (provider === 'discord') {
    const clientId = String(process.env.DISCORD_CLIENT_ID || '').trim();
    const clientSecret = String(process.env.DISCORD_CLIENT_SECRET || '').trim();
    return { configured: Boolean(clientId && clientSecret), clientId, clientSecret };
  }
  const clientId = String(process.env.META_APP_ID || '').trim();
  const clientSecret = String(process.env.META_APP_SECRET || '').trim();
  return { configured: Boolean(clientId && clientSecret), clientId, clientSecret };
}

function renderPopupCallbackHtml(payload: {
  ok: boolean;
  appId: string;
  accountLabel?: string;
  error?: string;
}): string {
  const safeJson = JSON.stringify({
    type: payload.ok ? 'OAUTH_APP_SUCCESS' : 'OAUTH_APP_ERROR',
    appId: payload.appId,
    accountLabel: payload.accountLabel || '',
    error: payload.error || '',
  });
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>J.A.R.V.I.S. App Authorization</title></head>
<body style="background:#050914;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;">
  <div style="max-width:420px;padding:24px;border:1px solid rgba(255,255,255,0.12);border-radius:12px;background:#0b1220;text-align:center;">
    <h2 style="margin:0 0 8px;font-size:18px;">${
      payload.ok ? 'Authorization Complete' : 'Authorization Failed'
    }</h2>
    <p style="margin:0;font-size:13px;color:#94a3b8;">${
      payload.ok
        ? `Connected ${payload.appId}${payload.accountLabel ? ` (${payload.accountLabel})` : ''}. Closing window...`
        : payload.error || 'Unable to complete third-party sign-in.'
    }</p>
  </div>
  <script>
    (function() {
      var msg = ${safeJson};
      try {
        if (window.opener) {
          window.opener.postMessage(msg, '*');
        }
      } catch (e) {}
      setTimeout(function() { window.close(); }, 600);
    })();
  </script>
</body>
</html>`;
}

export function createAppHubRouter(scheduler: AutonomousSchedulerService): Router {
  const router = Router();

  // Prune stale OAuth states older than 15 minutes
  setInterval(() => {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [k, v] of oauthStateStore.entries()) {
      if (v.createdAt < cutoff) oauthStateStore.delete(k);
    }
  }, 5 * 60 * 1000).unref?.();

  router.get('/apps/catalog', (req: Request, res: Response) => {
    const baseUrl = getAppBaseUrl(req);
    const spotify = getOAuthCredentials('spotify');
    const discord = getOAuthCredentials('discord');
    const meta = getOAuthCredentials('meta');
    const youtubeApiConfigured = Boolean(String(process.env.YOUTUBE_API_KEY || '').trim());

    res.json({
      ok: true,
      appBaseUrl: baseUrl,
      catalog: APP_INTEGRATION_CATALOG,
      providerAvailability: {
        spotifyOAuth: spotify.configured,
        discordOAuth: discord.configured,
        metaOAuth: meta.configured,
        youtubeApi: youtubeApiConfigured,
        telegramBotApi: true,
        whatsappCloudApi: true,
        googleWorkspaceOAuth: true,
      },
      callbackUrls: {
        spotify: `${baseUrl}/api/apps/oauth/spotify/callback`,
        discord: `${baseUrl}/api/apps/oauth/discord/callback`,
        meta: `${baseUrl}/api/apps/oauth/meta/callback`,
      },
    });
  });

  router.get('/apps/sessions', (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    const sessions = {
      spotify: session.spotify ? { connected: true, accountLabel: session.spotify.accountLabel } : { connected: false },
      discord: session.discord
        ? {
            connected: true,
            accountLabel: session.discord.accountLabel,
            hasBotToken: Boolean(session.discord.botToken),
            botConnected: Boolean(session.discord.botToken),
          }
        : { connected: false },
      telegram: session.telegram
        ? {
            connected: true,
            accountLabel: session.telegram.accountLabel,
            botUsername: session.telegram.botUsername,
          }
        : { connected: false },
      whatsappCloud: session.whatsappCloud
        ? {
            connected: true,
            accountLabel: session.whatsappCloud.accountLabel,
            phoneNumberId: session.whatsappCloud.phoneNumberId,
          }
        : { connected: false },
      meta: session.meta ? { connected: true, accountLabel: session.meta.accountLabel } : { connected: false },
    };
    const oauthConfigured = {
      spotify: getOAuthCredentials('spotify').configured,
      discord: getOAuthCredentials('discord').configured,
      meta: getOAuthCredentials('meta').configured,
      youtubeApiKey: Boolean(String(process.env.YOUTUBE_API_KEY || '').trim()),
    };
    res.json({
      ok: true,
      sessions,
      activeSessions: sessions,
      oauthConfigured,
    });
  });

  router.get('/apps/oauth/:provider/url', (req: Request, res: Response) => {
    const rawProvider = String(req.params.provider || '').toLowerCase();
    if (rawProvider !== 'spotify' && rawProvider !== 'discord' && rawProvider !== 'meta') {
      res.status(400).json({ error: 'Unsupported OAuth provider.' });
      return;
    }
    const creds = getOAuthCredentials(rawProvider);
    if (!creds.configured) {
      res.status(400).json({
        configured: false,
        error: `${rawProvider.toUpperCase()} OAuth client credentials are not configured on this server yet. Use Desktop Companion launch, Bot token, or Android Intent mode in the meantime.`,
      });
      return;
    }

    const { sid } = ensureAppSession(req, res);
    const appId = String(req.query.appId || rawProvider).replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || rawProvider;
    const stateToken = crypto.randomBytes(20).toString('hex');
    oauthStateStore.set(stateToken, {
      sessionId: sid,
      provider: rawProvider,
      appId,
      createdAt: Date.now(),
    });

    const redirectUri = `${getAppBaseUrl(req)}/api/apps/oauth/${rawProvider}/callback`;
    let authUrl = '';
    if (rawProvider === 'spotify') {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        state: stateToken,
        scope: 'user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-email',
      });
      authUrl = `https://accounts.spotify.com/authorize?${params.toString()}`;
    } else if (rawProvider === 'discord') {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        state: stateToken,
        scope: 'identify guilds',
      });
      authUrl = `https://discord.com/api/oauth2/authorize?${params.toString()}`;
    } else {
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        state: stateToken,
        scope: 'public_profile',
        response_type: 'code',
      });
      authUrl = `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
    }

    res.json({ ok: true, configured: true, url: authUrl, redirectUri });
  });

  router.get('/apps/oauth/:provider/callback', async (req: Request, res: Response) => {
    const rawProvider = String(req.params.provider || '').toLowerCase();
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    const pending = oauthStateStore.get(state);
    oauthStateStore.delete(state);

    if (!pending || pending.provider !== rawProvider || !code) {
      res.status(400).send(
        renderPopupCallbackHtml({
          ok: false,
          appId: rawProvider,
          error: 'Invalid or expired OAuth state.',
        })
      );
      return;
    }

    const creds = getOAuthCredentials(pending.provider);
    if (!creds.configured) {
      res.status(400).send(
        renderPopupCallbackHtml({
          ok: false,
          appId: pending.appId,
          error: 'OAuth client credentials missing on server.',
        })
      );
      return;
    }

    const redirectUri = `${getAppBaseUrl(req)}/api/apps/oauth/${pending.provider}/callback`;
    const session = sessionStore.get(pending.sessionId) || {};
    sessionStore.set(pending.sessionId, session);

    try {
      if (pending.provider === 'spotify') {
        const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64')}`,
          },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
          }),
        });
        const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number; error_description?: string };
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || 'Spotify token exchange failed.');
        }
        const meRes = await fetch('https://api.spotify.com/v1/me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const meData = (await meRes.json().catch(() => ({}))) as { display_name?: string; email?: string };
        const accountLabel = meData.display_name || meData.email || 'Spotify Account';
        session.spotify = {
          accessToken: tokenData.access_token,
          accountLabel,
          expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
        };
        res.send(renderPopupCallbackHtml({ ok: true, appId: 'spotify', accountLabel }));
        return;
      }

      if (pending.provider === 'discord') {
        const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: creds.clientId,
            client_secret: creds.clientSecret,
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
          }),
        });
        const tokenData = (await tokenRes.json()) as { access_token?: string; error_description?: string };
        if (!tokenRes.ok || !tokenData.access_token) {
          throw new Error(tokenData.error_description || 'Discord token exchange failed.');
        }
        const meRes = await fetch('https://discord.com/api/v10/users/@me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const meData = (await meRes.json().catch(() => ({}))) as { username?: string; global_name?: string };
        const accountLabel = meData.global_name || meData.username || 'Discord User';
        session.discord = {
          ...(session.discord || {}),
          accessToken: tokenData.access_token,
          accountLabel,
        };
        res.send(renderPopupCallbackHtml({ ok: true, appId: 'discord', accountLabel }));
        return;
      }

      // Meta Graph API OAuth exchange
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        client_secret: creds.clientSecret,
        code,
      });
      const tokenRes = await fetch(`https://graph.facebook.com/v21.0/oauth/access_token?${params.toString()}`);
      const tokenData = (await tokenRes.json()) as { access_token?: string; error?: { message?: string } };
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error?.message || 'Meta OAuth exchange failed.');
      }
      const meRes = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(tokenData.access_token)}`
      );
      const meData = (await meRes.json().catch(() => ({}))) as { name?: string };
      const accountLabel = meData.name || 'Meta Account';
      session.meta = { accessToken: tokenData.access_token, accountLabel };
      res.send(renderPopupCallbackHtml({ ok: true, appId: pending.appId, accountLabel }));
    } catch (err) {
      res.status(400).send(
        renderPopupCallbackHtml({
          ok: false,
          appId: pending.appId,
          error: err instanceof Error ? err.message : 'OAuth verification failed.',
        })
      );
    }
  });

  // Official Telegram Bot API verification & messaging
  router.post('/apps/telegram/connect', async (req: Request, res: Response) => {
    const botToken = String((req.body as { botToken?: string })?.botToken || '').trim();
    if (!botToken || botToken.length < 15 || !botToken.includes(':')) {
      res.status(400).json({ error: 'Valid Telegram Bot token from @BotFather is required.' });
      return;
    }
    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`);
      const data = (await tgRes.json()) as {
        ok: boolean;
        description?: string;
        result?: { id?: number; username?: string; first_name?: string };
      };
      if (!tgRes.ok || !data.ok || !data.result) {
        res.status(400).json({ error: data.description || 'Telegram Bot token verification failed.' });
        return;
      }
      const { session } = ensureAppSession(req, res);
      const username = data.result.username ? `@${data.result.username}` : data.result.first_name || 'TelegramBot';
      session.telegram = {
        botToken,
        botUsername: username,
        accountLabel: username,
      };
      scheduler.addLog({
        command: 'app_connect:telegram',
        intent: 'app_hub_connect',
        source: 'app_hub',
        status: 'COMPLETED',
        detail: `Verified official Telegram Bot (${username}).`,
        verified: true,
      });
      res.json({ ok: true, accountLabel: username, botUsername: username });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Telegram API.' });
    }
  });

  router.get('/apps/telegram/updates', async (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    if (!session.telegram?.botToken) {
      res.status(400).json({ error: 'Telegram Bot is not connected in this session.' });
      return;
    }
    try {
      const tgRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(session.telegram.botToken)}/getUpdates?limit=15`
      );
      const data = (await tgRes.json()) as {
        ok: boolean;
        description?: string;
        result?: Array<{
          update_id: number;
          message?: {
            message_id: number;
            date: number;
            text?: string;
            chat?: { id: number; title?: string; username?: string; first_name?: string };
            from?: { first_name?: string; username?: string };
          };
        }>;
      };
      if (!tgRes.ok || !data.ok) {
        res.status(400).json({ error: data.description || 'Failed to read Telegram updates.' });
        return;
      }
      const items = (data.result || [])
        .filter((u) => u.message)
        .map((u) => ({
          updateId: u.update_id,
          chatId: String(u.message!.chat?.id || ''),
          sender:
            u.message!.from?.first_name ||
            u.message!.from?.username ||
            u.message!.chat?.title ||
            'Telegram User',
          text: u.message!.text || '[Non-text attachment]',
          receivedAt: new Date((u.message!.date || Date.now() / 1000) * 1000).toISOString(),
        }))
        .reverse();
      res.json({ ok: true, items });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Telegram updates error.' });
    }
  });

  router.post('/apps/telegram/send', async (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    if (!session.telegram?.botToken) {
      res.status(400).json({ error: 'Telegram Bot is not connected in this session.' });
      return;
    }
    const body = (req.body || {}) as { chatId?: string; text?: string; confirmed?: boolean };
    if (!body.confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required before sending Telegram messages.' });
      return;
    }
    const chatId = String(body.chatId || '').trim();
    const text = String(body.text || '').trim().slice(0, 2000);
    if (!chatId || !text) {
      res.status(400).json({ error: 'chatId and text are required.' });
      return;
    }
    try {
      const tgRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(session.telegram.botToken)}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text }),
        }
      );
      const data = (await tgRes.json()) as { ok: boolean; description?: string };
      if (!tgRes.ok || !data.ok) {
        res.status(400).json({ error: data.description || 'Telegram sendMessage failed.' });
        return;
      }
      scheduler.addLog({
        command: `telegram:send:${chatId}`,
        intent: 'app_send_message',
        source: 'app_hub',
        status: 'COMPLETED',
        detail: `Sent confirmed Telegram message to chat ${chatId}.`,
        verified: true,
      });
      res.json({ ok: true, message: 'Telegram message sent.' });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Telegram send failed.' });
    }
  });

  // Official Meta WhatsApp Cloud API (Business) verification & send
  router.post('/apps/whatsapp-cloud/connect', async (req: Request, res: Response) => {
    const body = (req.body || {}) as { phoneNumberId?: string; accessToken?: string };
    const phoneNumberId = String(body.phoneNumberId || '').replace(/[^0-9]/g, '').slice(0, 40);
    const accessToken = String(body.accessToken || '').trim();
    if (!phoneNumberId || !accessToken || accessToken.length < 20) {
      res.status(400).json({ error: 'Valid WhatsApp Cloud Phone Number ID and Access Token are required.' });
      return;
    }
    try {
      const metaRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const data = (await metaRes.json()) as {
        display_phone_number?: string;
        verified_name?: string;
        error?: { message?: string };
      };
      if (!metaRes.ok) {
        res.status(400).json({ error: data.error?.message || 'WhatsApp Cloud API verification failed.' });
        return;
      }
      const { session } = ensureAppSession(req, res);
      const accountLabel = `${data.verified_name || 'WhatsApp Business'} (${data.display_phone_number || phoneNumberId})`;
      session.whatsappCloud = { phoneNumberId, accessToken, accountLabel };
      res.json({ ok: true, accountLabel });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to reach Meta Graph API.' });
    }
  });

  router.post('/apps/whatsapp-cloud/send', async (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    if (!session.whatsappCloud) {
      res.status(400).json({ error: 'WhatsApp Business Cloud API is not connected in this session.' });
      return;
    }
    const body = (req.body || {}) as { to?: string; text?: string; confirmed?: boolean };
    if (!body.confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required before sending WhatsApp messages.' });
      return;
    }
    const to = String(body.to || '').replace(/[^0-9]/g, '').slice(0, 20);
    const text = String(body.text || '').trim().slice(0, 2000);
    if (!to || !text) {
      res.status(400).json({ error: 'Recipient phone number (with country code) and text are required.' });
      return;
    }
    try {
      const metaRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(session.whatsappCloud.phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.whatsappCloud.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { body: text },
          }),
        }
      );
      const data = (await metaRes.json()) as { error?: { message?: string } };
      if (!metaRes.ok) {
        res.status(400).json({ error: data.error?.message || 'WhatsApp send failed.' });
        return;
      }
      scheduler.addLog({
        command: `whatsapp:send:${to}`,
        intent: 'app_send_message',
        source: 'app_hub',
        status: 'COMPLETED',
        detail: `Sent confirmed WhatsApp Business Cloud message to ${to}.`,
        verified: true,
      });
      res.json({ ok: true, message: `WhatsApp message sent to ${to}.` });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'WhatsApp send error.' });
    }
  });

  // Discord optional Bot channel connect & summary
  router.post('/apps/discord/bot-connect', async (req: Request, res: Response) => {
    const botToken = String((req.body as { botToken?: string })?.botToken || '').trim();
    if (!botToken || botToken.length < 20) {
      res.status(400).json({ error: 'Valid Discord Bot token is required.' });
      return;
    }
    try {
      const dcRes = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bot ${botToken}` },
      });
      const data = (await dcRes.json()) as { username?: string; message?: string };
      if (!dcRes.ok || !data.username) {
        res.status(400).json({ error: data.message || 'Discord Bot verification failed.' });
        return;
      }
      const { session } = ensureAppSession(req, res);
      session.discord = {
        ...(session.discord || {}),
        botToken,
        accountLabel: session.discord?.accountLabel || `Bot: ${data.username}`,
      };
      res.json({ ok: true, accountLabel: session.discord.accountLabel });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Discord API unreachable.' });
    }
  });

  router.post('/apps/discord/send', async (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    if (!session.discord?.botToken) {
      res.status(400).json({ error: 'Discord Bot token is required for API message sending.' });
      return;
    }
    const body = (req.body || {}) as { channelId?: string; content?: string; confirmed?: boolean };
    if (!body.confirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required before sending Discord messages.' });
      return;
    }
    const channelId = String(body.channelId || '').replace(/[^0-9]/g, '').slice(0, 32);
    const content = String(body.content || '').trim().slice(0, 2000);
    if (!channelId || !content) {
      res.status(400).json({ error: 'channelId and message content are required.' });
      return;
    }
    try {
      const dcRes = await fetch(
        `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bot ${session.discord.botToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ content }),
        }
      );
      const data = (await dcRes.json()) as { id?: string; message?: string };
      if (!dcRes.ok) {
        res.status(400).json({ error: data.message || 'Discord send failed.' });
        return;
      }
      res.json({ ok: true, message: `Discord message sent to channel ${channelId}.` });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Discord send error.' });
    }
  });

  // Spotify Official Web API playback & search (returns fallbackToDesktop cleanly if OAuth inactive)
  router.post('/apps/spotify/action', async (req: Request, res: Response) => {
    const { session } = ensureAppSession(req, res);
    const body = (req.body || {}) as { action?: string; query?: string };
    const action = String(body.action || 'status').toLowerCase();

    if (!session.spotify?.accessToken) {
      res.json({
        ok: false,
        fallbackToDesktop: true,
        message: 'Spotify Web API OAuth not active; use Windows Desktop Companion or open.spotify.com fallback.',
      });
      return;
    }

    const token = session.spotify.accessToken;
    try {
      if (action === 'search' && body.query) {
        const qRes = await fetch(
          `https://api.spotify.com/v1/search?q=${encodeURIComponent(String(body.query).slice(0, 120))}&type=track&limit=5`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const qData = (await qRes.json()) as {
          tracks?: {
            items?: Array<{ name: string; uri: string; artists?: Array<{ name: string }>; external_urls?: { spotify?: string } }>;
          };
        };
        const tracks = (qData.tracks?.items || []).map((t) => ({
          name: t.name,
          artist: t.artists?.map((a) => a.name).join(', ') || 'Unknown',
          uri: t.uri,
          url: t.external_urls?.spotify || 'https://open.spotify.com',
        }));
        res.json({ ok: qRes.ok, tracks });
        return;
      }

      const method = action === 'play' || action === 'pause' ? 'PUT' : action === 'next' || action === 'previous' ? 'POST' : 'GET';
      const endpoint =
        action === 'play'
          ? 'https://api.spotify.com/v1/me/player/play'
          : action === 'pause'
          ? 'https://api.spotify.com/v1/me/player/pause'
          : action === 'next'
          ? 'https://api.spotify.com/v1/me/player/next'
          : action === 'previous'
          ? 'https://api.spotify.com/v1/me/player/previous'
          : 'https://api.spotify.com/v1/me/player/currently-playing';

      const spRes = await fetch(endpoint, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });
      if (spRes.status === 204 || spRes.ok) {
        const data = spRes.status === 204 ? null : await spRes.json().catch(() => null);
        res.json({ ok: true, action, data });
        return;
      }
      res.status(spRes.status).json({
        ok: false,
        fallbackToDesktop: true,
        error: 'No active Spotify Connect device detected or token expired.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        fallbackToDesktop: true,
        error: err instanceof Error ? err.message : 'Spotify API unreachable.',
      });
    }
  });

  // YouTube search (uses YouTube Data API v3 if key configured, otherwise deterministic URL fallback)
  router.post('/apps/youtube/search', async (req: Request, res: Response) => {
    const query = String((req.body as { query?: string })?.query || '').trim().slice(0, 140);
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    const apiKey = String(process.env.YOUTUBE_API_KEY || '').trim();
    if (!apiKey) {
      res.json({
        ok: true,
        mode: 'direct_url',
        searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
        items: [],
      });
      return;
    }
    try {
      const ytRes = await fetch(
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=5&q=${encodeURIComponent(query)}&key=${encodeURIComponent(apiKey)}`
      );
      const data = (await ytRes.json()) as {
        items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } }>;
      };
      const items = (data.items || [])
        .filter((i) => i.id?.videoId)
        .map((i) => ({
          videoId: i.id!.videoId!,
          title: i.snippet?.title || 'YouTube Video',
          channel: i.snippet?.channelTitle || 'YouTube',
          url: `https://www.youtube.com/watch?v=${i.id!.videoId!}`,
        }));
      res.json({
        ok: true,
        mode: 'youtube_data_v3',
        searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
        items,
      });
    } catch {
      res.json({
        ok: true,
        mode: 'direct_url',
        searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
        items: [],
      });
    }
  });

  router.post('/apps/disconnect/:appId', (req: Request, res: Response) => {
    const appId = String(req.params.appId || '').toLowerCase();
    const { session } = ensureAppSession(req, res);
    if (appId === 'spotify') delete session.spotify;
    if (appId === 'discord') delete session.discord;
    if (appId === 'telegram') delete session.telegram;
    if (appId === 'whatsapp') delete session.whatsappCloud;
    if (appId === 'instagram' || appId === 'facebook' || appId === 'messenger') {
      delete session.meta;
    }
    scheduler.addLog({
      command: `app_disconnect:${appId}`,
      intent: 'app_hub_disconnect',
      source: 'app_hub',
      status: 'COMPLETED',
      detail: `Cleared server session credentials for ${appId}.`,
      verified: true,
    });
    res.json({ ok: true, appId });
  });

  router.get('/apps/android/starter/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '').trim();
    const file = ANDROID_KOTLIN_STARTER_FILES[filename];
    if (!file) {
      res.status(404).json({ error: 'Unknown Android starter file.' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.content);
  });

  return router;
}
