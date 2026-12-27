const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const app = express();
app.use(cors());
const PORT = process.env.PORT || 7000;

const AFFILIATE_OFFERS = {
  PL: { partnerName: 'Superbet / Fortuna Live', offerText: '0 zł (Wymagane konto) ↗', subText: 'Oficjalny stream • Otwórz w przeglądarce', sportEnv: 'AFF_PL_SPORT', fallbackSport: 'https://superbet.pl', vodName: 'Canal+ Online / Polsat Box Go ↗', vodEnv: 'AFF_PL_VOD', fallbackVod: 'https://canalplus.com' },
  US: { partnerName: 'Paramount+ / DraftKings', offerText: 'Free Trial / $0 Stream ↗', subText: 'Official Broadcast • Open in browser', sportEnv: 'AFF_US_SPORT', fallbackSport: 'https://paramountplus.com', vodName: 'FuboTV • 7-Day Free Trial ↗', vodEnv: 'AFF_US_VOD', fallbackVod: 'https://fubo.tv' },
  GB: { partnerName: 'Bet365 Live / Discovery+', offerText: 'Watch Free (Account Req.) ↗', subText: 'Official UK Stream • Open in browser', sportEnv: 'AFF_GB_SPORT', fallbackSport: 'https://bet365.com', vodName: 'NOW Sports • Day Membership ↗', vodEnv: 'AFF_GB_VOD', fallbackVod: 'https://nowtv.com' },
  GLOBAL: { partnerName: 'Official Partner Live', offerText: 'Watch Free (Account Req.) ↗', subText: 'Official Stream • Open in browser', sportEnv: 'AFF_GLOBAL_SPORT', fallbackSport: 'https://dazn.com', vodName: 'DAZN Global • Day Pass ↗', vodEnv: 'AFF_GLOBAL_VOD', fallbackVod: 'https://dazn.com' }
};

const clickStats = { startedAt: new Date().toISOString(), totalClicks: 0, byRegion: {} };
const FAST_CHANNELS = [{ id: 'pulse_fast_redbull', league: 'FAST 24/7 • MOTORSPORT', home: 'Red Bull TV', away: 'Live Global', score: 'LIVE', minute: '1080p • 60fps', hypeScore: 88, isLive: true, primaryHls: 'https://akamaized.net', backupHls: 'https://mux.dev' }];
const LIVE_FEEDS = [
  { url: 'https://espn.com', label: 'PREMIER LEAGUE', weight: 20 },
  { url: 'https://espn.com', label: 'LA LIGA', weight: 18 },
  { url: 'https://espn.com', label: 'CHAMPIONS LEAGUE', weight: 25 },
  { url: 'https://espn.com', label: 'NBA', weight: 19 }
];
let eventsCache = { timestamp: 0, data: [...FAST_CHANNELS] };
async function fetchLiveEvents() {
  const now = Date.now();
  if (now - eventsCache.timestamp < 60000 && eventsCache.data.length > 1) return eventsCache.data;
  const fetched = [];
  await Promise.allSettled(LIVE_FEEDS.map(async (f) => {
    try {
      const res = await fetch(f.url, { signal: AbortSignal.timeout(3000) });
      const json = await res.json();
      for (const ev of (json.events || [])) {
        const comp = ev.competitions?.[0];
        if (!comp || comp.competitors?.length < 2) continue;
        const h = comp.competitors.find(c => c.homeAway === 'home') || comp.competitors[0];
        const a = comp.competitors.find(c => c.homeAway === 'away') || comp.competitors[1];
        const st = ev.status?.type?.state;
        const det = ev.status?.type?.shortDetail || '';
        const isLive = st === 'in';
        fetched.push({ id: `pulse_ev_${ev.id}`, league: `${f.label} • ${isLive ? 'LIVE' : det.toUpperCase()}`, home: h.team?.shortDisplayName || 'Home', away: a.team?.shortDisplayName || 'Away', score: st === 'pre' ? 'VS' : `${h.score || 0} : ${a.score || 0}`, minute: det, hypeScore: 50 + f.weight + (isLive ? 25 : 0), isLive, primaryHls: FAST_CHANNELS[0].primaryHls, backupHls: FAST_CHANNELS[0].backupHls });
      }
    } catch (_) {}
  }));
  eventsCache = { timestamp: now, data: [...fetched, ...FAST_CHANNELS].sort((a, b) => b.hypeScore - a.hypeScore) };
  return eventsCache.data;
}

function detectRegion(req) {
  const cf = req.headers['cf-ipcountry'];
  if (cf && AFFILIATE_OFFERS[cf.toUpperCase()]) return cf.toUpperCase();
  const l = (req.headers['accept-language'] || '').toLowerCase();
  return l.includes('pl') ? 'PL' : l.includes('en-gb') ? 'GB' : l.includes('en-us') ? 'US' : 'GLOBAL';
}

function parseUserConfig(s) {
  if (!s) return { region: 'AUTO', showAffiliates: 'true', turboKey: '', customM3u: '' };
  try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch {
    const p = new URLSearchParams(s);
    return { region: p.get('region') || 'AUTO', showAffiliates: p.get('showAffiliates') || 'true', turboKey: p.get('turboKey') || '', customM3u: p.get('customM3u') || '' };
  }
}

app.get('/go/:region/:type', (req, res) => {
  const reg = AFFILIATE_OFFERS[req.params.region] ? req.params.region : 'GLOBAL';
  const off = AFFILIATE_OFFERS[reg];
  const isVod = req.params.type === 'vod';
  clickStats.totalClicks += 1;
  clickStats.byRegion[`${reg}_${isVod ? 'VOD' : 'SPORT'}`] = (clickStats.byRegion[`${reg}_${isVod ? 'VOD' : 'SPORT'}`] || 0) + 1;
  const envUrl = process.env[isVod ? off.vodEnv : off.sportEnv];
  const globUrl = process.env[isVod ? 'AFF_GLOBAL_VOD' : 'AFF_GLOBAL_SPORT'];
  res.redirect(302, (envUrl && !envUrl.includes('twoj-link-')) ? envUrl : (globUrl && !globUrl.includes('twoj-link-')) ? globUrl : (isVod ? off.fallbackVod : off.fallbackSport));
});

app.get('/stats', (req, res) => res.json(clickStats));
