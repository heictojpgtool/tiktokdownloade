# TikTok Downloader Node.js

Working Node.js/Express TikTok downloader for `tiktokdownloader.com.in`.

## Run locally

```bash
npm install
npm start
```

Open:

```text
http://localhost:3000
```

## Deploy

Upload this folder to a Node.js hosting panel such as cPanel Node.js App, VPS, Render, Railway, or similar.

Use:

```bash
npm install --production
npm start
```

Default port is `3000`. On hosting, set `PORT` if your provider requires a specific port.

## Files

- `server.js` - Express server and `/api/download` backend.
- `public/index.html` - Homepage and downloader UI.
- `package.json` - Node app metadata and scripts.

This project is not affiliated with TikTok, Douyin, ByteDance, or any related company.
