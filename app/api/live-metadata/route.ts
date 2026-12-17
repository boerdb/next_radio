import { NextResponse } from "next/server";
import { resolveArtwork } from "@/lib/artwork";
import { parseLiveMetadataRaw } from "@/lib/liveMetadata";
import { getStationById, LIVE_METADATA_URL } from "@/lib/stations";
import { fetchLiveStreamFormat } from "@/lib/streamFormat";
import { trackArtKey } from "@/lib/trackKey";
import type { NowPlaying } from "@/lib/types";

export const dynamic = "force-dynamic";

/** Avoid repeated cover lookups + extra load on the live stream host. */
let lastLiveTrackKey = "";
let lastLiveResult: NowPlaying | null = null;

/**
 * Valt de bron kort weg (herverbinden, time-out), dan meldt de stream geen titel.
 * Zo lang blijft het laatste echte nummer staan in plaats van de standaardafbeelding.
 */
const TRACK_GRACE_MS = 60_000;
let lastTrack: NowPlaying | null = null;
let lastTrackSeenAt = 0;

function recentTrack(): NowPlaying | null {
  return Date.now() - lastTrackSeenAt < TRACK_GRACE_MS ? lastTrack : null;
}

// benswebradio.nl (de losse webspeler) haalt hier de hoes op: openbare gegevens,
// dus elke herkomst mag lezen.
function json(data: NowPlaying | null) {
  return NextResponse.json(data, {
    headers: { "Access-Control-Allow-Origin": "*" },
  });
}

export async function GET() {
  const formatPromise = fetchLiveStreamFormat().catch(() => null);
  try {
    const res = await fetch(LIVE_METADATA_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return json(recentTrack());
    }

    const raw = await res.text();
    const { artist, title } = parseLiveMetadataRaw(raw);
    if (!title) {
      const recent = recentTrack();
      if (recent) return json({ ...recent, format: await formatPromise });
    }
    const displayArtist = artist || "Bens Web Radio Live";
    const displayTitle = title || "Live";
    const trackKey = trackArtKey(displayArtist, displayTitle);

    if (trackKey === lastLiveTrackKey && lastLiveResult) {
      if (title) lastTrackSeenAt = Date.now();
      return json({ ...lastLiveResult, format: await formatPromise });
    }

    const fallbackArt = getStationById("live")?.defaultArt ?? null;
    // Zonder echte titel geen hoes zoeken: "Bens Web Radio Live Live" levert willekeurige covers op.
    const art = title
      ? await resolveArtwork(artist, title, fallbackArt)
      : fallbackArt;

    const result: NowPlaying = {
      artist: displayArtist,
      title: displayTitle,
      art,
      isLive: true,
    };

    lastLiveTrackKey = trackKey;
    lastLiveResult = result;
    if (title) {
      lastTrack = result;
      lastTrackSeenAt = Date.now();
    }

    return json({ ...result, format: await formatPromise });
  } catch {
    return json(recentTrack());
  }
}
