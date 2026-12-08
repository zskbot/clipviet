# Licensed MP4 player fixture

## Selected test media

- Title: Sintel trailer (MP4)
- Author: Blender Foundation
- Source: https://media.w3.org/2010/05/sintel/trailer.mp4
- Project: https://durian.blender.org/
- License: Creative Commons Attribution 3.0 (CC BY 3.0), https://creativecommons.org/licenses/by/3.0/
- Attribution: © copyright Blender Foundation | durian.blender.org. Không chỉnh sửa.

The Preview test page displays this attribution beside the player. The clip is used only as a remote QA fixture; it is not imported into the catalog, mirrored, downloaded, or represented as ClipViet-owned content.

## Test route

Open `/watch/mp4-fixture.html` on the ClipViet Preview deployment.

Verify:
1. Metadata loads and reports a non-zero video width/height and duration.
2. User-initiated Play starts playback (no autoplay).
3. Pause and resume work.
4. Seeking to a later timestamp works.
5. The page reports a useful error if the media host or browser codec is unavailable.
6. iPhone Safari uses the native HTML5 video element with `playsinline`.

## Limits

A source file's CC BY 3.0 status permits reuse with attribution, but the fixture remains hosted by its source. Actual Preview playback still depends on network reachability, media host availability, supported codecs, and browser behavior. This source-only change does not claim that a live device or remote MP4 playback has been verified.
