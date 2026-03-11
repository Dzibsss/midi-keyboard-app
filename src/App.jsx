import React, { useEffect, useRef, useState } from "react";

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

const WHITE_WIDTH = 28;
const BLACK_WIDTH = 18;
const WHITE_HEIGHT = 160;
const BLACK_HEIGHT = 100;

const MIDI_START = 21; // A0
const MIDI_END = 108; // C8

function isBlackKey(midi) {
  const pitchClass = midi % 12;
  return [1, 3, 6, 8, 10].includes(pitchClass);
}

function midiToNoteName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function hexToRgba(hex, alpha) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function App() {
  const [activeNotes, setActiveNotes] = useState(new Set());
  const [sustain, setSustain] = useState(false);
  const [highlightColor, setHighlightColor] = useState(
    () => localStorage.getItem("highlightColor") || "#ff8c00",
  );
  const [midiConnected, setMidiConnected] = useState(false);

  const [midiData, setMidiData] = useState(null);
  const [midiFileName, setMidiFileName] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);

  const midiAccessRef = useRef(null);
  const sustainRef = useRef(false);
  const playbackRef = useRef({
    timers: [],
    position: 0,
    playingSince: 0,
    speed: 1,
  });

  useEffect(() => {
    localStorage.setItem("highlightColor", highlightColor);
  }, [highlightColor]);

  useEffect(() => {
    sustainRef.current = sustain;
  }, [sustain]);

  useEffect(() => {
    let mounted = true;

    async function initMIDI() {
      if (!navigator.requestMIDIAccess) return;

      try {
        const access = await navigator.requestMIDIAccess();
        midiAccessRef.current = access;

        function handleState() {
          if (!mounted) return;
          const hasInput = Array.from(access.inputs.values()).length > 0;
          setMidiConnected(hasInput);

          for (const input of access.inputs.values()) {
            input.onmidimessage = onMIDIMessage;
          }
        }

        access.onstatechange = handleState;
        handleState();
      } catch (e) {
        console.warn("MIDI init failed", e);
      }
    }

    initMIDI();

    return () => {
      mounted = false;
      if (midiAccessRef.current) {
        midiAccessRef.current.onstatechange = null;
      }
      clearPlaybackTimers();
    };
  }, []);

  function clearPlaybackTimers() {
    playbackRef.current.timers.forEach((id) => {
      clearTimeout(id);
      clearInterval(id);
    });
    playbackRef.current.timers = [];
  }

  function onMIDIMessage(e) {
    const [status, note, velocity] = e.data;
    const cmd = status & 0xf0;

    if (cmd === 0x90 && velocity > 0) {
      setActiveNotes((prev) => {
        const s = new Set(prev);
        s.add(note);
        return s;
      });
    } else if (cmd === 0x80 || (cmd === 0x90 && velocity === 0)) {
      // keys should fade / turn off normally regardless of sustain
      setActiveNotes((prev) => {
        const s = new Set(prev);
        s.delete(note);
        return s;
      });
    } else if (cmd === 0xb0 && note === 64) {
      const on = velocity >= 64;
      setSustain(on);
    }
  }

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const { Midi } = await import("@tonejs/midi");
      const midi = new Midi(buffer);

      setMidiData(midi);
      setMidiFileName(file.name);
      setPlaybackProgress(0);
      playbackRef.current.position = 0;
      setIsPlaying(false);
      setActiveNotes(new Set());
    } catch (err) {
      console.warn("MIDI parse failed", err);
    }
  }

  function stopPlayback() {
    clearPlaybackTimers();
    setIsPlaying(false);
    playbackRef.current.position = 0;
    setPlaybackProgress(0);
    setActiveNotes(new Set());
    setSustain(false);
  }

  function pausePlayback() {
    if (!midiData) return;

    const elapsed =
      playbackRef.current.position +
      ((performance.now() - playbackRef.current.playingSince) / 1000) *
        playbackRef.current.speed;

    playbackRef.current.position = Math.min(elapsed, midiData.duration || 0);
    clearPlaybackTimers();
    setIsPlaying(false);
  }

  function scheduleFrom(midi, position, speed = 1) {
    clearPlaybackTimers();
    setActiveNotes(new Set());

    playbackRef.current.position = position;
    playbackRef.current.playingSince = performance.now();
    playbackRef.current.speed = speed;
    setIsPlaying(true);

    let sustainAtPos = false;
    const currentlyActive = new Set();

    for (const track of midi.tracks) {
      const cc64 = track.controlChanges?.[64];
      if (cc64?.length) {
        for (const ev of cc64) {
          if (ev.time <= position) sustainAtPos = ev.value >= 64;
        }
      }

      for (const note of track.notes) {
        const onT = note.time;
        const offT = note.time + note.duration;

        if (onT <= position && offT > position) {
          currentlyActive.add(note.midi);
        }

        if (onT >= position) {
          const onId = setTimeout(
            () => {
              setActiveNotes((prev) => {
                const s = new Set(prev);
                s.add(note.midi);
                return s;
              });
            },
            ((onT - position) * 1000) / speed,
          );
          playbackRef.current.timers.push(onId);
        }

        if (offT >= position) {
          const offId = setTimeout(
            () => {
              setActiveNotes((prev) => {
                const s = new Set(prev);
                s.delete(note.midi);
                return s;
              });
            },
            ((offT - position) * 1000) / speed,
          );
          playbackRef.current.timers.push(offId);
        }
      }

      if (cc64) {
        for (const ev of cc64) {
          if (ev.time >= position) {
            const ccId = setTimeout(
              () => {
                const on = ev.value >= 64;
                setSustain(on);
              },
              ((ev.time - position) * 1000) / speed,
            );
            playbackRef.current.timers.push(ccId);
          }
        }
      }
    }

    setSustain(sustainAtPos);
    setActiveNotes(currentlyActive);

    const progressId = setInterval(() => {
      const elapsed =
        playbackRef.current.position +
        ((performance.now() - playbackRef.current.playingSince) / 1000) *
          playbackRef.current.speed;

      const progress = midi.duration ? Math.min(1, elapsed / midi.duration) : 0;
      setPlaybackProgress(progress);

      if (elapsed >= (midi.duration || 0)) {
        clearPlaybackTimers();
        setIsPlaying(false);
      }
    }, 100);

    playbackRef.current.timers.push(progressId);
  }

  function playFromPosition(posSec = 0) {
    if (!midiData) return;
    scheduleFrom(midiData, posSec, 1);
  }

  function seekTo(seconds) {
    if (!midiData) return;

    const clamped = Math.max(0, Math.min(seconds, midiData.duration || 0));
    playbackRef.current.position = clamped;
    setPlaybackProgress(midiData.duration ? clamped / midiData.duration : 0);

    if (isPlaying) {
      scheduleFrom(midiData, clamped, 1);
    } else {
      const currentlyActive = new Set();
      let sustainAtPos = false;

      for (const track of midiData.tracks) {
        const cc64 = track.controlChanges?.[64];
        if (cc64?.length) {
          for (const ev of cc64) {
            if (ev.time <= clamped) sustainAtPos = ev.value >= 64;
          }
        }

        for (const note of track.notes) {
          const onT = note.time;
          const offT = note.time + note.duration;
          if (onT <= clamped && offT > clamped) {
            currentlyActive.add(note.midi);
          }
        }
      }

      setSustain(sustainAtPos);
      setActiveNotes(currentlyActive);
    }
  }

  async function renderMidiToVideo() {
    if (!midiData) {
      alert("Load a .mid file first");
      return;
    }

    const fps = 30;
    const fade = 0.18;

    setRendering(true);
    setRenderProgress(0);

    const margin = 40;
    const keyboardWidth = whiteKeys.length * WHITE_WIDTH;
    const width = keyboardWidth + margin * 2;
    const height = WHITE_HEIGHT + 120;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    const stream = canvas.captureStream(fps);
    const chunks = [];

    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: "video/webm;codecs=vp9",
      });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };

    function getIntensity(noteMidi, timeSec) {
      let intensity = 0;
      for (const track of midiData.tracks) {
        for (const note of track.notes) {
          if (note.midi !== noteMidi) continue;
          const onT = note.time;
          const offT = note.time + note.duration;

          if (timeSec >= onT && timeSec <= offT) {
            intensity = Math.max(intensity, 1);
          } else if (timeSec > offT && timeSec <= offT + fade) {
            intensity = Math.max(intensity, 1 - (timeSec - offT) / fade);
          }
        }
      }
      return intensity;
    }

    function drawFrame(timeSec) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#111111";
      ctx.font = "20px sans-serif";
      ctx.fillText("MIDI Piano Visualizer", margin, 28);

      ctx.fillStyle = "#444444";
      ctx.font = "14px monospace";
      ctx.fillText(
        `${formatTime(timeSec)} / ${formatTime(midiData.duration)}`,
        width - 180,
        28,
      );

      whiteKeys.forEach((k, i) => {
        const x = margin + i * WHITE_WIDTH;
        const intensity = getIntensity(k.midi, timeSec);

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x, 60, WHITE_WIDTH, WHITE_HEIGHT);
        ctx.strokeStyle = "#bbbbbb";
        ctx.strokeRect(x, 60, WHITE_WIDTH, WHITE_HEIGHT);

        if (intensity > 0) {
          ctx.fillStyle = hexToRgba(highlightColor, intensity);
          ctx.fillRect(x + 1, 61, WHITE_WIDTH - 2, WHITE_HEIGHT - 2);

          const label = NOTE_NAMES[k.midi % 12];
          ctx.font = "11px sans-serif";
          const textW = ctx.measureText(label).width;
          const tx = x + WHITE_WIDTH / 2 - textW / 2;
          const ty = 60 + WHITE_HEIGHT - 10;

          ctx.fillStyle = "rgba(255,255,255,0.9)";
          ctx.fillRect(tx - 4, ty - 13, textW + 8, 16);

          ctx.fillStyle = "rgba(0,0,0,0.85)";
          ctx.fillText(label, tx, ty);
        }
      });

      blackKeys.forEach((k) => {
        const x =
          margin + k.whiteIndex * WHITE_WIDTH + WHITE_WIDTH - BLACK_WIDTH / 2;
        const intensity = getIntensity(k.midi, timeSec);
        const label = NOTE_NAMES[k.midi % 12].replace("#", "♯");

        ctx.fillStyle = "#111111";
        ctx.fillRect(x, 60, BLACK_WIDTH, BLACK_HEIGHT);

        if (intensity > 0) {
          ctx.fillStyle = hexToRgba(highlightColor, intensity);
          ctx.fillRect(x + 1, 61, BLACK_WIDTH - 2, BLACK_HEIGHT - 2);

          ctx.font = "11px sans-serif";
          ctx.fillStyle = "#ffffff";
          const textW = ctx.measureText(label).width;
          ctx.fillText(
            label,
            x + BLACK_WIDTH / 2 - textW / 2,
            60 + BLACK_HEIGHT - 10,
          );
        }
      });
    }

    recorder.start();

    const total = midiData.duration || 0;
    let t = 0;

    const timer = setInterval(() => {
      drawFrame(t);
      setRenderProgress(total ? Math.min(1, t / total) : 0);
      t += 1 / fps;

      if (t > total + 0.5) {
        clearInterval(timer);
        setTimeout(() => recorder.stop(), 200);
      }
    }, 1000 / fps);

    recorder.onstop = () => {
      setRendering(false);
      setRenderProgress(1);

      const blob = new Blob(chunks, { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${midiFileName || "output"}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    };
  }

  const keys = [];
  for (let midi = MIDI_START; midi <= MIDI_END; midi++) {
    keys.push({ midi, black: isBlackKey(midi), name: midiToNoteName(midi) });
  }

  const whiteKeys = [];
  const blackKeys = [];
  let whiteIndex = 0;

  for (let midi = MIDI_START; midi <= MIDI_END; midi++) {
    if (isBlackKey(midi)) {
      blackKeys.push({ midi, whiteIndex });
    } else {
      whiteKeys.push({ midi, index: whiteIndex });
      whiteIndex++;
    }
  }

  const currentTime = midiData
    ? playbackRef.current.position +
      (isPlaying
        ? ((performance.now() - playbackRef.current.playingSince) / 1000) *
          playbackRef.current.speed
        : 0)
    : 0;

  return (
    <div
      style={{
        fontFamily: "Inter, system-ui, sans-serif",
        color: "#e6eef6",
        background: "#0b1220",
        minHeight: "100vh",
        padding: 20,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 12,
        }}
      >
        <h1 style={{ margin: 0, fontSize: 18 }}>MIDI Piano Visualizer</h1>

        <div
          style={{
            marginLeft: "auto",
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            Highlight
            <input
              type="color"
              value={highlightColor}
              onChange={(e) => setHighlightColor(e.target.value)}
            />
          </label>

          <div
            style={{
              padding: "6px 10px",
              background: midiConnected ? "#063" : "#333",
              borderRadius: 6,
            }}
          >
            {midiConnected ? "MIDI Connected" : "No MIDI"}
          </div>

          <div
            style={{
              padding: "6px 10px",
              background: sustain ? "#166534" : "#333",
              borderRadius: 6,
            }}
          >
            Sustain: {sustain ? "On" : "Off"}
          </div>
        </div>
      </header>

      <section style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        <div
          style={{
            position: "relative",
            width: whiteKeys.length * WHITE_WIDTH,
            height: WHITE_HEIGHT,
            background: "#dfe6ee",
            padding: 0,
            borderRadius: 8,
            overflow: "hidden",
          }}
        >
          {whiteKeys.map((k, i) => {
            const isActive = activeNotes.has(k.midi);

            return (
              <div
                key={k.midi}
                style={{
                  position: "absolute",
                  left: i * WHITE_WIDTH,
                  width: WHITE_WIDTH - 1,
                  height: WHITE_HEIGHT,
                  border: "1px solid #222",
                  background: isActive ? highlightColor : "#fff",
                  boxSizing: "border-box",
                }}
                title={midiToNoteName(k.midi)}
              >
                <div
                  style={{
                    position: "absolute",
                    bottom: 6,
                    left: 6,
                    fontSize: 10,
                    color: isActive ? "#021" : "#000",
                  }}
                >
                  {isActive ? NOTE_NAMES[k.midi % 12] : k.name}
                </div>
              </div>
            );
          })}

          {blackKeys.map((k) => {
            const left = k.whiteIndex * WHITE_WIDTH - BLACK_WIDTH / 2;
            const isActive = activeNotes.has(k.midi);

            return (
              <div
                key={k.midi}
                title={midiToNoteName(k.midi)}
                style={{
                  position: "absolute",
                  left,
                  width: BLACK_WIDTH,
                  height: BLACK_HEIGHT,
                  background: isActive ? highlightColor : "#111",
                  borderRadius: 4,
                  zIndex: 2,
                  color: "#fff",
                  fontSize: 9,
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "center",
                  paddingBottom: 6,
                  boxSizing: "border-box",
                }}
              >
                {isActive ? NOTE_NAMES[k.midi % 12].replace("#", "♯") : ""}
              </div>
            );
          })}
        </div>

        <aside style={{ width: 320 }}>
          <div style={{ marginBottom: 12 }}>
            <input
              type="file"
              accept=".mid,.midi,audio/midi"
              onChange={handleFileUpload}
            />
          </div>

          {midiFileName && (
            <div style={{ marginBottom: 12, fontSize: 13, opacity: 0.9 }}>
              {midiFileName}{" "}
              {midiData
                ? `(${Math.round(midiData.duration * 1000) / 1000}s)`
                : ""}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            {!isPlaying ? (
              <button
                onClick={() =>
                  playFromPosition(playbackRef.current.position || 0)
                }
              >
                Play
              </button>
            ) : (
              <button onClick={pausePlayback}>Pause</button>
            )}
            <button onClick={stopPlayback}>Stop</button>
          </div>

          <div style={{ marginBottom: 8, fontSize: 13 }}>
            {formatTime(currentTime)} /{" "}
            {midiData ? formatTime(midiData.duration) : "--:--"}
          </div>

          <div style={{ marginBottom: 12 }}>
            <input
              type="range"
              min={0}
              max={midiData?.duration || 1}
              step={0.01}
              value={(midiData?.duration || 0) * playbackProgress}
              onChange={(e) => seekTo(parseFloat(e.target.value))}
              style={{ width: "100%" }}
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <button
              disabled={!midiData || rendering}
              onClick={renderMidiToVideo}
            >
              {rendering
                ? `Rendering ${Math.round((renderProgress || 0) * 100)}%`
                : "Export video (WebM)"}
            </button>
          </div>

          <div style={{ fontSize: 12, opacity: 0.8 }}>
            Connect a MIDI keyboard and play — supported in Chrome/Edge.
          </div>
        </aside>
      </section>
    </div>
  );
}
