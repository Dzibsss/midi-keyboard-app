# MIDI Piano Visualizer

Lightweight React + Vite web app that renders a full 88-key piano keyboard and highlights keys on incoming MIDI input (Web MIDI API).

Quick start

1. Install dependencies:

```bash
npm install
```

2. Run dev server:

```bash
npm run dev
```

3. Open the app in Chrome/Edge (these browsers support Web MIDI). Connect a MIDI keyboard and play — active notes will highlight and show note names. Use the color picker to change highlight color.

New features

- Sustain indicator: the app will display whether the sustain pedal (MIDI CC 64) is currently pressed.
- MIDI file player: upload a `.mid` file using the "Upload .mid" control. Click "Play" to playback the file — the keyboard will highlight notes in real time and the progress bar will show playback progress.

Player controls

- Play / Pause / Stop: start, pause, and stop playback.
- Timeline slider & time display: scrub to any position in the track and resume playback from there. The time display shows current time / total duration.

Video export

- Use the "Export video (WebM 720p)" button to render the displayed keyboard and MIDI events into a WebM video (1280x720). Rendering currently proceeds in real time and produces a .webm file for download.

Notes about playback

- Playback honors sustain controller events embedded in the MIDI file (controller 64).
- If you stop playback the visual state will reset.

Notes

- The app listens to MIDI `note on`/`note off` messages from any connected MIDI input.
- MIDI range: standard 88-key piano (MIDI 21..108).
- If your browser does not support `navigator.requestMIDIAccess`, the app will not receive MIDI input.
# midi-keyboard-app
# midi-keyboard-app
