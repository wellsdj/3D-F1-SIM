# NightRun sounds

Drop the NightRun audio here and the game picks it up with no code change.

## Menu music
Put songs **1–5** (not 11–15) in `music/` named `1.mp3` … `5.mp3`
(`.m4a`, `.ogg` and `.wav` also work). They play in order on the menus,
crossfading, and fade out when you go on track. Volume: Settings → Audio.

## Sound effects (optional)
Create `manifest.json` next to this file to map NightRun files onto the
game's effects. Every key is optional; anything missing uses the built-in
synthesised sound.

```json
{
  "music": ["music/1.mp3", "music/2.mp3", "music/3.mp3", "music/4.mp3", "music/5.mp3"],
  "sfx": {
    "click": "sfx/ui-click.wav",
    "hover": "sfx/ui-hover.wav",
    "back":  "sfx/ui-back.wav",
    "start": "sfx/ui-start.wav",
    "shift": "sfx/gear-shift.wav",
    "best":  "sfx/new-best.wav",
    "lap":   "sfx/lap.wav",
    "bad":   "sfx/lap-deleted.wav"
  }
}
```
