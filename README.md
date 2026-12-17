# zyrava

## Automatic updates for the website and PWA

Each production build gets a release ID from `VERCEL_DEPLOYMENT_ID` or a new
UUID. Deploy the same build to all replicas. If you build each replica
separately, set `NEXT_PUBLIC_APP_BUILD` to the same unique ID for that release.
No manual service worker version bump is needed.

Keep `/sw.js` and `/app-version.js` uncached. The latter is a static script
imported by the worker and exposes the release ID in the `X-Zyrava-Build`
response header. The browser checks that header on startup, focus, resume,
reconnection and every minute while the browser allows timers to run.
The intervals are in `lib/app-updates.ts`.

An update automatically reloads the current URL once playback, drafts,
dialogs, file transfers and checkout allow it. Suspended apps check when
they resume. Clients running code from before this feature receive it on
their next online navigation or fresh launch. Installation and saved music
are preserved.

## Production music search

`vercel.json` pins server functions to Mumbai (`bom1`). The upstream music
catalogue varies by request origin: the US deployment returned only unrelated
recordings for `La Bouche Be My Lover`, while a local Indian request returned
La Bouche. Keep production catalogue requests in the intended market.

Typed searches prefer JioSaavn directly, then consult up to two `MUSIC_API`
mirrors when the match is weak or the direct service fails. Browsing retains
the configured mirror order. Artist/title matching and recording-version
penalties rank originals ahead of unrequested covers and mixes.

Redeploy the web project after changing its region configuration. Verify
`/api/music/search?q=La%20Bouche%20Be%20My%20Lover&limit=10` on the deployed URL:
the first result should have artist `La Bouche`, and the `x-vercel-id` header
should show `bom1` as the function region rather than `iad1`. This check is
necessary because local tests cannot verify a deployed function's catalogue.

Run search regressions with `node --test tests/search-regressions.test.mjs`.

### YouTube link search

Set `NEXT_PUBLIC_API_URL` to the account server with YouTube recognition installed.
The default is `http://localhost:5000`. The link handler sends only the canonical
video ID to `POST /api/music/recognize/youtube`. The server selects music using
YAMNet and checks audio fingerprints. An optional server-side `AUDD_API_TOKEN`
enables a second audio provider when no recording is identified.

The link handler checks artist credits, title, version and album information
against playable catalogue tracks. It returns one song or explains why it
couldn't verify a recording. On request, `mode: "title"` suggests editable
search text from upload metadata. This suggestion never counts as an audio match.
