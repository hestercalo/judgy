import React, { useEffect, useRef, useState } from 'react';
import { db } from '../firebase';
import { ref, set, onValue } from 'firebase/database';

const DEFAULT_COLORS = [
  { name: 'Ink Black', hex: '#18181b' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Orange', hex: '#f97316' },
  { name: 'Judgy Gold', hex: '#ffd21f' },
  { name: 'Green', hex: '#10b981' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Judgy Purple', hex: '#8c52ff' },
  { name: 'Hot Pink', hex: '#ec4899' },
];

const PALETTE_NAMES = {
  '#000000': 'Ink Black',
  '#18181b': 'Ink Black',
  '#ef4444': 'Red',
  '#f97316': 'Orange',
  '#ffd21f': 'Judgy Gold',
  '#16a34a': 'Green',
  '#10b981': 'Green',
  '#2563eb': 'Blue',
  '#8c52ff': 'Judgy Purple',
  '#ec4899': 'Hot Pink',
};

const MAX_STROKES = 80;
const MIN_POINT_DIST = 0.01;

function normalizePalette(palette) {
  if (!Array.isArray(palette) || palette.length === 0) {
    return DEFAULT_COLORS;
  }
  return palette.map((entry, idx) => {
    if (typeof entry === 'string') {
      return {
        name: PALETTE_NAMES[entry.toLowerCase()] || `Color ${idx + 1}`,
        hex: entry,
      };
    }
    return {
      name: entry?.name || `Color ${idx + 1}`,
      hex: entry?.hex || DEFAULT_COLORS[0].hex,
    };
  });
}

export default function JudgeDrawPad({
  roomCode,
  mode = 'viewer', // 'judge' | 'viewer'
  judgeName = 'Judge',
  width = 360,
  height = 248,
  palette = null,
  onStrokeStart = null,
}) {
  const colors = normalizePalette(palette);
  const canvasRef = useRef(null);
  const [strokes, setStrokes] = useState([]);
  const [activeColor, setActiveColor] = useState(colors[0].hex);

  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef(null);
  const strokesRef = useRef([]);
  const lastFlushRef = useRef(0);

  useEffect(() => {
    if (!colors.some((c) => c.hex === activeColor)) {
      setActiveColor(colors[0].hex);
    }
  }, [colors, activeColor]);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    if (!roomCode) return;
    const drawRef = ref(db, `rooms/${roomCode}/drawing`);
    const unsubscribe = onValue(drawRef, (snapshot) => {
      const val = snapshot.val();
      const incoming = Array.isArray(val?.strokes) ? val.strokes : [];

      if (mode === 'judge' && isDrawingRef.current) return;
      setStrokes(incoming);
    });
    return () => unsubscribe();
  }, [roomCode, mode]);

  const redrawCanvas = (baseStrokes, activeStroke = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, cw, ch);

    const allToDraw = activeStroke ? [...baseStrokes, activeStroke] : baseStrokes;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of allToDraw) {
      if (!stroke || !Array.isArray(stroke.points) || stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color || '#18181b';
      ctx.fillStyle = stroke.color || '#18181b';
      ctx.lineWidth = stroke.width || 5.5;

      const pts = stroke.points;
      if (pts.length === 1) {
        const [nx, ny] = pts[0];
        ctx.beginPath();
        ctx.arc(nx * cw, ny * ch, (stroke.width || 5.5) / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0][0] * cw, pts[0][1] * ch);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0] * cw, pts[i][1] * ch);
      }
      ctx.stroke();
    }
  };

  useEffect(() => {
    redrawCanvas(strokes, currentStrokeRef.current);
  }, [strokes, width, height]);

  const pushStrokesToFirebase = async (nextStrokes) => {
    if (!roomCode) return;
    try {
      await set(ref(db, `rooms/${roomCode}/drawing`), {
        strokes: nextStrokes.slice(-MAX_STROKES),
        updatedAt: Date.now(),
      });
    } catch (err) {
      console.error('Error syncing drawing:', err);
    }
  };

  const getNormalizedPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / (rect.width || 1)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / (rect.height || 1)));
    return [Number(x.toFixed(4)), Number(y.toFixed(4))];
  };

  const handlePointerDown = (e) => {
    if (mode !== 'judge') return;
    if (strokesRef.current.length >= MAX_STROKES) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    if (typeof onStrokeStart === 'function') {
      onStrokeStart();
    }

    const pt = getNormalizedPoint(e);
    isDrawingRef.current = true;
    currentStrokeRef.current = {
      color: activeColor,
      width: 5.5,
      points: [pt],
    };
    lastFlushRef.current = Date.now();
    redrawCanvas(strokesRef.current, currentStrokeRef.current);
  };

  const handlePointerMove = (e) => {
    if (mode !== 'judge' || !isDrawingRef.current || !currentStrokeRef.current) return;
    e.preventDefault();

    const pt = getNormalizedPoint(e);
    const pts = currentStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    const dist = prev ? Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) : 1;

    if (dist >= MIN_POINT_DIST) {
      pts.push(pt);
      redrawCanvas(strokesRef.current, currentStrokeRef.current);

      const now = Date.now();
      if (now - lastFlushRef.current > 110) {
        lastFlushRef.current = now;
        const previewList = [...strokesRef.current, currentStrokeRef.current];
        pushStrokesToFirebase(previewList);
      }
    }
  };

  const finishStroke = async (e) => {
    if (mode !== 'judge' || !isDrawingRef.current) return;
    if (e) {
      e.preventDefault();
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }

    isDrawingRef.current = false;
    const finished = currentStrokeRef.current;
    currentStrokeRef.current = null;

    if (finished && finished.points.length > 0) {
      const updated = [...strokesRef.current, finished].slice(-MAX_STROKES);
      setStrokes(updated);
      redrawCanvas(updated, null);
      await pushStrokesToFirebase(updated);
    } else {
      redrawCanvas(strokesRef.current, null);
    }
  };

  const handleUndo = async () => {
    if (mode !== 'judge' || strokesRef.current.length === 0) return;
    const updated = strokesRef.current.slice(0, -1);
    setStrokes(updated);
    await pushStrokesToFirebase(updated);
  };

  const handleClear = async () => {
    if (mode !== 'judge') return;
    setStrokes([]);
    currentStrokeRef.current = null;
    isDrawingRef.current = false;
    await pushStrokesToFirebase([]);
  };

  const hasAnyDrawing = strokes.length > 0;
  const internalCanvasWidth = Math.max(240, width - 32);
  const internalCanvasHeight = Math.max(115, height - (mode === 'judge' ? 92 : 58));

  return (
    <div
      style={{
        width: `${width}px`,
        height: `${height}px`,
        maxWidth: '100%',
        backgroundColor: '#191526',
        border: '4px solid #000000',
        borderRadius: '24px',
        boxShadow: '6px 6px 0px #000000, 0 0 28px rgba(255, 210, 31, 0.35)',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '10px',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Header & Action Buttons */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: '12px',
            fontWeight: 900,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: '#d8b4fe',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {mode === 'judge' ? '🎨 JUDGE SKETCHPAD' : `🎨 ${judgeName}'S HINT`}
        </span>

        {mode === 'judge' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={handleUndo}
              disabled={!hasAnyDrawing}
              style={{
                padding: '4px 10px',
                borderRadius: '9px',
                border: '2px solid #000000',
                backgroundColor: '#27272a',
                color: '#f4f4f5',
                fontSize: '10px',
                fontWeight: 900,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                boxShadow: '2px 2px 0px #000000',
                opacity: hasAnyDrawing ? 1 : 0.4,
                cursor: hasAnyDrawing ? 'pointer' : 'default',
              }}
            >
              UNDO
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasAnyDrawing}
              style={{
                padding: '4px 10px',
                borderRadius: '9px',
                border: '2px solid #000000',
                backgroundColor: '#e11d48',
                color: '#ffffff',
                fontSize: '10px',
                fontWeight: 900,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                boxShadow: '2px 2px 0px #000000',
                opacity: hasAnyDrawing ? 1 : 0.4,
                cursor: hasAnyDrawing ? 'pointer' : 'default',
              }}
            >
              CLEAR
            </button>
          </div>
        )}
      </div>

      {/* Drawing Canvas */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          width: '100%',
          borderRadius: '14px',
          border: '3px solid #000000',
          backgroundColor: '#fffdf7',
          boxShadow: '2px 2px 0px #000000',
          overflow: 'hidden',
        }}
      >
        <canvas
          ref={canvasRef}
          width={internalCanvasWidth}
          height={internalCanvasHeight}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            userSelect: 'none',
            cursor: mode === 'judge' ? 'crosshair' : 'default',
            touchAction: mode === 'judge' ? 'none' : 'auto',
            pointerEvents: mode === 'judge' ? 'auto' : 'none',
          }}
        />
        {mode === 'viewer' && !hasAnyDrawing && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <span
              style={{
                fontSize: '11px',
                fontWeight: 900,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                color: '#a1a1aa',
              }}
            >
              NO SKETCH YET
            </span>
          </div>
        )}
      </div>

      {/* Color-Coded Ink Selector */}
      {mode === 'judge' && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#111116',
            border: '2px solid #000000',
            borderRadius: '12px',
            padding: '6px 12px',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              fontSize: '10px',
              fontWeight: 900,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: '#a1a1aa',
            }}
          >
            INK
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {colors.map((c) => {
              const selected = activeColor === c.hex;
              return (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setActiveColor(c.hex)}
                  title={c.name}
                  aria-label={`Select ${c.name} pen`}
                  style={{
                    width: '24px',
                    height: '24px',
                    minWidth: '24px',
                    minHeight: '24px',
                    padding: 0,
                    borderRadius: '9999px',
                    backgroundColor: c.hex,
                    border: selected ? '3px solid #ffffff' : '2px solid #ffffff',
                    outline: '2px solid #000000',
                    boxShadow: selected
                      ? '0 0 10px rgba(140, 82, 255, 0.92)'
                      : '1px 2px 0px #000000',
                    transform: selected ? 'scale(1.16)' : 'scale(1)',
                    transition: 'transform 120ms ease, box-shadow 120ms ease',
                    cursor: 'pointer',
                  }}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}