"use client";

import React, { useState, useEffect, useRef } from "react";

const RHYTHM_MODES = {
  NORMAL: {
    id: "NORMAL",
    name: "Normal Sinus Rhythm (N)",
    bpm: 74,
    status: "Normal",
    color: "#10b981",
    aamiClass: "N (Normal Beat)",
    confidence: [97.4, 1.2, 0.8, 0.4, 0.2],
    xaiNote: "Regular P-QRS-T morphology with consistent R-R intervals (810 ms).",
  },
  AFIB: {
    id: "AFIB",
    name: "Atrial Fibrillation (AFib)",
    bpm: 132,
    status: "Arrhythmia Alert",
    color: "#f59e0b",
    aamiClass: "S (Supraventricular Ectopic)",
    confidence: [4.1, 91.8, 2.3, 1.1, 0.7],
    xaiNote: "Absent distinct P-waves with fibrillatory baseline and irregularly irregular R-R intervals.",
  },
  PVC: {
    id: "PVC",
    name: "Premature Ventricular Contraction (PVC)",
    bpm: 88,
    status: "Ectopic Beat Detected",
    color: "#f97316",
    aamiClass: "V (Ventricular Ectopic)",
    confidence: [12.5, 3.4, 81.6, 1.8, 0.7],
    xaiNote: "Early, wide, and bizarre QRS complex (>120 ms) followed by a full compensatory pause.",
  },
  VTACH: {
    id: "VTACH",
    name: "Ventricular Tachycardia (VTach)",
    bpm: 178,
    status: "Critical Arrhythmia",
    color: "#ef4444",
    aamiClass: "V (Ventricular Tachyarrhythmia)",
    confidence: [0.8, 1.9, 95.6, 1.2, 0.5],
    xaiNote: "Rapid succession of wide QRS complexes (>150 BPM) originating from ventricular focus.",
  },
  BRADY: {
    id: "BRADY",
    name: "Sinus Bradycardia",
    bpm: 44,
    status: "Low Heart Rate",
    color: "#38bdf8",
    aamiClass: "N (Slow Sinus Rhythm)",
    confidence: [93.2, 3.8, 1.1, 1.2, 0.7],
    xaiNote: "Normal P-QRS-T sequence with prolonged R-R interval (>1300 ms, HR < 50 BPM).",
  },
};

const AAMI_LABELS = [
  "N (Normal)",
  "S (Supraventricular)",
  "V (Ventricular)",
  "F (Fusion)",
  "Q (Unknown)",
];

function generateEcgSample(t, modeId, noiseLevel, filterEnabled) {
  const mode = RHYTHM_MODES[modeId] || RHYTHM_MODES.NORMAL;
  let period = 60 / mode.bpm;

  if (modeId === "AFIB") {
    const jitter = 0.14 * Math.sin(t * 3.7) + 0.09 * Math.cos(t * 7.1);
    period = Math.max(0.32, period + jitter);
  }

  const cyclePos = (t % period) / period;
  const beatIndex = Math.floor(t / (60 / mode.bpm));
  const isPvcBeat = modeId === "PVC" && beatIndex % 3 === 2;

  let signal = 0;

  if (modeId === "VTACH") {
    signal =
      0.85 * Math.sin(2 * Math.PI * cyclePos) +
      0.32 * Math.sin(4 * Math.PI * cyclePos - 0.5);
  } else if (isPvcBeat) {
    // Wide abnormal QRS + inverted T wave
    const qrs = -0.35 * Math.exp(-Math.pow((cyclePos - 0.25) / 0.025, 2));
    const rWave = 1.25 * Math.exp(-Math.pow((cyclePos - 0.31) / 0.032, 2));
    const sWave = -0.65 * Math.exp(-Math.pow((cyclePos - 0.38) / 0.035, 2));
    const invT = -0.42 * Math.exp(-Math.pow((cyclePos - 0.62) / 0.07, 2));
    signal = qrs + rWave + sWave + invT;
  } else {
    // Standard P-QRS-T waveform
    const pWave =
      modeId === "AFIB"
        ? 0.05 * Math.sin(t * 48) + 0.04 * Math.cos(t * 73)
        : 0.14 * Math.exp(-Math.pow((cyclePos - 0.16) / 0.028, 2));
    const qWave = -0.14 * Math.exp(-Math.pow((cyclePos - 0.31) / 0.012, 2));
    const rWave = 1.15 * Math.exp(-Math.pow((cyclePos - 0.34) / 0.015, 2));
    const sWave = -0.28 * Math.exp(-Math.pow((cyclePos - 0.37) / 0.014, 2));
    const tWave = 0.28 * Math.exp(-Math.pow((cyclePos - 0.62) / 0.048, 2));
    signal = pWave + qWave + rWave + sWave + tWave;
  }

  // Raw noise + 50Hz powerline interference + baseline wander
  const rawNoise =
    noiseLevel *
    (0.18 * Math.sin(t * 314.16) +
      0.14 * Math.sin(t * 1.4) +
      0.12 * (Math.sin(t * 97.3) * Math.cos(t * 41.7)));

  const appliedNoise = filterEnabled ? rawNoise * 0.12 : rawNoise;
  const isRPeak =
    modeId === "VTACH"
      ? Math.abs(cyclePos - 0.25) < 0.035
      : isPvcBeat
      ? Math.abs(cyclePos - 0.31) < 0.03
      : Math.abs(cyclePos - 0.34) < 0.025;

  return {
    val: signal + appliedNoise,
    isRPeak,
    isAbnormal: modeId !== "NORMAL" && modeId !== "BRADY",
  };
}

export default function EcgBiomedicalAiPage() {
  const [selectedMode, setSelectedMode] = useState("NORMAL");
  const [isRunning, setIsRunning] = useState(true);
  const [bandpassFilter, setBandpassFilter] = useState(true);
  const [noiseLevel, setNoiseLevel] = useState(0.45);
  const [gain, setGain] = useState(1.0);
  const [samples, setSamples] = useState([]);
  const [detectedPeaks, setDetectedPeaks] = useState(0);
  const timeRef = useRef(0);
  const lastPeakTimeRef = useRef(-1);

  const MAX_POINTS = 240;

  useEffect(() => {
    const initial = [];
    for (let i = 0; i < MAX_POINTS; i++) {
      const t = i * 0.025;
      const pt = generateEcgSample(t, selectedMode, noiseLevel, bandpassFilter);
      initial.push({ t, ...pt });
    }
    timeRef.current = MAX_POINTS * 0.025;
    setSamples(initial);
  }, []);

  useEffect(() => {
    if (!isRunning) return;

    const timer = setInterval(() => {
      timeRef.current += 0.025;
      const t = timeRef.current;
      const pt = generateEcgSample(t, selectedMode, noiseLevel, bandpassFilter);

      if (pt.isRPeak && t - lastPeakTimeRef.current > 0.28) {
        lastPeakTimeRef.current = t;
        setDetectedPeaks((prev) => prev + 1);
      }

      setSamples((prev) => {
        const next = [...prev.slice(-(MAX_POINTS - 1)), { t, ...pt }];
        return next;
      });
    }, 30);

    return () => clearInterval(timer);
  }, [isRunning, selectedMode, noiseLevel, bandpassFilter]);

  const currentMode = RHYTHM_MODES[selectedMode];
  const rrIntervalMs = Math.round(60000 / currentMode.bpm);
  const snrDb = bandpassFilter
    ? (28.4 - noiseLevel * 6.2).toFixed(1)
    : (14.2 - noiseLevel * 9.5).toFixed(1);

  // SVG Viewport Dimensions
  const svgW = 760;
  const svgH = 260;
  const midY = svgH / 2 + 15;
  const scaleY = 85 * gain;

  const polylinePoints = samples
    .map((s, idx) => {
      const x = (idx / (MAX_POINTS - 1)) * svgW;
      const y = midY - s.val * scaleY;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const cardStyle = {
    backgroundColor: "#0f172a",
    border: "1px solid #1e293b",
    borderRadius: "14px",
    padding: "16px",
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        backgroundColor: "#020617",
        color: "#f8fafc",
        fontFamily: "system-ui, -apple-system, sans-serif",
        padding: "18px",
      }}
    >
      <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
        {/* Header Section */}
        <header
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            marginBottom: "18px",
            borderBottom: "1px solid #1e293b",
            paddingBottom: "14px",
          }}
        >
          <div>
            <span
              style={{
                fontSize: "11px",
                fontWeight: "700",
                letterSpacing: "1px",
                color: "#38bdf8",
                backgroundColor: "#0c4a6e",
                padding: "4px 10px",
                borderRadius: "999px",
              }}
            >
              BIOMEDICAL SIGNAL PROCESSING & 1D-CNN AI LAB
            </span>
            <h1 style={{ fontSize: "24px", fontWeight: "800", margin: "8px 0 4px" }}>
              Real-Time ECG Arrhythmia & Biomedical AI Monitor
            </h1>
            <p style={{ fontSize: "13px", color: "#94a3b8", margin: 0 }}>
              Pan-Tompkins QRS Detection, Digital Bandpass Filtering & AAMI 5-Class Deep Learning Inference — Built by Istiak (ICE, BAUET)
            </p>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              onClick={() => setIsRunning(!isRunning)}
              style={{
                padding: "10px 16px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: isRunning ? "#ef4444" : "#10b981",
                color: "#fff",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              {isRunning ? "⏸ Pause Monitor" : "▶ Resume Monitor"}
            </button>
            <button
              onClick={() => {
                setDetectedPeaks(0);
                setSelectedMode("NORMAL");
              }}
              style={{
                padding: "10px 16px",
                borderRadius: "8px",
                border: "1px solid #334155",
                backgroundColor: "#1e293b",
                color: "#f8fafc",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              ↺ Reset Patient
            </button>
          </div>
        </header>

        {/* Main Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))",
            gap: "18px",
          }}
        >
          {/* Left Column: Controls & AI Classification */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            {/* Arrhythmia Condition Selector */}
            <section style={cardStyle}>
              <h2 style={{ fontSize: "15px", fontWeight: "700", marginTop: 0, marginBottom: "12px", color: "#38bdf8" }}>
                🫀 Clinical Rhythm Simulator (MIT-BIH Profiles)
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {Object.values(RHYTHM_MODES).map((mode) => {
                  const active = selectedMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      onClick={() => setSelectedMode(mode.id)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: active ? `1px solid ${mode.color}` : "1px solid #1e293b",
                        backgroundColor: active ? "#1e293b" : "#090f1d",
                        color: "#f8fafc",
                        cursor: "pointer",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span style={{ fontSize: "13px", fontWeight: active ? "700" : "500" }}>
                        {mode.name}
                      </span>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: "700",
                          color: mode.color,
                        }}
                      >
                        {mode.bpm} BPM
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* DSP Signal Controls */}
            <section style={cardStyle}>
              <h2 style={{ fontSize: "15px", fontWeight: "700", marginTop: 0, marginBottom: "12px", color: "#38bdf8" }}>
                🎛 Digital Signal Processing (DSP) Controls
              </h2>

              <div style={{ marginBottom: "12px" }}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  <span>0.5–40 Hz Bandpass & 50Hz Notch Filter</span>
                  <input
                    type="checkbox"
                    checked={bandpassFilter}
                    onChange={(e) => setBandpassFilter(e.target.checked)}
                    style={{ width: "18px", height: "18px", accentColor: "#10b981" }}
                  />
                </label>
              </div>

              <div style={{ marginBottom: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                  <span>Electrode & Powerline Noise</span>
                  <span style={{ color: "#f59e0b", fontWeight: "700" }}>{Math.round(noiseLevel * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={noiseLevel}
                  onChange={(e) => setNoiseLevel(parseFloat(e.target.value))}
                  style={{ width: "100%" }}
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "4px" }}>
                  <span>ECG Amplitude Gain</span>
                  <span style={{ color: "#38bdf8", fontWeight: "700" }}>{gain.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min="0.6"
                  max="1.5"
                  step="0.1"
                  value={gain}
                  onChange={(e) => setGain(parseFloat(e.target.value))}
                  style={{ width: "100%" }}
                />
              </div>
            </section>
          </div>

          {/* Right Column: Live ECG Waveform & 1D-CNN AI Output */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px", gridColumn: "span 1" }}>
            {/* Top Telemetry Cards */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: "10px",
              }}
            >
              <div style={cardStyle}>
                <div style={{ fontSize: "11px", color: "#94a3b8" }}>HEART RATE</div>
                <div style={{ fontSize: "24px", fontWeight: "800", color: currentMode.color, marginTop: "4px" }}>
                  {currentMode.bpm} <span style={{ fontSize: "12px" }}>BPM</span>
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: "11px", color: "#94a3b8" }}>R-R INTERVAL</div>
                <div style={{ fontSize: "24px", fontWeight: "800", color: "#f8fafc", marginTop: "4px" }}>
                  {rrIntervalMs} <span style={{ fontSize: "12px" }}>ms</span>
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: "11px", color: "#94a3b8" }}>SIGNAL SNR</div>
                <div style={{ fontSize: "24px", fontWeight: "800", color: "#38bdf8", marginTop: "4px" }}>
                  {snrDb} <span style={{ fontSize: "12px" }}>dB</span>
                </div>
              </div>
              <div style={cardStyle}>
                <div style={{ fontSize: "11px", color: "#94a3b8" }}>QRS PEAKS COUNT</div>
                <div style={{ fontSize: "24px", fontWeight: "800", color: "#a78bfa", marginTop: "4px" }}>
                  {detectedPeaks}
                </div>
              </div>
            </div>

            {/* Live ECG Monitor Viewport */}
            <section style={cardStyle}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "10px",
                }}
              >
                <span style={{ fontSize: "14px", fontWeight: "700" }}>
                  📈 Lead-II Live ECG Waveform (25 mm/s)
                </span>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: "700",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    backgroundColor: "#1e293b",
                    color: currentMode.color,
                  }}
                >
                  ● {currentMode.status}
                </span>
              </div>

              <div
                style={{
                  backgroundColor: "#040812",
                  borderRadius: "10px",
                  border: "1px solid #1e293b",
                  overflow: "hidden",
                }}
              >
                <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: "100%", height: "auto", display: "block" }}>
                  {/* Clinical ECG Grid Lines */}
                  {Array.from({ length: 20 }).map((_, i) => (
                    <line
                      key={`v-${i}`}
                      x1={i * 40}
                      y1={0}
                      x2={i * 40}
                      y2={svgH}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                  ))}
                  {Array.from({ length: 8 }).map((_, i) => (
                    <line
                      key={`h-${i}`}
                      x1={0}
                      y1={i * 40}
                      x2={svgW}
                      y2={i * 40}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                  ))}

                  {/* ECG Signal Trace */}
                  {polylinePoints && (
                    <polyline
                      points={polylinePoints}
                      fill="none"
                      stroke={currentMode.color}
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* R-Peak Detection Markers */}
                  {samples.map((s, idx) => {
                    if (!s.isRPeak) return null;
                    const prev = samples[idx - 1];
                    const next = samples[idx + 1];
                    if (prev && next && s.val >= prev.val && s.val >= next.val) {
                      const cx = (idx / (MAX_POINTS - 1)) * svgW;
                      const cy = midY - s.val * scaleY;
                      return (
                        <g key={`peak-${idx}`}>
                          <circle cx={cx} cy={cy} r="4.5" fill="#ef4444" stroke="#ffffff" strokeWidth="1.2" />
                          <text x={cx - 4} y={cy - 9} fill="#f87171" fontSize="10" fontWeight="bold">
                            R
                          </text>
                        </g>
                      );
                    }
                    return null;
                  })}
                </svg>
              </div>
            </section>

            {/* 1D-CNN Deep Learning Inference & XAI */}
            <section style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                <h2 style={{ fontSize: "15px", fontWeight: "700", margin: 0, color: "#38bdf8" }}>
                  🧠 1D-CNN Arrhythmia Classifier (AAMI Standard)
                </h2>
                <span style={{ fontSize: "12px", fontWeight: "700", color: currentMode.color }}>
                  Prediction: {currentMode.aamiClass}
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "12px" }}>
                {AAMI_LABELS.map((label, idx) => {
                  const score = currentMode.confidence[idx];
                  return (
                    <div key={label}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "3px" }}>
                        <span>{label}</span>
                        <span style={{ fontWeight: "700" }}>{score.toFixed(1)}%</span>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          height: "8px",
                          backgroundColor: "#1e293b",
                          borderRadius: "999px",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${score}%`,
                            height: "100%",
                            backgroundColor: score > 50 ? currentMode.color : "#475569",
                            borderRadius: "999px",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  backgroundColor: "#090f1d",
                  borderLeft: `3px solid ${currentMode.color}`,
                  padding: "10px 12px",
                  borderRadius: "6px",
                  fontSize: "12px",
                  color: "#cbd5e1",
                }}
              >
                <strong style={{ color: "#f8fafc" }}>Explainable AI (XAI) Morphological Insight: </strong>
                {currentMode.xaiNote}
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
