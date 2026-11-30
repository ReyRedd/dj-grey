'use strict';
function spotifyUrl(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.hostname !== 'open.spotify.com' || u.username || u.password || u.port) throw new Error('Invalid Spotify URL');
  const match = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|track|artist|show|episode)\/([a-zA-Z0-9]{22})\/?$/);
  if (!match) throw new Error('Use a public Spotify playlist, album, track, artist, show or episode link, not an account/profile link.');
  return { url: `https://open.spotify.com/${match[1]}/${match[2]}`, embed_url: `https://open.spotify.com/embed/${match[1]}/${match[2]}?theme=0` };
}
module.exports = function spotifyRoutes(app, { pool, authenticateAdmin, getSetting }) {
  app.put('/api/settings/spotify', authenticateAdmin, async (req, res) => {
    let parsed;
    try { parsed = spotifyUrl(req.body.url); } catch (_) { return res.status(400).json({ error: 'Paste a full public open.spotify.com playlist, album, track or artist link. Account/profile and shortened links are not supported.' }); }
    try {
      await pool.query("INSERT INTO platform_settings (key, value) VALUES ('spotify_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [parsed.url]);
      res.json({ success: true, ...parsed });
    } catch (_) { res.status(500).json({ error: 'Could not save Spotify settings.' }); }
  });
  app.get('/api/spotify/sync', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const configured = await getSetting('spotify_url', process.env.SPOTIFY_PLAYLIST_URL || '');
      if (!configured) return res.json({ success: true, configured: false, message: 'No Spotify content is configured. An administrator can save DJ Grey’s public content link here.' });
      const parsed = spotifyUrl(configured);
      // Reading the hub never inserts synthetic mixes or imports private account data.
      res.json({ success: true, configured: true, ...parsed });
    } catch (_) { res.status(400).json({ error: 'The configured Spotify link is invalid. Ask an administrator to replace it.' }); }
  });
};
