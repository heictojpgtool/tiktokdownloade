const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const MAX_PORT_ATTEMPTS = 20;

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

app.use((req, res, next) => {
  res.setHeader('Cache-Control', req.path.startsWith('/api/') ? 'no-store' : 'public, max-age=300');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html']
}));

function isValidTikTokUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  return (
    host === 'tiktok.com' ||
    host.endsWith('.tiktok.com') ||
    host === 'douyin.com' ||
    host.endsWith('.douyin.com') ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com'
  );
}

function absoluteTikwmUrl(value) {
  if (!value) return '';
  return value.startsWith('http') ? value : `https://www.tikwm.com${value}`;
}

function isAllowedDownloadUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  return (
    host === 'tikwm.com' ||
    host.endsWith('.tikwm.com') ||
    host.includes('tiktokcdn') ||
    host.includes('tiktokv') ||
    host.includes('byteoversea') ||
    host.includes('ibytedtos') ||
    host.includes('muscdn') ||
    host.endsWith('.akamaized.net')
  );
}

function safeFileName(value, extension) {
  const base = String(value || 'tiktok-video')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 70) || 'tiktok-video';
  return `${base}.${extension}`;
}

app.post('/api/download', async (req, res) => {
  const url = String(req.body?.url || '').trim();

  if (!url || !isValidTikTokUrl(url)) {
    return res.status(422).json({
      ok: false,
      message: 'Please paste a valid TikTok video link.'
    });
  }

  const apiUrl = `https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(url)}`;

  try {
    const upstream = await fetch(apiUrl, {
      headers: {
        accept: 'application/json',
        'user-agent': 'Mozilla/5.0 TikTokDownloader/1.0'
      },
      signal: AbortSignal.timeout(25000)
    });

    if (!upstream.ok && upstream.status >= 500) {
      return res.status(502).json({
        ok: false,
        message: 'Video server is busy. Please try again in a few seconds.'
      });
    }

    const json = await upstream.json();
    if (!json || Number(json.code) !== 0 || !json.data) {
      return res.status(404).json({
        ok: false,
        message: json?.msg || 'Could not fetch this video. Public videos work best.'
      });
    }

    const data = json.data;
    const downloadCandidates = [
      { label: 'Download HD Without Watermark', url: absoluteTikwmUrl(data.hdplay), type: 'video' },
      { label: 'Download Without Watermark', url: absoluteTikwmUrl(data.play), type: 'video' },
      { label: 'Download With Watermark', url: absoluteTikwmUrl(data.wmplay), type: 'video' },
      { label: 'Download MP3 Audio', url: absoluteTikwmUrl(data.music), type: 'audio' }
    ];

    const downloads = downloadCandidates.filter((item) => item.url);
    const images = Array.isArray(data.images)
      ? data.images.map((image) => absoluteTikwmUrl(String(image))).filter(Boolean)
      : [];

    return res.json({
      ok: true,
      title: data.title || 'TikTok video',
      cover: absoluteTikwmUrl(data.cover || data.origin_cover),
      author: {
        name: data.author?.nickname || data.author?.unique_id || 'TikTok creator',
        avatar: absoluteTikwmUrl(data.author?.avatar)
      },
      downloads,
      images
    });
  } catch (error) {
    return res.status(502).json({
      ok: false,
      message: 'Could not connect to the video server. Please try again later.'
    });
  }
});

app.get('/api/file', async (req, res) => {
  const fileUrl = String(req.query.url || '').trim();
  const title = String(req.query.title || 'tiktok-video');
  const type = String(req.query.type || 'video');

  if (!fileUrl || !isAllowedDownloadUrl(fileUrl)) {
    return res.status(422).send('Invalid download URL.');
  }

  try {
    const upstream = await fetch(fileUrl, {
      headers: {
        'user-agent': 'Mozilla/5.0 TikTokDownloader/1.0',
        referer: 'https://www.tikwm.com/'
      },
      signal: AbortSignal.timeout(30000)
    });

    if (!upstream.ok || !upstream.body) {
      return res.status(502).send('Could not fetch file.');
    }

    const contentType = upstream.headers.get('content-type') || (type === 'audio' ? 'audio/mpeg' : 'video/mp4');
    const extension = type === 'audio' ? 'mp3' : contentType.includes('image') ? 'jpg' : 'mp4';
    const length = upstream.headers.get('content-length');

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(title, extension)}"`);
    res.setHeader('Cache-Control', 'no-store');
    if (length) {
      res.setHeader('Content-Length', length);
    }

    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) {
      return res.status(502).send('Download failed. Please try again.');
    }
    res.end();
    return;
  }
});

app.get('/download', async (req, res) => {
  req.url = `/api/file?${new URLSearchParams(req.query).toString()}`;
  app._router.handle(req, res);
});

app.get('/api/proxy-download', async (req, res) => {
  req.url = `/api/file?${new URLSearchParams(req.query).toString()}`;
  app._router.handle(req, res);
});

app.get('/api/file-check', (req, res) => {
  const fileUrl = String(req.query.url || '').trim();
  res.json({ ok: isAllowedDownloadUrl(fileUrl) });
});

app.get('/api/file-old', async (req, res) => {
  const fileUrl = String(req.query.url || '').trim();
  if (!fileUrl || !isAllowedDownloadUrl(fileUrl)) {
    return res.status(422).send('Invalid download URL.');
  }
  try {
    return res.redirect(302, `/api/file?${new URLSearchParams(req.query).toString()}`);
  } catch (error) {
    return res.status(502).send('Download failed. Please try again.');
  }
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send('User-agent: *\nAllow: /\n\nSitemap: https://tiktokdownloader.com.in/sitemap.xml\n');
});

app.get('/sitemap.xml', (req, res) => {
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://tiktokdownloader.com.in/</loc>
    <lastmod>2026-07-07</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`);
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

function listen(port, attemptsLeft = MAX_PORT_ATTEMPTS) {
  const server = app.listen(port, () => {
    console.log(`TikTok downloader running on http://localhost:${port}`);
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE' && attemptsLeft > 0) {
      const nextPort = port + 1;
      console.log(`Port ${port} is busy. Trying ${nextPort}...`);
      listen(nextPort, attemptsLeft - 1);
      return;
    }

    console.error(error);
    process.exit(1);
  });
}

listen(PORT);
