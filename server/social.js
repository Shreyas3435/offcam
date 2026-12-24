// Instagram, YouTube and Telegram, over their official APIs.
// Each platform has: connect(details), post(account, post, version, media), stats(account).
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export class SocialError extends Error { constructor(message, { unsure = false } = {}) { super(message); this.name = 'SocialError'; this.unsure = unsure; } }

/** `sends` marks the one request that makes something public: if its answer is lost we must not guess. */
async function call(url, { sends = false, name, ...init } = {}) {
  let res;
  try { res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(sends ? 600_000 : 60_000), ...init }); }
  catch { throw new SocialError(sends ? `${name} didn’t confirm. Check the app before trying again, or it may go out twice.` : `Couldn’t reach ${name}.`, { unsure: sends }); }
  const text = await res.text(); let body = {}; try { body = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok || body.ok === false) {
    const why = body.error?.error_user_msg || body.error?.message || body.description || body.error_description || `error ${res.status}`;
    throw new SocialError(`${name}: ${String(why).slice(0, 240)}`, { unsure: sends && res.status >= 500 });
  }
  return { body, res };
}

export function makeSocial({ env = process.env, hosts = {}, wait = sleep } = {}) {
  const H = { ig: `https://graph.instagram.com`, igVersion: env.INSTAGRAM_API_VERSION || 'v25.0', tg: 'https://api.telegram.org', yt: 'https://youtube.googleapis.com', token: 'https://oauth2.googleapis.com/token', consent: 'https://accounts.google.com/o/oauth2/v2/auth', ...hosts };
  const form = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

  const instagram = {
    name: 'Instagram', needs: 'public',
    async connect({ token }) {
      if (!token) throw new SocialError('Paste an Instagram access token.');
      const { body } = await call(`${H.ig}/${H.igVersion}/me?${form({ fields: 'user_id,username', access_token: token })}`, { name: 'Instagram' });
      return { token, id: String(body.user_id ?? body.id), label: `@${body.username}`, since: Date.now() };
    },
    /** Long-lived tokens last 60 days; renew weekly so they never run out. */
    async renew(account, now = Date.now()) {
      if (now - account.since < 7 * 86_400_000) return null;
      const { body } = await call(`${H.ig}/refresh_access_token?${form({ grant_type: 'ig_refresh_token', access_token: account.token })}`, { name: 'Instagram' });
      return { ...account, token: body.access_token, since: now };
    },
    async post(a, _post, version, media) {
      if (!media?.url) throw new SocialError('Instagram needs a photo or video it can reach on the web. Set PUBLIC_URL, or paste an https link to the file.');
      const go = (path, body, sends) => call(`${H.ig}/${H.igVersion}/${path}`, { method: 'POST', name: 'Instagram', sends, body: form({ ...body, access_token: a.token }) });
      const box = await go(`${a.id}/media`, media.video ? { media_type: 'REELS', video_url: media.url, caption: version.text } : { image_url: media.url, caption: version.text });
      for (let i = 0; ; i++) {
        const { body } = await call(`${H.ig}/${H.igVersion}/${box.body.id}?${form({ fields: 'status_code,status', access_token: a.token })}`, { name: 'Instagram' });
        if (body.status_code === 'FINISHED') break;
        if (['ERROR', 'EXPIRED'].includes(body.status_code)) throw new SocialError(`Instagram couldn’t use that file: ${String(body.status || body.status_code).slice(0, 200)}`);
        if (i >= 20) throw new SocialError('Instagram is taking too long to process the file. Try again later.');
        await wait(media.video ? 15_000 : 3_000);
      }
      const { body } = await go(`${a.id}/media_publish`, { creation_id: box.body.id }, true);
      const link = await call(`${H.ig}/${H.igVersion}/${body.id}?${form({ fields: 'permalink', access_token: a.token })}`, { name: 'Instagram' }).catch(() => null);
      return link?.body.permalink ?? 'https://www.instagram.com/';
    },
    async stats(a) {
      const [me, media] = await Promise.all([
        call(`${H.ig}/${H.igVersion}/me?${form({ fields: 'followers_count,media_count', access_token: a.token })}`, { name: 'Instagram' }),
        call(`${H.ig}/${H.igVersion}/me/media?${form({ fields: 'caption,permalink,timestamp,like_count,comments_count', limit: 6, access_token: a.token })}`, { name: 'Instagram' })]);
      return { followers: me.body.followers_count ?? 0, posts: me.body.media_count ?? 0,
        recent: (media.body.data ?? []).map((m) => ({ title: String(m.caption ?? 'No caption').split('\n')[0].slice(0, 80), url: m.permalink, at: m.timestamp, likes: m.like_count ?? 0, comments: m.comments_count ?? 0 })) };
    },
  };

  const youtube = {
    name: 'YouTube', needs: 'file', ready: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    consentUrl: (redirect, state) => `${H.consent}?${form({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code', access_type: 'offline', prompt: 'consent', state, scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly' })}`,
    async connect({ code, redirect }) {
      const { body } = await call(H.token, { method: 'POST', name: 'Google', body: form({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, grant_type: 'authorization_code' }) });
      if (!body.refresh_token) throw new SocialError('Google didn’t give lasting access. Remove Offcam from your Google account’s connections, then connect again.');
      const me = await call(`${H.yt}/youtube/v3/channels?part=snippet&mine=true`, { name: 'YouTube', headers: { authorization: `Bearer ${body.access_token}` } });
      const ch = me.body.items?.[0]; if (!ch) throw new SocialError('That Google account has no YouTube channel.');
      return { refresh: body.refresh_token, id: ch.id, label: ch.snippet.title };
    },
    async access(a) { const { body } = await call(H.token, { method: 'POST', name: 'Google', body: form({ refresh_token: a.refresh, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token' }) }); return body.access_token; },
    async post(a, post, version, media) {
      if (!media?.video || !media.path) throw new SocialError('YouTube needs a video file uploaded to Offcam.');
      const auth = `Bearer ${await youtube.access(a)}`;
      const meta = { snippet: { title: version.title || post.title.slice(0, 100), description: version.text.replace(/[<>]/g, '') }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }, ...(post.sponsored ? { paidProductPlacementDetails: { hasPaidProductPlacement: true } } : {}) };
      const open = await call(`${H.yt}/upload/youtube/v3/videos?uploadType=resumable&part=${Object.keys(meta).join(',')}`, { method: 'POST', name: 'YouTube', headers: { authorization: auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': media.type, 'x-upload-content-length': String(media.size) }, body: JSON.stringify(meta) });
      const to = open.res.headers.get('location'); if (!to) throw new SocialError('YouTube didn’t accept the upload.');
      if (new URL(to).protocol !== 'https:' && !hosts.yt) throw new SocialError('YouTube gave an unsafe upload address.');
      const { body } = await call(to, { method: 'PUT', name: 'YouTube', sends: true, headers: { authorization: auth, 'content-type': media.type, 'content-length': String(media.size) }, body: Readable.toWeb(createReadStream(media.path)), duplex: 'half', redirect: 'manual' });
      return `https://youtu.be/${body.id}`;
    },
    async stats(a) {
      const headers = { authorization: `Bearer ${await youtube.access(a)}` }, get = (p) => call(`${H.yt}/youtube/v3/${p}`, { name: 'YouTube', headers }).then((r) => r.body);
      const ch = (await get('channels?part=statistics,contentDetails&mine=true')).items?.[0]; if (!ch) throw new SocialError('YouTube: no channel found.');
      const list = await get(`playlistItems?part=contentDetails&maxResults=6&playlistId=${encodeURIComponent(ch.contentDetails.relatedPlaylists.uploads)}`).catch(() => ({ items: [] }));
      const ids = (list.items ?? []).map((i) => i.contentDetails.videoId).join(',');
      const vids = ids ? await get(`videos?part=snippet,statistics&id=${ids}`) : { items: [] };
      return { followers: Number(ch.statistics.subscriberCount ?? 0), posts: Number(ch.statistics.videoCount ?? 0),
        recent: (vids.items ?? []).map((v) => ({ title: v.snippet.title, url: `https://youtu.be/${v.id}`, at: v.snippet.publishedAt, views: Number(v.statistics.viewCount ?? 0), likes: Number(v.statistics.likeCount ?? 0), comments: Number(v.statistics.commentCount ?? 0) })) };
    },
  };

  const telegram = {
    name: 'Telegram', needs: 'none',
    async connect({ token, chat }) {
      if (!/^\d+:[\w-]{20,}$/.test(token ?? '')) throw new SocialError('That doesn’t look like a bot token from @BotFather.');
      const id = String(chat ?? '').trim(); if (!id) throw new SocialError('Add the channel, for example @mychannel.');
      const { body } = await call(`${H.tg}/bot${token}/getChat?${form({ chat_id: id })}`, { name: 'Telegram' });
      return { token, id: String(body.result.id), label: body.result.username ? `@${body.result.username}` : body.result.title, username: body.result.username ?? '' };
    },
    async post(a, _post, version, media) {
      const useFile = media?.path && media.size < 49e6, method = useFile || media?.url ? (media.video ? 'sendVideo' : 'sendPhoto') : 'sendMessage';
      let body;
      if (useFile) { const { openAsBlob } = await import('node:fs'); body = new FormData(); body.set('chat_id', a.id); body.set('caption', version.text); body.set(media.video ? 'video' : 'photo', await openAsBlob(media.path, { type: media.type }), media.video ? 'video.mp4' : 'photo.jpg'); }
      else body = form(method === 'sendMessage' ? { chat_id: a.id, text: version.text } : { chat_id: a.id, caption: version.text, [media.video ? 'video' : 'photo']: media.url });
      const r = await call(`${H.tg}/bot${a.token}/${method}`, { method: 'POST', name: 'Telegram', sends: true, body });
      return a.username ? `https://t.me/${a.username}/${r.body.result.message_id}` : 'https://web.telegram.org/';
    },
    async stats(a) { const { body } = await call(`${H.tg}/bot${a.token}/getChatMemberCount?${form({ chat_id: a.id })}`, { name: 'Telegram' }); return { followers: body.result, posts: null, recent: [] }; },
  };
  return { instagram, youtube, shorts: { ...youtube, name: 'YouTube Shorts', same: 'youtube' }, telegram };
}
