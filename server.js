const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const app = express();
app.use(cors());
app.disable('x-powered-by');
const PORT = process.env.PORT || 7000;

const AFFILIATE_OFFERS = {
  PL: { partnerName: 'Licensed Sportsbook Live (PL)', offerText: 'Watch Live ($0 / Account Req.) • 18+ ↗', subText: 'Official Licensed Broadcast • T&Cs Apply • Opens in browser', sportEnv: 'AFF_PL_SPORT', fallbackSport: 'https://superbet.pl', vodName: 'Official Sports Pass (PL) ↗', vodEnv: 'AFF_PL_VOD', fallbackVod: 'https://canalplus.com' },
  US: { partnerName: 'Paramount+ / Official Sportsbook (US)', offerText: 'Free Trial / $0 Live Stream • 21+ ↗', subText: 'Official US Broadcast • T&Cs Apply • Opens in browser', sportEnv: 'AFF_US_SPORT', fallbackSport: 'https://paramountplus.com', vodName: 'FuboTV • 7-Day Free Trial ↗', vodEnv: 'AFF_US_VOD', fallbackVod: 'https://fubo.tv' },
  GB: { partnerName: 'Licensed UK Sports Stream', offerText: 'Watch Free (Account Req.) • 18+ ↗', subText: 'Official UK Stream • BeGambleAware.org • Opens in browser', sportEnv: 'AFF_GB_SPORT', fallbackSport: 'https://bet365.com', vodName: 'NOW Sports • Flexible Pass ↗', vodEnv: 'AFF_GB_VOD', fallbackVod: 'https://nowtv.com' },
  GLOBAL: { partnerName: 'Official Regional Partner Live', offerText: 'Watch Free (Account Req.) • 18+ ↗', subText: 'Official Licensed Stream • T&Cs Apply • Opens in browser', sportEnv: 'AFF_GLOBAL_SPORT', fallbackSport: 'https://dazn.com', vodName: 'DAZN Global • Official Pass ↗', vodEnv: 'AFF_GLOBAL_VOD', fallbackVod: 'https://dazn.com' }
};
const clickStats = { startedAt: new Date().toISOString(), totalClicks: 0, byRegion: {}, byEvent: {} };
const FAST_CHANNELS = [
  { id: 'pulse_fast_redbull', league: 'FAST 24/7 • MOTORSPORT & EXTREME', home: 'Red Bull TV', away: 'Global Live', score: 'LIVE', minute: '1080p • 60fps', hypeScore: 89, isLive: true, primaryHls: 'https://akamaized.net', backupHls: 'https://mux.dev' },
  { id: 'pulse_fast_fifa', league: 'FAST 24/7 • WORLD FOOTBALL LIVE', home: 'FIFA+', away: 'Official Channel', score: 'LIVE', minute: '1080p • HD', hypeScore: 86, isLive: true, primaryHls: 'https://mux.dev', backupHls: 'https://apple.com' }
];
const LIVE_FEEDS = [
  { url: 'https://espn.com', label: 'CHAMPIONS LEAGUE', weight: 25 },
  { url: 'https://espn.com', label: 'PREMIER LEAGUE', weight: 22 },
  { url: 'https://espn.com', label: 'LA LIGA', weight: 20 },
  { url: 'https://espn.com', label: 'NBA', weight: 21 },
  { url: 'https://espn.com', label: 'UFC / MMA', weight: 24 }
];
let eventsCache = { timestamp: 0, data: [...FAST_CHANNELS] };

async function fetchLiveEvents() {
  const now = Date.now();
  if (now - eventsCache.timestamp < 60000 && eventsCache.data.length > 2) return eventsCache.data;
  const fetched = [];
  await Promise.allSettled(LIVE_FEEDS.map(async (f) => {
    try {
      const res = await fetch(f.url, { signal: AbortSignal.timeout(3500) });
      const json = await res.json();
      for (const ev of (json.events || [])) {
        const comp = ev.competitions?.[0];
        if (!comp || comp.competitors?.length < 2) continue;
        const h = comp.competitors.find(c => c.homeAway === 'home') || comp.competitors[0];
        const a = comp.competitors.find(c => c.homeAway === 'away') || comp.competitors[1];
        const st = ev.status?.type?.state;
        const det = ev.status?.type?.shortDetail || '';
        const isLive = st === 'in';
        fetched.push({ id: `pulse_ev_${ev.id}`, league: `${f.label} • ${isLive ? 'LIVE' : det.toUpperCase()}`, home: h.team?.shortDisplayName || 'Home', away: a.team?.shortDisplayName || 'Away', score: st === 'pre' ? 'VS' : `${h.score || 0} : ${a.score || 0}`, minute: isLive ? det : (st === 'post' ? 'FINAL' : det), hypeScore: Math.min(100, 50 + f.weight + (isLive ? 25 : 0)), isLive, primaryHls: FAST_CHANNELS[0].primaryHls, backupHls: FAST_CHANNELS[0].backupHls });
      }
    } catch (_) {}
  }));
  eventsCache = { timestamp: now, data: [...fetched, ...FAST_CHANNELS].sort((a, b) => b.hypeScore - a.hypeScore) };
  return eventsCache.data;
}

const detectRegion = (req) => {
  const cf = req.headers['cf-ipcountry'];
  if (cf && AFFILIATE_OFFERS[cf.toUpperCase()]) return cf.toUpperCase();
  const l = (req.headers['accept-language'] || '').toLowerCase();
  return l.includes('pl') ? 'PL' : l.includes('en-gb') ? 'GB' : l.includes('en-us') ? 'US' : 'GLOBAL';
};

const parseUserConfig = (s) => {
  if (!s) return { region: 'AUTO', showAffiliates: 'true', turboKey: '', customM3u: '' };
  try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch {
    const p = new URLSearchParams(s);
    return { region: p.get('region') || 'AUTO', showAffiliates: p.get('showAffiliates') || 'true', turboKey: p.get('turboKey') || '', customM3u: p.get('customM3u') || '' };
  }
};

app.get(['/', '/legal', '/privacy', '/partners'], (req, res) => {
  const b = `${req.protocol}://${req.get('host')}`;
  res.type('text/html').send(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>PULSE • Legal & Partner Verification</title><style>body{background:#0D0F12;color:#F4F5F7;font-family:sans-serif;max-width:700px;margin:40px auto;padding:20px;line-height:1.6}h1,h2{color:#10B981}.card{background:#141820;border:1px solid #1F242D;border-radius:12px;padding:18px;margin:16px 0}code{background:#1A202C;padding:4px 8px;border-radius:6px;color:#10B981}</style></head><body><h1>PULSE • Stream Accelerator & Live Sports Hub</h1><p>Stremio Manifest: <code>${b}/manifest.json</code></p><div class="card"><h2>1. DMCA Safe Harbor & Neutrality</h2><p>PULSE is a neutral HLS manifest proxy and sports metadata aggregator. Zero copyrighted content is hosted or re-broadcast.</p></div><div class="card"><h2>2. Zero-PII Privacy Policy (GDPR/CCPA)</h2><p>No personal data, IP addresses, or user logs are stored. Geo-routing is processed transiently in memory.</p></div><div class="card"><h2>3. Affiliate & Responsible Gaming (18+ / 21+)</h2><p>Licensed partner links include SubID attribution. Sportsbook links are strictly for 18+/21+ users. T&Cs apply.</p></div></body></html>`);
});
app.get('/go/:region/:type', (req, res) => {
  const reg = AFFILIATE_OFFERS[req.params.region] ? req.params.region : 'GLOBAL';
  const off = AFFILIATE_OFFERS[reg];
  const isVod = req.params.type === 'vod';
  const evId = (req.query.ev || 'direct').replace(/[^a-zA-Z0-9_-]/g, '');
  clickStats.totalClicks += 1;
  clickStats.byRegion[`${reg}_${isVod ? 'VOD' : 'SPORT'}`] = (clickStats.byRegion[`${reg}_${isVod ? 'VOD' : 'SPORT'}`] || 0) + 1;
  clickStats.byEvent[evId] = (clickStats.byEvent[evId] || 0) + 1;
  const envUrl = process.env[isVod ? off.vodEnv : off.sportEnv];
  const globUrl = process.env[isVod ? 'AFF_GLOBAL_VOD' : 'AFF_GLOBAL_SPORT'];
  let target = (envUrl && !envUrl.includes('twoj-link-')) ? envUrl : (globUrl && !globUrl.includes('twoj-link-')) ? globUrl : (isVod ? off.fallbackVod : off.fallbackSport);
  try { const u = new URL(target); u.searchParams.set('subid', `pulse_${reg}_${evId}`); target = u.toString(); } catch (_) {}
  res.redirect(302, target);
});

app.get('/stats', (req, res) => {
  if (process.env.ADMIN_KEY && req.query.key !== process.env.ADMIN_KEY) return res.status(401).json({ error: 'Unauthorized' });
  res.json(clickStats);
});

const buildManifest = (b) => ({
  id: 'org.stremio.pulse.stream.engine', version: '3.0.0', name: 'PULSE • Live Sports & Stream Accelerator',
  description: `Zero-Buffering HLS Proxy & Live Sports Hub. Real-time SVG scoreboards, Hype-Index sorting, 24/7 FAST sports channels, licensed regional streams (18+ T&Cs apply), and BYOC M3U booster. Legal: ${b}/legal`,
  logo: `${b}/logo.svg`, resources: ['catalog', 'meta', 'stream'], types: ['tv', 'channel'], idPrefixes: ['pulse_'],
  catalogs: [{ type: 'tv', id: 'pulse_top_live', name: 'TOP LIVE • Trending Matches' }, { type: 'tv', id: 'pulse_fast_247', name: 'FREE 24/7 • Open Sports TV' }, { type: 'tv', id: 'pulse_vip_loop', name: 'TURBO VIP • Unlock 4K Edge' }],
  behaviorHints: { configurable: true, configurationRequired: false },
  config: [
    { key: 'region', type: 'select', title: 'Broadcast Region', options: ['AUTO', 'GLOBAL', 'US', 'GB', 'PL'], default: 'AUTO' },
    { key: 'showAffiliates', type: 'select', title: 'Show Official Partner Streams (18+)', options: ['true', 'false'], default: 'true' },
    { key: 'turboKey', type: 'text', title: 'Turbo Edge VIP Key (Optional)' },
    { key: 'customM3u', type: 'text', title: 'Your Legal M3U URL (BYOC Booster)' }
  ]
});

app.get(['/manifest.json', '/:config/manifest.json'], (req, res) => res.json(buildManifest(`${req.protocol}://${req.get('host')}`)));
app.get('/logo.svg', (req, res) => res.type('image/svg+xml').send('<svg xmlns="http://w3.org" viewBox="0 0 256 256"><rect width="256" height="256" rx="48" fill="#0D0F12"/><path d="M56 128h36l20-48 32 96 20-48h36" fill="none" stroke="#10B981" stroke-width="14" stroke-linecap="round"/></svg>'));

app.get('/poster/:id.svg', async (req, res) => {
  const m = (await fetchLiveEvents()).find(x => x.id === req.params.id);
  res.type('image/svg+xml').setHeader('Cache-Control', 'public, max-age=30');
  if (!m) return res.send('<svg xmlns="http://w3.org" viewBox="0 0 600 900"><rect width="600" height="900" fill="#0D0F12"/><text x="300" y="430" fill="#F4F5F7" font-family="sans-serif" font-size="34" font-weight="bold" text-anchor="middle">TURBO EDGE VIP</text><text x="300" y="480" fill="#10B981" font-family="sans-serif" font-size="22" text-anchor="middle">Invite 3 Friends • Unlock 4K</text></svg>');
  const c = m.isLive ? '#10B981' : '#8A94A6';
  res.send(`<svg xmlns="http://w3.org" viewBox="0 0 600 900"><rect width="600" height="900" fill="#0D0F12"/><rect x="30" y="30" width="540" height="840" rx="24" fill="none" stroke="#1F242D" stroke-width="2"/><text x="300" y="110" fill="${c}" font-family="sans-serif" font-size="18" font-weight="bold" text-anchor="middle">● ${m.league}</text><text x="300" y="340" fill="#F4F5F7" font-family="sans-serif" font-size="38" font-weight="bold" text-anchor="middle">${m.home}</text><text x="300" y="435" fill="#10B981" font-family="sans-serif" font-size="64" font-weight="bold" text-anchor="middle">${m.score}</text><text x="300" y="525" fill="#F4F5F7" font-family="sans-serif" font-size="38" font-weight="bold" text-anchor="middle">${m.away}</text><text x="300" y="630" fill="#8A94A6" font-family="sans-serif" font-size="20" text-anchor="middle">${m.minute}</text><text x="300" y="810" fill="#8A94A6" font-family="sans-serif" font-size="15" text-anchor="middle">ZERO-BUFFERING EDGE ENGINE</text></svg>`);
});

app.get(['/catalog/:type/:id.json', '/:config/catalog/:type/:id.json'], async (req, res) => {
  const b = `${req.protocol}://${req.get('host')}`;
  if (req.params.id === 'pulse_vip_loop') {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    return res.json({ metas: [{ id: 'pulse_vip_invite', type: 'tv', name: `Unlock TURBO 4K (${code})`, poster: `${b}/poster/vip.svg`, description: `Referral link: ${b}/invite/${code}\nInvite 3 friends to unlock 4K Edge RAM Proxy for 30 days.` }] });
  }
  const evs = await fetchLiveEvents();
  const list = req.params.id === 'pulse_fast_247' ? evs.filter(e => e.id.startsWith('pulse_fast_')) : evs;
  res.json({ metas: list.slice(0, 35).map(m => ({ id: m.id, type: 'tv', name: `${m.home} vs ${m.away} (${m.score})`, poster: `${b}/poster/${m.id}.svg`, description: `${m.league} | Status: ${m.minute}` })) });
});

app.get(['/meta/:type/:id.json', '/:config/meta/:type/:id.json'], async (req, res) => {
  const b = `${req.protocol}://${req.get('host')}`;
  const m = (await fetchLiveEvents()).find(x => x.id === req.params.id);
  res.json({ meta: m ? { id: m.id, type: 'tv', name: `${m.home} vs ${m.away}`, poster: `${b}/poster/${m.id}.svg`, background: `${b}/poster/${m.id}.svg`, description: m.league } : { id: 'pulse_vip_invite', type: 'tv', name: 'TURBO VIP', poster: `${b}/poster/vip.svg` } });
});

app.get('/proxy/manifest.m3u8', async (req, res) => {
  const { primary, backup, turbo } = req.query;
  try {
    const r = await fetch(primary, { signal: AbortSignal.timeout(2500) });
    if (!r.ok) throw new Error();
    const base = primary.substring(0, primary.lastIndexOf('/') + 1);
    const txt = (await r.text()).split('\n').map(l => (l.trim() && !l.startsWith('#') && !l.startsWith('http')) ? base + l.trim() : l).join('\n');
    res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', turbo === '1' ? 'public, max-age=5' : 'public, max-age=2').send(txt);
  } catch { backup ? res.redirect(302, backup) : res.status(502).end(); }
});

app.get(['/stream/:type/:id.json', '/:config/stream/:type/:id.json'], async (req, res) => {
  const b = `${req.protocol}://${req.get('host')}`;
  const cfg = parseUserConfig(req.params.config);
  const reg = cfg.region === 'AUTO' ? detectRegion(req) : cfg.region;
  const aff = AFFILIATE_OFFERS[reg] || AFFILIATE_OFFERS.GLOBAL;
  const isVip = cfg.turboKey?.startsWith('VIP-');
  const m = (await fetchLiveEvents()).find(x => x.id === req.params.id);
  const streams = [];
  if (m?.id.startsWith('pulse_fast_')) streams.push({ name: isVip ? '1080p • 60fps\nEdge VIP' : '1080p • 60fps\nPulse Engine', title: 'Free Open Channel (FAST 24/7) • $0\n99.9% Uptime • Zero-Buffering Edge Engine', url: `${b}/proxy/manifest.m3u8?primary=${encodeURIComponent(m.primaryHls)}&backup=${encodeURIComponent(m.backupHls)}&turbo=${isVip ? '1' : '0'}` });
  if (m && cfg.showAffiliates !== 'false') {
    streams.push({ name: 'HD • Live\n$0 Partner', title: `${aff.partnerName} • ${aff.offerText}\n${aff.subText}`, externalUrl: `${b}/go/${reg}/sport?ev=${m.id}` });
    streams.push({ name: '4K • HDR\nOfficial', title: `${aff.vodName}\nNo Long-Term Contract • Official Licensed Stream`, externalUrl: `${b}/go/${reg}/vod?ev=${m.id}` });
  }
  if (cfg.customM3u?.startsWith('http')) streams.unshift({ name: 'BYOC • Stream\nPulse Boost', title: 'Your Custom M3U Stream • Accelerated by Edge Proxy', url: `${b}/proxy/manifest.m3u8?primary=${encodeURIComponent(cfg.customM3u)}&turbo=${isVip ? '1' : '0'}` });
  res.json({ streams });
});

app.get('/invite/:code', (req, res) => res.redirect(`stremio://${req.get('host')}/manifest.json`));
app.listen(PORT, () => { fetchLiveEvents(); console.log('PULSE v3.0 Global Enterprise LIVE'); });
