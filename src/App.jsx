import React, { useEffect, useRef, useState } from "react";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const WHITE_WIDTH = 28;
const BLACK_WIDTH = 18;
const WHITE_HEIGHT = 180;
const BLACK_HEIGHT = 110;
const MIDI_START = 21; // A0
const MIDI_END = 108; // C8

// Simple icons as components
const PlayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M5 3l14 9-14 9V3z" /></svg>
);
const PauseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6V4zm8 0h4v16h4V4z" /></svg>
);
const StopIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h12v12H6z" /></svg>
);
const UploadIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
);
const ExportIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
);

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
    () => localStorage.getItem("highlightColor") || "#f97316",
  );
  const [midiConnected, setMidiConnected] = useState(false);
  const [midiData, setMidiData] = useState(null);
  const [midiFileName, setMidiFileName] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackProgress, setPlaybackProgress] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);

  const midiAccessRef = useRef(null);
  const playbackRef = useRef({ timers: [], position: 0, playingSince: 0, speed: 1 });

  useEffect(() => {
    document.documentElement.style.setProperty("--accent-color", highlightColor);
    localStorage.setItem("highlightColor", highlightColor);
  }, [highlightColor]);

  useEffect(() => {
    let mounted = true;
    async function initMIDI() {
      if (!navigator.requestMIDIAccess) return;
      try {
        const access = await navigator.requestMIDIAccess();
        midiAccessRef.current = access;
        const handleState = () => {
          if (!mounted) return;
          const hasInput = Array.from(access.inputs.values()).length > 0;
          setMidiConnected(hasInput);
          for (const input of access.inputs.values()) {
            input.onmidimessage = onMIDIMessage;
          }
        };
        access.onstatechange = handleState;
        handleState();
      } catch (e) { console.warn("MIDI init failed", e); }
    }
    initMIDI();
    return () => {
      mounted = false;
      if (midiAccessRef.current) midiAccessRef.current.onstatechange = null;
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
      setActiveNotes(p => new Set(p).add(note));
    } else if (cmd === 0x80 || (cmd === 0x90 && velocity === 0)) {
      setActiveNotes(p => { const s = new Set(p); s.delete(note); return s; });
    } else if (cmd === 0xb0 && note === 64) {
      setSustain(velocity >= 64);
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
    } catch (err) { console.warn("MIDI parse failed", err); }
  }

  function pausePlayback() {
    if (!midiData) return;
    const elapsed = playbackRef.current.position + ((performance.now() - playbackRef.current.playingSince) / 1000) * playbackRef.current.speed;
    playbackRef.current.position = Math.min(elapsed, midiData.duration || 0);
    clearPlaybackTimers();
    setIsPlaying(false);
  }

  function stopPlayback() {
    clearPlaybackTimers();
    setIsPlaying(false);
    playbackRef.current.position = 0;
    setPlaybackProgress(0);
    setActiveNotes(new Set());
    setSustain(false);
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
        for (const ev of cc64) if (ev.time <= position) sustainAtPos = ev.value >= 64;
      }
      for (const note of track.notes) {
        const onT = note.time;
        const offT = note.time + note.duration;
        if (onT <= position && offT > position) currentlyActive.add(note.midi);
        if (onT >= position) {
          const onId = setTimeout(() => setActiveNotes(p => new Set(p).add(note.midi)), ((onT - position) * 1000) / speed);
          playbackRef.current.timers.push(onId);
        }
        if (offT >= position) {
          const offId = setTimeout(() => setActiveNotes(p => { const s = new Set(p); s.delete(note.midi); return s; }), ((offT - position) * 1000) / speed);
          playbackRef.current.timers.push(offId);
        }
      }
      if (cc64) {
        for (const ev of cc64) {
          if (ev.time >= position) {
            const ccId = setTimeout(() => setSustain(ev.value >= 64), ((ev.time - position) * 1000) / speed);
            playbackRef.current.timers.push(ccId);
          }
        }
      }
    }

    setSustain(sustainAtPos);
    setActiveNotes(currentlyActive);

    const progressId = setInterval(() => {
      const elapsed = playbackRef.current.position + ((performance.now() - playbackRef.current.playingSince) / 1000) * playbackRef.current.speed;
      const progress = midi.duration ? Math.min(1, elapsed / midi.duration) : 0;
      setPlaybackProgress(progress);
      if (elapsed >= (midi.duration || 0)) {
        clearPlaybackTimers();
        setIsPlaying(false);
      }
    }, 100);
    playbackRef.current.timers.push(progressId);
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
          for (const ev of cc64) if (ev.time <= clamped) sustainAtPos = ev.value >= 64;
        }
        for (const note of track.notes) {
          const onT = note.time;
          const offT = note.time + note.duration;
          if (onT <= clamped && offT > clamped) currentlyActive.add(note.midi);
        }
      }
      setSustain(sustainAtPos);
      setActiveNotes(currentlyActive);
    }
  }

  async function renderMidiToVideo() {
    if (!midiData) return;
    const fps = 30;
    const fade = 0.18;
    setRendering(true);
    setRenderProgress(0);

    const margin = 40;
    const keyboardWidth = whiteKeys.length * WHITE_WIDTH;
    const width = keyboardWidth + margin * 2;
    const height = WHITE_HEIGHT + 150;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(fps);
    const chunks = [];
    let recorder;
    try { recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9" }); }
    catch { recorder = new MediaRecorder(stream); }

    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };

    function getIntensity(noteMidi, timeSec) {
      let intensity = 0;
      for (const track of midiData.tracks) {
        for (const note of track.notes) {
          if (note.midi !== noteMidi) continue;
          const onT = note.time, offT = note.time + note.duration;
          if (timeSec >= onT && timeSec <= offT) intensity = Math.max(intensity, 1);
          else if (timeSec > offT && timeSec <= offT + fade) intensity = Math.max(intensity, 1 - (timeSec - offT) / fade);
        }
      }
      return intensity;
    }

    function drawFrame(timeSec) {
      ctx.fillStyle = "#020617"; // bg-zinc-950
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.font = "bold 24px Geist Sans, sans-serif";
      ctx.fillText("Studio Piano", margin, 45);

      ctx.fillStyle = "rgba(255,255,255,0.4)";
      ctx.font = "14px Geist Mono, monospace";
      ctx.fillText(`${formatTime(timeSec)} / ${formatTime(midiData.duration)}`, width - margin - 120, 45);

      whiteKeys.forEach((k, i) => {
        const x = margin + i * WHITE_WIDTH;
        const intensity = getIntensity(k.midi, timeSec);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x, 80, WHITE_WIDTH, WHITE_HEIGHT);
        ctx.strokeStyle = "#cbd5e1"; // zinc-300
        ctx.strokeRect(x, 80, WHITE_WIDTH, WHITE_HEIGHT);
        if (intensity > 0) {
          ctx.fillStyle = hexToRgba(highlightColor, intensity);
          ctx.fillRect(x + 1, 81, WHITE_WIDTH - 2, WHITE_HEIGHT - 2);
        }
      });

      blackKeys.forEach((k) => {
        const x = margin + k.whiteIndex * WHITE_WIDTH + WHITE_WIDTH - BLACK_WIDTH / 2;
        const intensity = getIntensity(k.midi, timeSec);
        ctx.fillStyle = "#0f172a"; // zinc-900
        ctx.fillRect(x, 80, BLACK_WIDTH, BLACK_HEIGHT);
        if (intensity > 0) {
          ctx.fillStyle = hexToRgba(highlightColor, intensity);
          ctx.fillRect(x + 1, 81, BLACK_WIDTH - 2, BLACK_HEIGHT - 2);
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
      const blob = new Blob(chunks, { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${midiFileName || "piano-visual"}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    };
  }

  const whiteKeys = [];
  const blackKeys = [];
  let whiteIndex = 0;
  for (let midi = MIDI_START; midi <= MIDI_END; midi++) {
    if (isBlackKey(midi)) blackKeys.push({ midi, whiteIndex });
    else { whiteKeys.push({ midi, index: whiteIndex, name: midiToNoteName(midi) }); whiteIndex++; }
  }

  const currentTime = midiData ? playbackRef.current.position + (isPlaying ? ((performance.now() - playbackRef.current.playingSince) / 1000) * playbackRef.current.speed : 0) : 0;

  return (
    <div className="flex flex-col min-h-screen font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-8 py-4 border-b border-zinc-800 bg-zinc-950/50 backdrop-blur-xl sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center shadow-[0_0_20px_rgba(249,115,22,0.3)]">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></svg>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">Studio Piano</h1>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest">Accent</span>
            <div className="relative w-6 h-6 rounded-full border border-zinc-700 overflow-hidden cursor-pointer shadow-inner">
              <input
                type="color"
                value={highlightColor}
                onChange={(e) => setHighlightColor(e.target.value)}
                className="absolute inset-0 w-full h-full scale-150 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <div className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider border ${midiConnected ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-500' : 'bg-zinc-800 border-zinc-700 text-zinc-500'}`}>
              {midiConnected ? 'MIDI Active' : 'No MIDI'}
            </div>
            <div className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider border ${sustain ? 'bg-orange-500/10 border-orange-500/50 text-orange-500' : 'bg-zinc-800 border-zinc-700 text-zinc-500'}`}>
              Sustain
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-8 gap-12 max-w-7xl mx-auto w-full">
        {/* Visualization Area */}
        <div className="relative group">
          <div className="absolute -inset-1 bg-gradient-to-r from-orange-500 to-amber-500 rounded-2xl blur opacity-10 group-hover:opacity-20 transition duration-1000 group-hover:duration-200"></div>
          <div className="relative glass-panel p-6 shadow-2xl">
            <div className="relative overflow-x-auto pb-4 scrollbar-hide" style={{ width: 'fit-content', maxWidth: '100vw' }}>
              <div className="relative" style={{ width: whiteKeys.length * WHITE_WIDTH, height: WHITE_HEIGHT }}>
                {whiteKeys.map((k, i) => {
                  const isActive = activeNotes.has(k.midi);
                  return (
                    <div
                      key={k.midi}
                      className={`piano-key-white active:scale-95 ${isActive ? 'active' : ''}`}
                      style={{
                        position: 'absolute',
                        left: i * WHITE_WIDTH,
                        width: WHITE_WIDTH - 1,
                        height: WHITE_HEIGHT,
                        borderRadius: '0 0 4px 4px',
                        borderWidth: '1px',
                      }}
                    >
                      <span className={`absolute bottom-2 left-0 right-0 text-center text-[9px] font-bold pointer-events-none transition-opacity ${isActive ? 'text-white/90' : 'text-zinc-400 opacity-40'}`}>
                        {isActive ? NOTE_NAMES[k.midi % 12] : k.name}
                      </span>
                    </div>
                  );
                })}

                {blackKeys.map((k) => {
                  const isActive = activeNotes.has(k.midi);
                  return (
                    <div
                      key={k.midi}
                      className={`piano-key-black active:scale-95 ${isActive ? 'active' : ''}`}
                      style={{
                        left: k.whiteIndex * WHITE_WIDTH - BLACK_WIDTH / 2,
                        width: BLACK_WIDTH,
                        height: BLACK_HEIGHT,
                        borderWidth: '1px',
                      }}
                    >
                      <span className={`absolute bottom-2 left-0 right-0 text-center text-[8px] font-bold pointer-events-none ${isActive ? 'text-white/90' : 'text-zinc-600'}`}>
                        {isActive ? NOTE_NAMES[k.midi % 12].replace("#", "♯") : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Controls Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
          {/* File & Export */}
          <div className="glass-panel p-5 flex flex-col gap-4">
            <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-orange-500"></span>
              Session
            </h3>
            <label className="group relative flex flex-col items-center justify-center p-4 border-2 border-dashed border-zinc-800 hover:border-orange-500/50 rounded-xl cursor-pointer transition-all bg-zinc-900/50 hover:bg-orange-500/5">
              <input type="file" accept=".mid,.midi,audio/midi" onChange={handleFileUpload} className="hidden" />
              <div className="flex flex-col items-center gap-2">
                <div className="p-2 rounded-full bg-zinc-800 text-zinc-400 group-hover:text-orange-500 group-hover:scale-110 transition-all">
                  <UploadIcon />
                </div>
                <div className="text-center">
                  <p className="text-sm font-medium text-zinc-300">{midiFileName || 'Import MIDI File'}</p>
                  <p className="text-[10px] text-zinc-500">Drag & drop or click to browse</p>
                </div>
              </div>
            </label>
            <button
              disabled={!midiData || rendering}
              onClick={renderMidiToVideo}
              className="glass-button w-full text-sm py-3"
            >
              <ExportIcon />
              {rendering ? `Rendering ${Math.round((renderProgress || 0) * 100)}%...` : 'Export Visualization'}
            </button>
          </div>

          {/* Transport */}
          <div className="glass-panel p-5 flex flex-col gap-4">
            <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
              Transport
            </h3>
            <div className="flex items-center justify-between font-mono">
              <div className="flex flex-col">
                <span className="text-3xl font-bold text-white leading-none">
                  {formatTime(currentTime)}
                </span>
                <span className="text-[10px] text-zinc-500 mt-1">TIME POSITION</span>
              </div>
              <div className="text-right">
                <span className="text-xl font-bold text-zinc-400 leading-none">
                  {midiData ? formatTime(midiData.duration) : '--:--'}
                </span>
                <p className="text-[10px] text-zinc-500 mt-1">TOTAL DURATION</p>
              </div>
            </div>

            <div className="space-y-4">
              <input
                type="range"
                min={0}
                max={midiData?.duration || 1}
                step={0.01}
                value={(midiData?.duration || 0) * playbackProgress}
                onChange={(e) => seekTo(parseFloat(e.target.value))}
                className="w-full"
              />
              <div className="flex gap-2">
                {!isPlaying ? (
                  <button onClick={() => seekTo(playbackRef.current.position)} className="glass-button-primary flex-1">
                    <PlayIcon /> Play
                  </button>
                ) : (
                  <button onClick={pausePlayback} className="glass-button flex-1">
                    <PauseIcon /> Pause
                  </button>
                )}
                <button onClick={stopPlayback} className="glass-button p-2.5">
                  <StopIcon />
                </button>
              </div>
            </div>
          </div>

          {/* Info & Tips */}
          <div className="glass-panel p-5 flex flex-col gap-4">
            <h3 className="text-xs font-bold text-zinc-500 uppercase tracking-widest flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
              Details
            </h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs py-2 border-b border-zinc-800">
                <span className="text-zinc-500">Format</span>
                <span className="text-zinc-300 font-mono">MIDI TYPE 1</span>
              </div>
              <div className="flex items-center justify-between text-xs py-2 border-b border-zinc-800">
                <span className="text-zinc-500">Tracks</span>
                <span className="text-zinc-300 font-mono">{midiData?.tracks.length || 0} Tracks</span>
              </div>
              <div className="flex items-center justify-between text-xs py-2">
                <span className="text-zinc-500">Resolution</span>
                <span className="text-zinc-300 font-mono">480 PPQ</span>
              </div>
            </div>
            <div className="mt-auto p-3 rounded-lg bg-zinc-950/50 border border-zinc-800">
              <p className="text-[10px] leading-relaxed text-zinc-500">
                Connect your MIDI keyboard to play in real-time. Use the export tool to record high-quality visual sequences.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-8 py-6 text-center">
        <p className="text-[10px] font-mono text-zinc-600 uppercase tracking-[0.2em]">
          &copy; 2026 Studio Piano Visualizer &bull; Built with React & Tailwind
        </p>
      </footer>
    </div>
  );
}
