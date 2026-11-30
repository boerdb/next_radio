/**
 * Uitzendformaat (codec en bitrate) van een stream, bijv. "AAC-LC · 184 kbps".
 * Alleen server-side gebruiken: de streams sturen geen CORS-headers.
 */

const FORMAT_CACHE_MS = 60 * 60 * 1000;
const LIVE_FORMAT_CACHE_MS = 60 * 1000;

/** RSAS-status van de live-uitzending; daar staan codec en bitrate van /radio in. */
const LIVE_HEALTH_URL =
  process.env.LIVE_HEALTH_URL ?? "https://benswebradio.nl/health";
const LIVE_MOUNT = "/radio";

const cache = new Map<string, { value: string | null; at: number }>();

export function formatLabel(
  codec: string | null | undefined,
  bitrate: number | null | undefined,
): string | null {
  if (!bitrate || !Number.isFinite(bitrate) || bitrate <= 0) return null;
  return `${codec || "MP3"} · ${Math.round(bitrate)} kbps`;
}

function codecFromContentType(contentType: string | null): string | null {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (type === "audio/mpeg" || type === "audio/mp3") return "MP3";
  if (type === "audio/aacp") return "HE-AAC";
  if (type === "audio/aac" || type === "audio/x-aac") return "AAC";
  if (type === "audio/ogg") return "Ogg";
  if (type === "audio/opus") return "Opus";
  return null;
}

async function cached(
  key: string,
  maxAge: number,
  load: () => Promise<string | null>,
): Promise<string | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < maxAge) return hit.value;
  try {
    const value = await load();
    cache.set(key, { value, at: Date.now() });
    return value;
  } catch {
    // Mislukt ophalen: laatst bekende waarde houden.
    return hit?.value ?? null;
  }
}

/** Formaat uit de ICY-headers van een stream (icy-br + Content-Type). */
export function fetchIcyStreamFormat(streamUrl: string): Promise<string | null> {
  return cached(streamUrl, FORMAT_CACHE_MS, async () => {
    const res = await fetch(streamUrl, {
      headers: { "User-Agent": "BensMusicPWA/1.0 (https://benswebradio.nl)" },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    // Alleen de headers nodig: stream meteen afbreken.
    res.body?.cancel().catch(() => {});
    if (!res.ok) throw new Error(`Stream HTTP ${res.status}`);
    const bitrate = parseInt(
      (res.headers.get("icy-br") ?? "").split(",")[0],
      10,
    );
    return formatLabel(
      codecFromContentType(res.headers.get("content-type")),
      bitrate,
    );
  });
}

/** Formaat van Bens Web Radio Live uit RSAS /health. */
export function fetchLiveStreamFormat(): Promise<string | null> {
  return cached(LIVE_HEALTH_URL, LIVE_FORMAT_CACHE_MS, async () => {
    const res = await fetch(LIVE_HEALTH_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`Health HTTP ${res.status}`);
    const data = (await res.json()) as {
      mounts?: Record<string, { format?: { codec?: string; bitrate?: number } }>;
    };
    const format = data.mounts?.[LIVE_MOUNT]?.format;
    return formatLabel(format?.codec, format?.bitrate);
  });
}
