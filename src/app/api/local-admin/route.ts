import { NextRequest, NextResponse } from 'next/server';
import dns from 'node:dns/promises';
import fs from 'fs/promises';
import net from 'node:net';
import path from 'path';

const DATA_FILE = path.join(process.cwd(), 'src/data/portfolio.json');
const MAX_PREVIEW_BYTES = 2 * 1024 * 1024;

function getMeta(html: string, attribute: string, value: string) {
  const tagPattern = new RegExp(`<meta[^>]*(?:${attribute}=["']${value}["'][^>]*content=["']([^"']*)["']|content=["']([^"']*)["'][^>]*${attribute}=["']${value}["'])[^>]*>`, 'i');
  const match = html.match(tagPattern);
  return match?.[1] || match?.[2] || '';
}

function isHttpUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

// Local screenshots (/images/...) or remote http(s) previews are allowed;
// javascript:/data: values would otherwise end up in an anchor href.
function isImageRef(value: unknown) {
  return typeof value === 'string' && value.length <= 2048 && (value.startsWith('/images/') || isHttpUrl(value));
}

function isBlockedAddress(address: string): boolean {
  const value = address.toLowerCase();
  if (value.startsWith('::ffff:')) {
    const rest = value.slice(7);
    if (net.isIPv4(rest)) return isBlockedAddress(rest);
    // Hex-encoded IPv4-mapped form, e.g. ::ffff:7f00:1 (127.0.0.1).
    const parts = rest.split(':');
    if (parts.length === 2) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return isBlockedAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
      }
    }
  }

  if (net.isIPv4(value)) {
    const [a, b] = value.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (net.isIPv6(value)) {
    return (
      value === '::1' || value === '::' ||
      value.startsWith('fc') || value.startsWith('fd') ||
      /^fe[89ab]/.test(value)
    );
  }

  return true;
}

// Reject loopback, link-local, and private-range targets before fetching so the
// dev-only preview endpoint can't be used to probe the local network or cloud
// metadata services (SSRF). DNS rebinding between this check and fetch is still
// theoretically possible, but this endpoint only runs in local development.
async function assertPublicHttpUrl(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are supported.');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(hostname)
    ? [{ address: hostname }]
    : await dns.lookup(hostname, { all: true, verbatim: true });

  if (!addresses.length || addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new Error('That address is not allowed.');
  }
}

// Follow redirects manually so every hop is re-validated; otherwise a public URL
// could redirect to 127.0.0.1 and bypass the initial check.
async function fetchWithRedirects(url: URL, maxRedirects = 3) {
  let current = url;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicHttpUrl(current);
    const response = await fetch(current, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GlenwebPortfolioBot/1.0)' },
      signal: AbortSignal.timeout(12000),
      redirect: 'manual',
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return response;
      await response.body?.cancel().catch(() => {});
      current = new URL(location, current);
      continue;
    }

    return response;
  }

  throw new Error('Too many redirects.');
}

// Cap how much of the remote page is read so a large or endless response can't
// exhaust memory in the dev server.
async function readTextCapped(response: Response, maxBytes: number) {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new Error('The remote page is too large to preview.');

  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('The remote page is too large to preview.');
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf-8');
}

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV !== 'development') {
    return NextResponse.json({ error: 'Forbidden in production' }, { status: 403 });
  }

  try {
    const body = await req.json();

    if (body.action === 'preview') {
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      let parsedUrl: URL;

      try {
        parsedUrl = new URL(url);
      } catch {
        return NextResponse.json({ error: 'Please provide a valid URL.' }, { status: 400 });
      }

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return NextResponse.json({ error: 'Only HTTP and HTTPS URLs are supported.' }, { status: 400 });
      }

      let response: Response;
      try {
        response = await fetchWithRedirects(parsedUrl);
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'That address is not allowed.' },
          { status: 400 },
        );
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        return NextResponse.json({ error: 'That page did not return HTML.' }, { status: 400 });
      }

      let html: string;
      try {
        html = await readTextCapped(response, MAX_PREVIEW_BYTES);
      } catch (error) {
        return NextResponse.json(
          { error: error instanceof Error ? error.message : 'The remote page could not be read.' },
          { status: 400 },
        );
      }

      const title = (getMeta(html, 'property', 'og:title') || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || parsedUrl.hostname).trim().slice(0, 200);
      const description = (getMeta(html, 'property', 'og:description') || getMeta(html, 'name', 'description') || 'Designed, deployed, and optimized by Glen Monteiro.').trim().slice(0, 1000);
      let image = getMeta(html, 'property', 'og:image');

      if (image) {
        image = new URL(image, parsedUrl).toString();
      } else {
        image = `https://api.microlink.io/?url=${encodeURIComponent(url)}&screenshot=true&meta=false&waitUntil=load&waitForTimeout=4000&embed=screenshot.url`;
      }

      return NextResponse.json({
        title: title.trim(),
        description: description.trim(),
        image,
        url,
      });
    }

    if (body.action === 'save') {
      if (!body.data || !Array.isArray(body.data.projects) || !Array.isArray(body.data.services) || !body.data.ui) {
        return NextResponse.json({ error: 'Invalid portfolio data. Profile, services, and projects are required.' }, { status: 400 });
      }

      const icons = new Set(['code', 'search', 'tag', 'cloud', 'workflow', 'commerce', 'sparkles']);
      const invalidService = body.data.services.some((service: Record<string, unknown>) => (
        !service || typeof service.id !== 'string' || typeof service.title !== 'string' ||
        typeof service.description !== 'string' || typeof service.tech !== 'string' ||
        typeof service.techLabel !== 'string' || !icons.has(String(service.icon)) ||
        !['available', 'coming-soon'].includes(String(service.status))
      ));
      if (invalidService) {
        return NextResponse.json({ error: 'A service has missing or invalid fields.' }, { status: 400 });
      }

      const invalidProject = body.data.projects.some((project: Record<string, unknown>) => (
        !project ||
        typeof project.id !== 'string' || project.id.length === 0 || project.id.length > 64 ||
        typeof project.title !== 'string' || project.title.length === 0 || project.title.length > 120 ||
        typeof project.description !== 'string' || project.description.length > 1000 ||
        typeof project.category !== 'string' || project.category.length > 80 ||
        !isHttpUrl(project.url) || !isImageRef(project.image)
      ));
      if (invalidProject) {
        return NextResponse.json({ error: 'A project has missing or invalid fields (URLs must be http/https).' }, { status: 400 });
      }

      const portrait = body.data.ui.portrait;
      if (portrait && (
        portrait.mode !== 'original' || typeof portrait.src !== 'string' ||
        !/^\/images\/glen-original-[a-f0-9]{16}\.(jpg|png|webp|avif)$/.test(portrait.src) ||
        !Number.isInteger(portrait.width) || !Number.isInteger(portrait.height) ||
        portrait.width < 1 || portrait.height < 1
      )) {
        return NextResponse.json({ error: 'Import the original portrait using the photo control before saving.' }, { status: 400 });
      }

      await fs.writeFile(DATA_FILE, JSON.stringify(body.data, null, 2), 'utf-8');
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
  } catch (error) {
    console.error('Local admin request failed:', error);
    return NextResponse.json({ error: 'The request could not be completed.' }, { status: 500 });
  }
}
