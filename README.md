# SwapMusic

**Change the song. Keep the edit.** Made for the Campus & Community theme.

## The problem

Campus life runs on short videos: fest teasers, aftermovies, club recruitment reels, sports days, blood donation drives. They are often edited by one or two student volunteers, late at night, for free.

Then the song has to change. The organisers want another one, or the platform mutes the one you used. Now no cut lands on the beat, and the usual fix is to edit it all again.

## The solution

SwapMusic leaves your video alone and finds the part of the new song that already fits your cuts. Add several songs and it tells you which one fits best.

**[Try it](https://code-aaditya07.github.io/swapmusic/)**. Press "Try the demo edit" to see it work in a few seconds.

![SwapMusic showing 18 of 18 cuts landing on a beat](docs/screenshot.jpg)

## What it does

- **Finds every cut** in a finished video, to the exact frame, with no project file needed
- **Hears every beat** in each song
- **Fits the song to the edit** by choosing where it starts, and playing it up to 4% faster or slower
- **Compares songs** and puts the best fit first
- **Assesses the video for music**: its own beat, its pace, its busiest moment, the tempo of song to look for, and which cuts miss
- **Swaps three ways**:
  - *Whole edit*: no cut moves, only the song is fitted
  - *Shot beats*: every shot keeps the number of beats it had
  - *Length*: cuts move to their nearest beat and the video stays as long as it was
- **Tells your campus**: turns a moment of the video into an event poster, and writes a message to paste into class and club groups
- **Shows the proof**: every cut, drawn against the song, marked on a beat or between beats
- **Saves the video** in about a second, with the picture copied exactly as it was
- **Keeps footage of students private**: nothing is uploaded, and there is no account
- **Needs no editing software**: it runs in the browser, so anyone in the club can do it

In the demo, laying the best song under the video from its beginning lands 0 of 18 cuts on a beat. SwapMusic lands 18 of 18.

## How it works

1. **Cuts.** It compares small pictures of the video taken every tenth of a second. A cut is a jump that towers over the moments around it. Each one is then narrowed down to its frame.
2. **Beats.** It breaks the song into frequencies and looks for sudden rises in energy, which are drums and new notes.
3. **Fit.** It tries every starting point in the song, a hundredth of a second apart, at 17 speeds, and scores how many cuts meet a strong beat. Close calls go to the part whose loud moments match the busy moments of the video.
4. **Save.** It builds a new MP4 with the original picture data and the new soundtrack side by side. The picture is never compressed again. When cuts move, only the time each picture is shown changes.

There is no AI model running inside the app. Every number comes from a measurement you can check.

## Honest limits

- A song with a very different rhythm won't fit well, and the app says so instead of hiding it.
- Changing the speed also shifts the pitch slightly.
- Videos can be up to 2 minutes long. Chrome or Edge on a computer works best.
- If a video isn't a standard MP4, it is recorded while it plays instead. That is slower, and the timing can be off by about a frame.
- You need the right to use any song you add.

## Run it yourself

There is nothing to install except Node 20 or newer.

```
npm start
npm test
```

Then open http://localhost:4190.

## Files

| File | Job |
| --- | --- |
| `src/cuts.js`, `src/read-edit.js` | Find the cuts in a video |
| `src/fit.js` | Hear the beats and fit the song |
| `src/assess.js` | Work out what the video needs from a song |
| `src/retime.js` | The three ways to swap |
| `src/poster.js` | The event poster and message |
| `src/swap-sound.js`, `src/save-edit.js` | Save the finished video |
| `src/app.js`, `src/ambient.js` | The screen and player |
| `tools/make_samples.py` | Makes the demo edit and songs from scratch |
| `test/` | Tests for the cut finder, the fitting and the swapping |

## Credits

The code in this repository was written on 27 December 2026 with help from Claude Code. The demo video and its songs were generated for this project. Fonts: Bricolage Grotesque and Instrument Sans, both under the Open Font License (see `fonts/`).
