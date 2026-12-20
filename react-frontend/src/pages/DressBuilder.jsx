import { useEffect, useRef, useState } from "react";
import { saveBuildDesign, saveMixDesign, solveMix, solvePuzzle, startMix, startPuzzle } from "../api/client";

/*
 * "صممي فستانك": a dress cut into pieces (bodice, two sleeves, skirt) is scattered on the table;
 * the player drags each piece onto the mannequin (it snaps when close), then recolours the
 * fabric of each part and saves the design to her account.
 * The pieces are made offline (Desktop/dress-pieces/build_parts.py) from a Gemini drawing of the
 * dress on the game mannequin, and uploaded to wp-content/uploads/tryon/parts (not in git).
 * Points: level 1 of the same server puzzle API (start -> solve), once per dress.
 */

const PARTS = "/wp-content/uploads/tryon/parts";
const BODY = "/play/mq/body2.webp"; // the arms-down mannequin every dress was drawn on
const ORDER = ["skirt", "sleeve-left", "sleeve-right", "bodice"]; // bottom -> top layer
const GROUP = { bodice: "bodice", "sleeve-left": "sleeves", "sleeve-right": "sleeves", skirt: "skirt" };
const SNAP = 0.12; // drop within 12% of the stage width from the right spot = snaps in
const PALETTE = [
  "#7a1430", "#b3243f", "#e8a0ae", "#f3d3d8", "#c9a227", "#f1e6c8",
  "#2f5d50", "#7e9c7a", "#1c2a5a", "#6f8fc9", "#5b3a73", "#1d1d1f",
];

const pieceUrl = (id, p, v) => `${PARTS}/${id}/${p}.webp?v=${v}`;

const loadImg = (src) =>
  new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });

// --- the game ---------------------------------------------------------------------------------
// A "look" is what goes on the mannequin: one dress, or one of the combos (bodice / sleeves / skirt of
// different dresses; the skirt of a combo is stretched up by `dy` so it tucks under that bodice).
function dressLook(m, id, name) {
  const spec = m.dresses[id];
  return {
    key: `d${id}`, name, spec, orig: Object.fromEntries(ORDER.map((p) => [p, pieceUrl(id, p, m.v)])),
    final: pieceUrl(id, "final", m.v), layer: (part, hex) => `${PARTS}/${id}/c/${part}-${hex.slice(1)}.webp?v=${m.v}`,
    start: () => startPuzzle(id, 1), solve: () => solvePuzzle(id, 1), save: (c) => saveBuildDesign(id, c),
  };
}
function mixLook(m, n, names) {
  const mx = m.mixes[n];
  const from = (p) => mx[GROUP[p]];
  const spec = Object.fromEntries(ORDER.map((p) => {
    const sp = m.dresses[from(p)][p];
    return [p, p === "skirt" && mx.dy ? { ...sp, y: sp.y - mx.dy, h: sp.h + mx.dy } : sp];
  }));
  const parts = [...new Set([mx.bodice, mx.sleeves, mx.skirt])].map((d) => names.get(Number(d))).filter(Boolean);
  return {
    key: `m${n}`, name: parts.join(" + "), spec, orig: Object.fromEntries(ORDER.map((p) => [p, pieceUrl(from(p), p, m.v)])),
    final: `${PARTS}/mix-${n}-final.webp?v=${m.v}`, layer: (part, hex) => `${PARTS}/mix-${n}/c/${part}-${hex.slice(1)}.webp?v=${m.v}`,
    start: () => startMix(n), solve: () => solveMix(n), save: (c) => saveMixDesign(n, c),
  };
}

export default function DressBuilder({ dresses, manifest, onState, ar }) {
  const T = (a, e) => (ar ? a : e);
  const ids = Object.keys(manifest.dresses).map(Number);
  const mixes = manifest.mixes || [];
  const [pick, setPick] = useState(null); // {dress: id} | {mix: n}
  const names = new Map(dresses.map((d) => [Number(d.id), d.name]));

  if (!pick) {
    return (
      <div className="bd-pick-wrap">
        <p className="bd-lead">{T("اختاري فستان، ركّبي قطعه على المانيكان، ولوّنيه على ذوقك", "Pick a dress, put its pieces on the mannequin, then colour it your way")}</p>
        <h3 className="bd-pick-title">{T("الفساتين", "Dresses")}</h3>
        <div className="bd-pick">
          {ids.map((id) => (
            <button key={id} type="button" onClick={() => setPick({ dress: id })} title={names.get(id) || ""}>
              <img src={pieceUrl(id, "thumb", manifest.v)} alt={names.get(id) || ""} loading="lazy" />
            </button>
          ))}
        </div>
        {mixes.length > 0 && (
          <>
            <h3 className="bd-pick-title">{T("تنسيقات", "Mix & match")}</h3>
            <p className="bd-sub">{T("قطع من فساتين مختلفة لايقة على بعض", "Pieces of different dresses that go together")}</p>
            <div className="bd-pick">
              {mixes.map((_, n) => (
                <button key={n} type="button" onClick={() => setPick({ mix: n })}>
                  <img src={`${PARTS}/mix-${n}.webp?v=${manifest.v}`} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }
  const look = pick.mix !== undefined ? mixLook(manifest, pick.mix, names) : dressLook(manifest, pick.dress, names.get(pick.dress));
  return <Board key={look.key} look={look} W={manifest.w} H={manifest.h} onBack={() => setPick(null)} onState={onState} ar={ar} />;
}

function Board({ look, W, H, onBack, onState, ar }) {
  const T = (a, e) => (ar ? a : e);
  const { spec, orig, name } = look;
  const pieces = ORDER.filter((p) => spec[p]);
  const stageRef = useRef(null);
  const [placed, setPlaced] = useState(() => new Set());
  const [result, setResult] = useState(null); // {awarded, already} | "error"
  const [colors, setColors] = useState({ bodice: "", sleeves: "", skirt: "" });
  const srcs = orig;
  const [part, setPart] = useState("bodice");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // a fixed random tilt for each piece on the table
  const [tilt] = useState(() => Object.fromEntries(pieces.map((p) => [p, Math.round(Math.random() * 16 - 8)])));
  const [tableOrder] = useState(() => [...pieces].sort(() => Math.random() - 0.5));

  useEffect(() => {
    look.start().catch(() => {});
    loadImg(look.final).catch(() => {}); // ready for the moment the last piece lands
  }, [look.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = placed.size === pieces.length;

  useEffect(() => {
    if (!done) return;
    look.solve()
      .then((r) => {
        onState(r);
        setResult({ awarded: r.awarded, already: r.already });
      })
      .catch(() => setResult("error"));
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  const box = (p) => ({
    left: `${(spec[p].x / W) * 100}%`,
    top: `${(spec[p].y / H) * 100}%`,
    width: `${(spec[p].w / W) * 100}%`,
    height: `${(spec[p].h / H) * 100}%`,
    zIndex: ORDER.indexOf(p) + 2,
  });

  // drag a piece from the table: it follows the finger at its real size on the stage
  const grab = (e, p) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const item = e.currentTarget;
    const sr = stageRef.current.getBoundingClientRect();
    const k = sr.width / W;
    const pw = spec[p].w * k;
    const ph = spec[p].h * k;
    const ghost = new Image();
    ghost.src = srcs[p];
    ghost.className = "bd-ghost";
    ghost.style.width = `${pw}px`;
    ghost.style.height = `${ph}px`;
    document.body.appendChild(ghost);
    item.classList.add("lifted");
    let last = { x: e.clientX, y: e.clientY };
    const place = (x, y) => {
      last = { x, y };
      ghost.style.transform = `translate(${x - pw / 2}px, ${y - ph / 2}px)`;
    };
    place(e.clientX, e.clientY);
    const move = (ev) => place(ev.clientX, ev.clientY);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const s2 = stageRef.current.getBoundingClientRect(); // the page may have scrolled
      const tx = s2.left + (spec[p].x + spec[p].w / 2) * k;
      const ty = s2.top + (spec[p].y + spec[p].h / 2) * k;
      const near = Math.hypot(last.x - tx, last.y - ty) < SNAP * s2.width;
      const to = near ? { x: tx, y: ty } : (() => {
        const ir = item.getBoundingClientRect();
        return { x: ir.left + ir.width / 2, y: ir.top + ir.height / 2 };
      })();
      ghost.style.transition = "transform .22s ease, opacity .22s ease";
      ghost.style.transform = `translate(${to.x - pw / 2}px, ${to.y - ph / 2}px)`;
      if (!near) ghost.style.opacity = "0";
      setTimeout(() => {
        ghost.remove();
        item.classList.remove("lifted");
        if (near) setPlaced((s) => new Set(s).add(p));
      }, 230);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  // colours are pre-made layers (one per part and palette colour) stacked over the final drawing
  const layers = ["skirt", "sleeves", "bodice"].filter((g) => colors[g]).map((g) => look.layer(g, colors[g]));
  const paint = (group, hex) => {
    setColors((c) => ({ ...c, [group]: hex }));
    setSaved(false);
  };

  const save = () => {
    setBusy(true);
    look.save(colors)
      .then((r) => {
        onState(r);
        setSaved(true);
      })
      .catch(() => {})
      .finally(() => setBusy(false));
  };

  const download = async () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    for (const src of [look.final, ...layers]) ctx.drawImage(await loadImg(src), 0, 0, W, H);
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `styliiiish-design-${look.key}.png`;
    a.click();
  };

  const groups = [
    ["bodice", T("الصدر", "Bodice")],
    ["sleeves", T("الأكمام", "Sleeves")],
    ["skirt", T("الجيبة", "Skirt")],
  ].filter(([g]) => pieces.some((p) => GROUP[p] === g));

  return (
    <div className="bd-wrap">
      <div className="bd-stage-col">
        <div ref={stageRef} className={`bd-stage${done ? " done" : ""}`}>
          <img src={BODY} alt="" className="bd-body" draggable="false" />
          {/* faint outline of where each piece goes */}
          {!done && pieces.map((p) => !placed.has(p) && <img key={`h-${p}`} src={srcs[p]} alt="" className="bd-hint" style={box(p)} draggable="false" />)}
          {pieces.map((p) => placed.has(p) && <img key={p} src={srcs[p]} alt="" className="bd-on" style={box(p)} draggable="false" />)}
          {/* once all pieces are on: the finished drawing (no seams), which is what gets coloured */}
          {done && <img src={look.final} alt={name || ""} className="bd-final" draggable="false" />}
          {done && layers.map((src) => <img key={src} src={src} alt="" className="bd-final bd-layer" draggable="false" />)}
        </div>
      </div>

      <div className="bd-side">
        <button type="button" className="bd-back" onClick={onBack}>
          {T("← فساتين تانية", "← Other dresses")}
        </button>
        {name && <p className="bd-name">{name}</p>}

        {!done ? (
          <>
            <p className="bd-lead">{T("اسحبي كل قطعة وحطيها مكانها على المانيكان", "Drag each piece to its place on the mannequin")}</p>
            <div className="bd-table">
              {tableOrder.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`bd-piece${placed.has(p) ? " used" : ""}`}
                  style={{ "--tilt": `${tilt[p]}deg` }}
                  onPointerDown={(e) => !placed.has(p) && grab(e, p)}
                  disabled={placed.has(p)}
                  aria-label={p}
                >
                  <img src={srcs[p]} alt="" draggable="false" />
                </button>
              ))}
            </div>
            <p className="bd-count">{T(`${placed.size} من ${pieces.length} قطع`, `${placed.size} of ${pieces.length} pieces`)}</p>
          </>
        ) : (
          <>
            <div className="bd-win">
              <strong>{T("الفستان اتركّب!", "Dress complete!")}</strong>
              {result === null && <span>{T("بنحسب نقطك...", "Counting your points...")}</span>}
              {result && result !== "error" && (
                <span>
                  {result.already
                    ? T("ركّبتي الفستان ده قبل كده، مفيش نقط زيادة", "You've built this dress before, no extra points")
                    : T(`كسبتي ${result.awarded} نقطة`, `You earned ${result.awarded} points`)}
                </span>
              )}
              {result === "error" && <span>{T("مقدرناش نحسب النقط دلوقتي", "Couldn't count points right now")}</span>}
            </div>

            <p className="bd-lead">{T("دلوقتي لوّنيه على ذوقك", "Now colour it your way")}</p>
            <div className="bd-parts">
              {groups.map(([g, label]) => (
                <button key={g} type="button" className={part === g ? "on" : ""} onClick={() => setPart(g)}>
                  <i style={{ background: colors[g] || "linear-gradient(135deg,#ddd,#fff)" }} />
                  {label}
                </button>
              ))}
            </div>
            <div className="bd-palette">
              <button type="button" className={`bd-orig${colors[part] ? "" : " on"}`} onClick={() => paint(part, "")}>
                {T("الأصلي", "Original")}
              </button>
              {PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={colors[part] === hex ? "on" : ""}
                  style={{ background: hex }}
                  onClick={() => paint(part, hex)}
                  aria-label={hex}
                />
              ))}
            </div>
            <div className="bd-actions">
              <button type="button" className="btn btn-rose" onClick={save} disabled={busy}>
                {saved ? T("اتحفظ في حسابك ✓", "Saved to your account ✓") : T("احفظي تصميمك", "Save my design")}
              </button>
              <button type="button" className="btn btn-outline" onClick={download}>
                {T("نزّلي الصورة", "Download image")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
