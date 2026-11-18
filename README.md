# Core Music Cast receiver

The web receiver page for Core Music's Chromecast support (Cast Application ID F995C063, custom receiver, audio only).

- `index.html` loads only Google's Cast receiver library (`https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js`). No other script, font or analytics.
- `receiver.css`: layout and colours (white on black, 5% overscan margins, sizes in vh/vw so 1920x1080 and 1280x720 match).
- `receiver.js`: shows the Core Music logo when idle. While playing: cover, "Core Music" and the logo in the top row, then title, artist and album full width and centred, then progress and times.
- `fonts/`: Chakra Petch Regular and Bold (woff2, self-hosted, all receiver text) and `fonts/OFL.txt`, its SIL Open Font License 1.1. Source: google/fonts `ofl/chakrapetch` (copyright 2018 The Chakra Petch Project Authors); the woff2 files are the unmodified TTFs converted to woff2.
- `core-music-logo.png`: the Core Music logo as it appears on the finished icon, logo only (no background tile): normal-length chevron with flat-cut arm ends, "ore" and the music glyph, white on transparent, 607 x 644. "ore" and the glyph are the pixels of the approved Core Music icon foreground (`core-brand/masters/apps/music/adaptive/foreground.png`, identical to the shipped layer) in their exact icon positions; the extended adaptive chevron arms are replaced by the brand chevron at normal length (same tip, notch and arm angles; geometry of `chevron-ore-r2.svg`).

Waveform: if the sender puts `"peaks": [integers 0..100]` (at least 16, Core Music's player uses 64) in the media's `customData`, or sends them as a `{"type": "peaks", "id": <customData.id>, "peaks": [...]}` message on `urn:x-cast:com.coreapps.music`, the progress area draws a waveform (white played, grey unplayed). Without peaks the plain progress bar is shown. Nothing is decoded on the TV.

Messages (`urn:x-cast:com.coreapps.music`, JSON): the sender's `{"type": "hello"}` is answered with `{"type": "caps", "flac": <bool>, "wav": <bool>}` from `canDisplayType`, so the sender converts only what this device cannot play.

Level: a song with `"gain"` (linear, 0.25 to 1) in its `customData` plays at that level; it is set on the media element when the song loads and starts. Songs without it play at full level.

Errors: when a song cannot be played the page shows "Couldn't play this song" (with the error code) instead of the idle splash, until the next song loads.

Screen on while playing: `receiver.js` asks for the standard Screen Wake Lock (developer.chrome.com/docs/capabilities/web-apis/wake-lock) while a song plays and releases it on pause or idle; where the receiver's browser has none, nothing changes. The picture drifts a few pixels every 45 s so it is not static (Google TV's Ambient Mode screensaver otherwise starts after about 10 minutes without a remote press; developer.android.com/training/tv/playback/ambient-mode).

Hosted with GitHub Pages at https://gotocore.github.io/core-music-receiver/. Outside a Cast device the page shows only the idle splash.
