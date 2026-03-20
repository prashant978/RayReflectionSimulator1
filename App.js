import { useState, useRef, useEffect, useCallback } from "react";

const W = 800, H = 500;
const v = (x, y) => ({ x, y });
const add = (a, b) => v(a.x + b.x, a.y + b.y);
const sub = (a, b) => v(a.x - b.x, a.y - b.y);
const scale = (a, t) => v(a.x * t, a.y * t);
const dot = (a, b) => a.x * b.x + a.y * b.y;
const norm = (a) => { const l = Math.sqrt(dot(a, a)) || 1; return v(a.x / l, a.y / l); };
const reflect = (d, n) => sub(d, scale(n, 2 * dot(d, n)));

function refract(d, n, n1, n2) {
  const r = n1 / n2, ci = -dot(n, d), s2 = r * r * (1 - ci * ci);
  if (s2 > 1) return null;
  return add(scale(d, r), scale(n, r * ci - Math.sqrt(1 - s2)));
}

function hitCircle(ro, rd, c) {
  const oc = sub(ro, c), b = dot(oc, rd);
  const d = b * b - dot(oc, oc) + c.r * c.r;
  if (d < 0) return null;
  const t = -b - Math.sqrt(d);
  if (t < 0.001) return null;
  const pt = add(ro, scale(rd, t));
  const inside = dot(oc, oc) < c.r * c.r;
  const n = norm(sub(pt, c));
  return { t, pt, n: inside ? scale(n, -1) : n, inside, obj: c };
}

function hitLine(ro, rd, s) {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
  const dn = rd.x * dy - rd.y * dx;
  if (Math.abs(dn) < 1e-10) return null;
  const tx = s.x1 - ro.x, ty = s.y1 - ro.y;
  const t = (tx * dy - ty * dx) / dn, u = (tx * rd.y - ty * rd.x) / dn;
  if (t < 0.001 || u < 0 || u > 1) return null;
  const pt = add(ro, scale(rd, t));
  const n = norm(v(-dy, dx));
  const aligned = dot(n, rd) < 0;
  return { t, pt, n: aligned ? n : scale(n, -1), inside: !aligned, obj: s };
}

function closest(ro, rd, objs) {
  return objs.reduce((best, obj) => {
    const h = obj.type === "circle" ? hitCircle(ro, rd, obj) : hitLine(ro, rd, obj);
    return h && (!best || h.t < best.t) ? h : best;
  }, null);
}

function trace(ro, rd, objs, depth = 0, max = 8) {
  if (depth > max) return [];
  const hit = closest(ro, rd, objs);
  if (!hit) return [{ from: ro, to: add(ro, scale(rd, 2000)), depth, type: "miss" }];
  const segs = [{ from: ro, to: hit.pt, depth, type: "ray" }];
  const { obj } = hit;
  if (obj.material === "mirror") {
    segs.push(...trace(hit.pt, reflect(rd, hit.n), objs, depth + 1, max)
      .map(s => ({ ...s, type: "reflect" })));
  } else if (obj.material === "glass" || obj.material === "water") {
    segs.push(...trace(hit.pt, reflect(rd, hit.n), objs, depth + 1, max)
      .map(s => ({ ...s, type: "reflect", faint: true })));
    const n1 = hit.inside ? obj.ior : 1, n2 = hit.inside ? 1 : obj.ior;
    const td = refract(rd, hit.n, n1, n2);
    if (td) segs.push(...trace(hit.pt, td, objs, depth + 1, max)
      .map(s => ({ ...s, type: "refract" })));
  }
  return segs;
}

const color = (depth, type, faint) => {
  const a = faint ? 0.3 : Math.max(0.12, 1 - depth * 0.12);
  if (type === "reflect") return `rgba(120,220,255,${a})`;
  if (type === "refract") return `rgba(255,200,80,${a})`;
  if (type === "miss") return `rgba(255,255,255,0.06)`;
  return `rgba(255,255,255,${a})`;
};

const PRESETS = {
  "Glass Sphere": {
    objects: [{ id: 1, type: "circle", x: 400, y: 250, r: 100, material: "glass", ior: 1.5, color: "#44aaff" }],
    light: { x: 80, y: 250, spread: 0.18, rays: 24 },
  },
  "Mirror Box": {
    objects: [
      { id: 1, type: "line", x1: 200, y1: 80, x2: 600, y2: 80, material: "mirror", color: "#aaeeff" },
      { id: 2, type: "line", x1: 200, y1: 420, x2: 600, y2: 420, material: "mirror", color: "#aaeeff" },
      { id: 3, type: "line", x1: 200, y1: 80, x2: 200, y2: 420, material: "mirror", color: "#aaeeff" },
    ],
    light: { x: 350, y: 250, spread: 0.8, rays: 20 },
  },
};

const IOR_MAP = { glass: 1.5, water: 1.33, mirror: 1.0 };
const MATS = ["glass", "water", "mirror"];

export default function App() {
  const ref = useRef(null);
  const [scene, setScene] = useState(PRESETS["Glass Sphere"]);
  const [preset, setPreset] = useState("Glass Sphere");
  const [depth, setDepth] = useState(8);
  const [rays, setRays] = useState(24);
  const [spread, setSpread] = useState(0.18);
  const [normals, setNormals] = useState(false);
  const [fps, setFps] = useState(0);
  const [drag, setDrag] = useState(null);
  const t0 = useRef(performance.now());

  const draw = useCallback(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#050810"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(255,255,255,0.03)"; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const { objects, light } = scene;
    for (const obj of objects) {
      if (obj.type === "circle") {
        ctx.save(); ctx.beginPath(); ctx.arc(obj.x, obj.y, obj.r, 0, Math.PI * 2);
        const g = ctx.createRadialGradient(obj.x - obj.r * 0.3, obj.y - obj.r * 0.3, 2, obj.x, obj.y, obj.r);
        g.addColorStop(0, obj.color + "88"); g.addColorStop(1, obj.color + "11");
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = obj.color + "cc"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.font = "bold 11px monospace";
        ctx.textAlign = "center";
        ctx.fillText(`${obj.material.toUpperCase()} n=${obj.ior}`, obj.x, obj.y + 4);
        if (normals) {
          ctx.strokeStyle = "rgba(255,80,80,0.4)"; ctx.lineWidth = 1;
          for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
            ctx.beginPath();
            ctx.moveTo(obj.x + Math.cos(a) * obj.r, obj.y + Math.sin(a) * obj.r);
            ctx.lineTo(obj.x + Math.cos(a) * (obj.r + 18), obj.y + Math.sin(a) * (obj.r + 18));
            ctx.stroke();
          }
        }
        ctx.restore();
      } else {
        ctx.strokeStyle = obj.color + "cc"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(obj.x1, obj.y1); ctx.lineTo(obj.x2, obj.y2); ctx.stroke();
        const dx = obj.x2 - obj.x1, dy = obj.y2 - obj.y1, l = Math.sqrt(dx * dx + dy * dy);
        ctx.strokeStyle = obj.color + "44"; ctx.lineWidth = 1;
        for (let i = 0; i <= Math.floor(l / 12); i++) {
          const t = i / Math.floor(l / 12), px = obj.x1 + t * dx, py = obj.y1 + t * dy;
          ctx.beginPath(); ctx.moveTo(px, py);
          ctx.lineTo(px + (-dy / l) * 8, py + (dx / l) * 8); ctx.stroke();
        }
      }
    }

    for (let i = 0; i < Math.min(rays, 60); i++) {
      const angle = Math.atan2(H / 2 - light.y, W / 2 - light.x) + (i / rays - 0.5) * spread * 2 * Math.PI;
      const rd = norm(v(Math.cos(angle), Math.sin(angle)));
      for (const seg of trace(v(light.x, light.y), rd, objects, 0, depth)) {
        ctx.beginPath(); ctx.moveTo(seg.from.x, seg.from.y); ctx.lineTo(seg.to.x, seg.to.y);
        ctx.strokeStyle = color(seg.depth, seg.type, seg.faint);
        ctx.lineWidth = seg.type === "refract" ? 1.5 : 1;
        ctx.shadowBlur = seg.type === "refract" ? 6 : 3;
        ctx.shadowColor = seg.type === "refract" ? "#ffa040" : "#80cfff";
        ctx.stroke(); ctx.shadowBlur = 0;
      }
    }

    const lg = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, 22);
    lg.addColorStop(0, "#ffffff"); lg.addColorStop(0.3, "#ffe080"); lg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(light.x, light.y, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(light.x, light.y, 5, 0, Math.PI * 2); ctx.fill();

    const now = performance.now();
    setFps(Math.round(1000 / (now - t0.current))); t0.current = now;
  }, [scene, depth, rays, spread, normals]);

  useEffect(() => { draw(); }, [draw]);

  const getTarget = (mx, my) => {
    const { objects, light } = scene;
    if (Math.hypot(mx - light.x, my - light.y) < 18) return { type: "light" };
    for (const obj of objects) {
      if (obj.type === "circle" && Math.hypot(mx - obj.x, my - obj.y) < obj.r + 10)
        return { type: "circle", id: obj.id };
      if (obj.type === "line") {
        const mx2 = (obj.x1 + obj.x2) / 2, my2 = (obj.y1 + obj.y2) / 2;
        if (Math.hypot(mx - mx2, my - my2) < 20) return { type: "line", id: obj.id };
      }
    }
    return null;
  };

  const onDown = (e) => {
    const r = ref.current.getBoundingClientRect();
    const tg = getTarget(e.clientX - r.left, e.clientY - r.top);
    if (tg) setDrag({ ...tg, ox: e.clientX - r.left, oy: e.clientY - r.top });
  };

  const onMove = (e) => {
    if (!drag) return;
    const r = ref.current.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const dx = mx - drag.ox, dy = my - drag.oy;
    setDrag(d => ({ ...d, ox: mx, oy: my }));
    setScene(s => {
      if (drag.type === "light") return { ...s, light: { ...s.light, x: s.light.x + dx, y: s.light.y + dy } };
      return {
        ...s, objects: s.objects.map(o => {
          if (o.id !== drag.id) return o;
          if (o.type === "circle") return { ...o, x: o.x + dx, y: o.y + dy };
          return { ...o, x1: o.x1 + dx, y1: o.y1 + dy, x2: o.x2 + dx, y2: o.y2 + dy };
        })
      };
    });
  };

  const loadPreset = (name) => {
    const p = PRESETS[name];
    setPreset(name); setSpread(p.light.spread); setRays(p.light.rays);
    setScene({ ...p });
  };

  const S = { fontSize: 10, color: "rgba(68,170,255,0.8)", letterSpacing: 3, borderBottom: "1px solid rgba(68,170,255,0.2)", paddingBottom: 8 };

  return (
    <div style={{ minHeight: "100vh", background: "linear-gradient(135deg,#02040d,#060c1a,#040810)", display: "flex", flexDirection: "column", alignItems: "center", padding: "24px 16px", fontFamily: "monospace", color: "#c8d8f0" }}>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <h1 style={{ fontSize: "clamp(22px,4vw,38px)", fontWeight: 900, margin: 0, background: "linear-gradient(90deg,#60c0ff,#fff,#ffa040)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
          RAY TRACING VISUALIZER
        </h1>
        <div style={{ fontSize: 13, color: "#7a9cc0", marginTop: 6 }}>
          REFLECTION · REFRACTION · TOTAL INTERNAL REFLECTION
        </div>
      </div>
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", justifyContent: "center" }}>
        <div style={{ position: "relative" }}>
          <canvas ref={ref} width={W} height={H}
            onMouseDown={onDown} onMouseMove={onMove}
            onMouseUp={() => setDrag(null)} onMouseLeave={() => setDrag(null)}
            style={{ display: "block", border: "1px solid rgba(100,180,255,0.2)", borderRadius: 12, cursor: drag ? "grabbing" : "grab", boxShadow: "0 0 40px rgba(60,120,255,0.15)" }} />
          <div style={{ position: "absolute", top: 10, left: 12, fontSize: 10, color: "rgba(68,170,255,0.8)" }}>
            DRAG LIGHT SOURCE & OBJECTS
          </div>
          <div style={{ position: "absolute", top: 10, right: 12, fontSize: 10, color: "rgba(255,160,0,0.8)" }}>
            {fps} FPS
          </div>
          <div style={{ position: "absolute", bottom: 12, left: 12, display: "flex", gap: 16, fontSize: 10 }}>
            {[["#fff", "INCIDENT"], ["#60c0ff", "REFLECTION"], ["#ffa040", "REFRACTION"]].map(([c, l]) => (
              <div key={l} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                <div style={{ width: 18, height: 2, background: c }} />
                <span style={{ color: "#8ab" }}>{l}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 220, background: "rgba(10,20,40,0.8)", border: "1px solid rgba(100,160,255,0.12)", borderRadius: 12, padding: "20px 18px" }}>
          <div style={S}>SCENE PRESETS</div>
          {Object.keys(PRESETS).map(name => (
            <button key={name} onClick={() => loadPreset(name)} style={{ background: preset === name ? "rgba(80,160,255,0.2)" : "rgba(255,255,255,0.03)", border: `1px solid ${preset === name ? "rgba(80,160,255,0.5)" : "rgba(255,255,255,0.08)"}`, color: preset === name ? "#80cfff" : "#7a9cc0", padding: "7px 12px", borderRadius: 6, cursor: "pointer", fontSize: 11, textAlign: "left" }}>{name}</button>
          ))}
          <div style={{ ...S, marginTop: 4 }}>PARAMETERS</div>
          {[
            ["RAY COUNT", rays, 4, 60, 1, setRays],
            ["BOUNCE DEPTH", depth, 1, 12, 1, setDepth],
            ["SPREAD ANGLE", spread, 0.01, 1, 0.01, val => { setSpread(val); setScene(s => ({ ...s, light: { ...s.light, spread: val } })); }],
          ].map(([label, val, min, max, step, set]) => (
            <div key={label}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#6a8cb0", marginBottom: 5 }}>
                <span>{label}</span>
                <span style={{ color: "#80cfff" }}>{step < 1 ? val.toFixed(2) : val}</span>
              </div>
              <input type="range" min={min} max={max} step={step} value={val}
                onChange={e => set(step < 1 ? parseFloat(e.target.value) : parseInt(e.target.value))}
                style={{ width: "100%", accentColor: "#60b0ff" }} />
            </div>
          ))}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "#7a9cb0", cursor: "pointer" }}>
            <input type="checkbox" checked={normals} onChange={e => setNormals(e.target.checked)} />
            SHOW NORMALS
          </label>
          <div style={{ ...S, marginTop: 4 }}>SCENE OBJECTS</div>
          {scene.objects.map(obj => (
            <div key={obj.id} style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 6, padding: "8px 10px", fontSize: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ color: obj.color, fontWeight: "bold" }}>{obj.type.toUpperCase()} #{obj.id}</span>
                <span style={{ color: "#ffa040" }}>{obj.material.toUpperCase()}</span>
              </div>
              {obj.ior && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                  <span style={{ color: "#6a8cb0" }}>IOR:</span>
                  <input type="number" min="1" max="3" step="0.05" value={obj.ior}
                    onChange={e => setScene(s => ({ ...s, objects: s.objects.map(o => o.id === obj.id ? { ...o, ior: parseFloat(e.target.value) } : o) }))}
                    style={{ width: 56, background: "#0a1628", border: "1px solid #2a4060", color: "#80cfff", padding: "2px 4px", borderRadius: 4, fontSize: 10 }} />
                </div>
              )}
              <div style={{ display: "flex", gap: 6 }}>
                {MATS.map(m => (
                  <button key={m} onClick={() => setScene(s => ({ ...s, objects: s.objects.map(o => o.id === obj.id ? { ...o, material: m, ior: IOR_MAP[m] } : o) }))}
                    style={{ background: obj.material === m ? "rgba(80,160,255,0.2)" : "transparent", border: `1px solid ${obj.material === m ? "#44aaff" : "#2a4060"}`, color: obj.material === m ? "#80cfff" : "#5a7090", fontSize: 9, padding: "2px 5px", borderRadius: 3, cursor: "pointer" }}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div style={{ fontSize: 9, color: "#4a6a8a", lineHeight: 1.9, marginTop: 4 }}>
            <div>Snell's Law: n₁sinθ₁ = n₂sinθ₂</div>
            <div>Glass n=1.5 | Water n=1.33</div>
            <div>TIR when sinθ &gt; n₂/n₁</div>
          </div>
        </div>
      </div>
    </div>
  );
}