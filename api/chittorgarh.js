const ALLOWED_PREFIXES = ['/calendar/', '/ipo/', '/report/'];
const CHITTORGARH_ORIGIN = 'https://www.chittorgarh.com';
const UPSTREAM_TIMEOUT_MS = 12000;

/**
 * Vercel Serverless proxy for Chittorgarh IPO pages.
 * Follows 308/301 redirects server-side so relative redirects never hit the SPA index.html fallback.
 */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawPath = req.query?.path;
  const pathSegments = Array.isArray(rawPath) ? rawPath.join('/') : (rawPath || '');
  let targetPath = '/' + String(pathSegments).replace(/^\/+/, '');

  // Chittorgarh Next.js routes enforce trailing slashes via 308 redirects.
  if (targetPath !== '/' && !targetPath.endsWith('/') && !targetPath.includes('.')) {
    targetPath += '/';
  }

  if (!ALLOWED_PREFIXES.some((prefix) => targetPath.startsWith(prefix))) {
    res.status(400).json({ error: 'Invalid Chittorgarh path' });
    return;
  }

  const upstreamUrl = new URL(targetPath, CHITTORGARH_ORIGIN);
  if (req.query) {
    for (const [key, value] of Object.entries(req.query)) {
      if (key === 'path' || value === undefined) continue;
      if (Array.isArray(value)) {
        value.forEach((v) => upstreamUrl.searchParams.append(key, String(v)));
      } else {
        upstreamUrl.searchParams.set(key, String(value));
      }
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en-US;q=0.9,en;q=0.8',
      },
    });
    clearTimeout(timeoutId);

    const body = await upstreamRes.text();
    const contentType = upstreamRes.headers.get('content-type') || 'text/html; charset=utf-8';

    res.setHeader('Content-Type', contentType);
    if (upstreamRes.ok) {
      res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(upstreamRes.status).send(body);
  } catch (err) {
    clearTimeout(timeoutId);
    const isTimeout = err?.name === 'AbortError';
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout ? 'Upstream Chittorgarh request timed out' : 'Failed to reach Chittorgarh',
    });
  }
}
