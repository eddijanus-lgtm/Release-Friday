import assert from "node:assert/strict";

process.env.ALLOW_SPOTIFY_ARTIST_IMAGE_FALLBACK = "1";
process.env.REFRESH_ARTIST_IMAGE_COVERS = "1";
process.env.SPOTIFY_REQUEST_INTERVAL_MS = "0";
const {
  artistFallbackCutoffOpen,
  candidatesNeedingCoverLookup,
  getCurrentOrUpcomingFriday,
  loadStoredReleases,
  loadRedditCandidates,
  primaryArtistName,
  releaseLookupMarkets,
  searchSpotifyArtistImage,
  spotifyRateLimitWaitMs,
  shouldRunCatalogDiscovery,
} = await import("./fetch-releases.mjs?artist-image-test");
const {
  hasInvalidArtistProfileReleaseUrl,
  isArtistImageFallbackReplacement,
  spotifyReleaseUrlForStorage,
} = await import("./release-sync-policy.mjs");
const originalFetch = globalThis.fetch;

const release = {
  artist: "Apsilon, Berq",
  title: "Kaputte Diamanten",
  releaseDate: "2026-07-17",
  country: "DE",
  kind: "single",
  source: "r/GermanRap",
  description: "Apsilon und Berq veröffentlichen die Single „Kaputte Diamanten“.",
};

try {
  assert.equal(primaryArtistName(release.artist), "Apsilon");
  assert.equal(primaryArtistName("Farid Bang feat. Miami Yacine"), "Farid Bang");
  assert.equal(artistFallbackCutoffOpen("2026-07-17", new Date("2026-07-16T16:29:00Z")), false);
  assert.equal(artistFallbackCutoffOpen("2026-07-17", new Date("2026-07-16T16:30:00Z")), true);
  assert.equal(artistFallbackCutoffOpen("2026-07-17", new Date("2026-07-17T00:00:00Z")), true);
  assert.equal(getCurrentOrUpcomingFriday(new Date("2026-07-16T12:00:00Z")), "2026-07-17");
  assert.equal(getCurrentOrUpcomingFriday(new Date("2026-07-16T22:02:00Z")), "2026-07-17");
  assert.deepEqual(releaseLookupMarkets("2026-07-17", "DE", "2026-07-16"), ["NZ", "AU"]);
  assert.deepEqual(releaseLookupMarkets("2026-07-17", "DE", "2026-07-17"), ["DE"]);
  assert.equal(spotifyRateLimitWaitMs({ retryAfterSeconds: 0 }), 30000);
  assert.equal(spotifyRateLimitWaitMs({ retryAfterSeconds: 30 }), 30000);
  assert.equal(spotifyRateLimitWaitMs({ retryAfterSeconds: 3600 }), 0);
  assert.equal(await loadStoredReleases("2026-07-17"), null);
  assert.deepEqual(candidatesNeedingCoverLookup([
    release,
    { ...release, artist: "Olexesh", title: "Mehr von dir" },
    { ...release, artist: "Pashanim", title: "Augenblick" },
  ], [
    { ...release, coverUrl: "https://example.com/release.jpg", source: "r/GermanRap + Spotify DE" },
    { ...release, artist: "Olexesh", title: "Mehr von dir", coverUrl: "https://example.com/artist.jpg", source: "r/GermanRap + Spotify artist image fallback" },
  ]).map(({ artist, title }) => `${artist} — ${title}`), [
    "Olexesh — Mehr von dir",
    "Pashanim — Augenblick",
  ]);
  assert.equal(isArtistImageFallbackReplacement(
    { source: "r/GermanRap + Spotify artist image fallback" },
    { source: "r/GermanRap + Spotify DE" },
  ), true);
  assert.equal(isArtistImageFallbackReplacement(
    { source: "Manual" },
    { source: "r/GermanRap + Spotify DE" },
  ), false);
  assert.equal(spotifyReleaseUrlForStorage({
    source: "r/GermanRap + Spotify artist image fallback",
    spotifyUrl: "https://open.spotify.com/artist/exact",
  }), null);
  assert.equal(spotifyReleaseUrlForStorage({
    source: "r/GermanRap + Spotify DE",
    spotifyUrl: "https://open.spotify.com/album/exact",
  }), "https://open.spotify.com/album/exact");
  assert.equal(hasInvalidArtistProfileReleaseUrl({
    source: "r/GermanRap + Spotify artist image fallback",
    spotify_url: "https://open.spotify.com/artist/exact",
  }), true);

  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/v1/search");
    assert.equal(url.searchParams.get("q"), "artist:Apsilon");
    assert.equal(url.searchParams.get("type"), "artist");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    return new Response(JSON.stringify({
      artists: {
        items: [
          {
            name: "Apsilon Tribute",
            images: [{ url: "https://i.scdn.co/image/wrong" }],
            external_urls: { spotify: "https://open.spotify.com/artist/wrong" },
          },
          {
            name: "Apsilon",
            images: [{ url: "https://i.scdn.co/image/exact" }],
            external_urls: { spotify: "https://open.spotify.com/artist/exact" },
          },
        ],
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const resolved = await searchSpotifyArtistImage(release, "test-token");
  assert.equal(resolved.coverUrl, "https://i.scdn.co/image/exact");
  assert.equal(resolved.spotifyUrl, undefined);
  assert.match(resolved.source, /Spotify artist image fallback/);
  assert.equal(resolved.description, release.description);

  globalThis.fetch = async () => new Response(JSON.stringify({
    artists: {
      items: [{
        name: "Apsilon Tribute",
        images: [{ url: "https://i.scdn.co/image/wrong" }],
        external_urls: { spotify: "https://open.spotify.com/artist/wrong" },
      }],
    },
  }), { status: 200, headers: { "content-type": "application/json" } });
  assert.equal(await searchSpotifyArtistImage(release, "test-token"), null);

  globalThis.fetch = async () => new Response("", {
    status: 429,
    statusText: "Too Many Requests",
    headers: { "retry-after": "3600" },
  });
  const rateLimitStartedAt = Date.now();
  await assert.rejects(() => searchSpotifyArtistImage(release, "test-token"), /429 Too Many Requests/);
  assert(Date.now() - rateLimitStartedAt < 1000, "Refresh lookup did not fail fast on a long Spotify rate limit.");
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Spotify artist image fallback tests passed.");
const releasePost = "https://www.reddit.com/r/GermanRap/comments/1ybyqa0/die_releases_am_04122026/";
const releaseTitle = "Die Releases am 04.12.2026";
const releaseBody = "<p><strong>Singles</strong></p><table><tr><td>Paula Hartmann</td><td>Blick böse</td><td></td></tr></table>";
const atom = (entries) => `<feed>${entries.map(([title, url, body = ""]) => `<entry><title>${title}</title><link rel="alternate" href="${url}"/><content>${body}</content></entry>`).join("")}</feed>`;

try {
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname === "/r/GermanRap/new/.rss") {
      return new Response(atom([["Die Releases am 27.11.2026", "https://www.reddit.com/r/GermanRap/comments/1y6569w/die_releases_am_27112026/"]]));
    }
    if (url.pathname === "/r/GermanRap/search.rss") {
      assert.equal(url.searchParams.get("restrict_sr"), "on");
      assert.equal(url.searchParams.get("q"), 'title:"Die Releases am 04.12.2026"');
      return new Response(atom([[`[Release-Friday] - ${releaseTitle}`, releasePost]]));
    }
    if (url.pathname.endsWith("/.rss")) return new Response(atom([[`[Release-Friday] - ${releaseTitle}`, releasePost, releaseBody]]));
    throw new Error(`Unexpected Reddit URL: ${url}`);
  };
  const rows = await loadRedditCandidates("2026-12-04");
  assert.deepEqual(rows.map(({ artist, title, sourceUrl }) => ({ artist, title, sourceUrl })), [
    { artist: "Paula Hartmann", title: "Blick böse", sourceUrl: releasePost },
  ]);
} finally {
  globalThis.fetch = originalFetch;
}

try {
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname === "/r/GermanRap/new/.rss") return new Response("", { status: 404 });
    assert.equal(url.pathname, "/r/GermanRap/search.rss");
    return new Response(atom([
      [`${releaseTitle} – Diskussion`, releasePost, releaseBody],
      [releaseTitle, "https://example.com/comments/wrong", releaseBody],
    ]));
  };
  await assert.rejects(() => loadRedditCandidates("2026-12-04"), /no parseable singles.*recent posts: HTTP 404/);
} finally {
  globalThis.fetch = originalFetch;
}

console.log("Reddit release lookup tests passed.");

// An empty scheduled recovery can discover independent sources. A cover-only
// push or manual run must not broaden discovery, nor should a populated issue.
assert.equal(shouldRunCatalogDiscovery({ discoveryEnabled: false, recoverEmptyIssue: true, coveredCount: 0 }), true);
assert.equal(shouldRunCatalogDiscovery({ discoveryEnabled: false, recoverEmptyIssue: true, coveredCount: 1 }), false);
assert.equal(shouldRunCatalogDiscovery({ discoveryEnabled: false, recoverEmptyIssue: false, coveredCount: 0 }), false);
assert.equal(shouldRunCatalogDiscovery({ discoveryEnabled: true, recoverEmptyIssue: false, coveredCount: 1 }), true);
