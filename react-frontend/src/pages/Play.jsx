import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fetchGame, fetchProducts, saveGameDesign, solvePuzzle, startPuzzle } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import "../styles/play.css";

/*
 * Dress puzzle + wardrobe + mix-and-match studio. Signed-in only: points, wardrobe and designs
 * live on the account (laravel_home/routes/game.php). The server times each puzzle from
 * /api/game/start and works the points out itself, once per dress per level.
 */

const GRIDS = { 3: 20, 4: 40, 5: 70 }; // grid size -> base points (same as the server)
// Vertical bands of a dress photo used by the studio: top, waist, skirt (percent of image height).
const BANDS = [
  { key: "top", from: 0, to: 38 },
  { key: "mid", from: 38, to: 58 },
  { key: "skirt", from: 58, to: 100 },
];

function shuffled(n) {
  const a = Array.from({ length: n }, (_, i) => i);
  do {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
  } while (a.every((v, i) => v === i));
  return a;
}

function Piece({ image, grid, index, ...rest }) {
  const row = Math.floor(index / grid);
  const col = index % grid;
  const pos = (v) => (grid === 1 ? 0 : (v / (grid - 1)) * 100);
  return (
    <div
      {...rest}
      style={{
        backgroundImage: `url("${image}")`,
        backgroundSize: `${grid * 100}% ${grid * 100}%`,
        backgroundPosition: `${pos(col)}% ${pos(row)}%`,
      }}
    />
  );
}

function Puzzle({ dress, onSolved, ar }) {
  const [grid, setGrid] = useState(3);
  const [order, setOrder] = useState(() => shuffled(9));
  const [picked, setPicked] = useState(null);
  const [moves, setMoves] = useState(0);
  const [start, setStart] = useState(() => Date.now());
  const [done, setDone] = useState(null);

  const reset = (g = grid) => {
    setGrid(g);
    setOrder(shuffled(g * g));
    setPicked(null);
    setMoves(0);
    setStart(Date.now());
    setDone(null);
    startPuzzle(dress.id, g).catch(() => {}); // the server's clock for this puzzle
  };

  useEffect(() => reset(3), [dress?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const tap = (slot) => {
    if (done) return;
    if (picked === null) return setPicked(slot);
    if (picked === slot) return setPicked(null);
    const next = [...order];
    [next[picked], next[slot]] = [next[slot], next[picked]];
    setOrder(next);
    setPicked(null);
    setMoves((m) => m + 1);
    if (next.every((v, i) => v === i)) {
      const seconds = Math.round((Date.now() - start) / 1000);
      const local = { seconds, moves: moves + 1, points: null };
      setDone(local);
      Promise.resolve(onSolved(dress, grid))
        .then((r) => setDone({ ...local, points: r?.awarded ?? 0, already: !!r?.already }))
        .catch(() => setDone({ ...local, points: 0, failed: true }));
    }
  };

  const image = dress.image || dress.image_thumb;
  return (
    <div className="pz-wrap">
      <div className="pz-side">
        <img className="pz-ref" src={image} alt={dress.name} />
        <p className="pz-name">{dress.name}</p>
        <div className="pz-levels">
          {Object.keys(GRIDS).map((g) => (
            <button key={g} type="button" className={Number(g) === grid ? "on" : ""} onClick={() => reset(Number(g))}>
              {g}×{g} · {GRIDS[g]} {ar ? "نقطة" : "pts"}
            </button>
          ))}
        </div>
        <p className="pz-stats">
          {ar ? "حركات" : "Moves"}: <b>{moves}</b>
        </p>
        <button type="button" className="pz-link" onClick={() => reset()}>
          {ar ? "لخبطي تاني" : "Shuffle again"}
        </button>
      </div>

      <div className="pz-board" style={{ gridTemplateColumns: `repeat(${grid}, 1fr)` }}>
        {order.map((pieceIndex, slot) => (
          <Piece
            key={slot}
            image={image}
            grid={grid}
            index={pieceIndex}
            className={`pz-piece${picked === slot ? " picked" : ""}${done ? " solved" : ""}`}
            onClick={() => tap(slot)}
          />
        ))}
        {done && (
          <div className="pz-win">
            <strong>{ar ? "برافو! 🎉" : "Well done! 🎉"}</strong>
            <span>
              {done.points === null
                ? ar ? "بنحسب نقطك..." : "Adding your points..."
                : done.failed
                  ? ar ? "معرفناش نحفظ النقط، جرّبي تاني" : "Couldn't save the points, please try again"
                  : done.already
                    ? ar ? "حلّيتي الفستان ده في المستوى ده قبل كده، مفيش نقط زيادة" : "Already solved at this level, no extra points"
                    : `+${done.points} ${ar ? "نقطة" : "points"}`}
              {" · "}{done.moves} {ar ? "حركة" : "moves"} · {done.seconds}
              {ar ? " ثانية" : "s"}
            </span>
            <span>{ar ? "الفستان اتضاف لخزنتك" : "The dress was added to your wardrobe"}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/*
 * Try-on: drag a dress from the tray onto the mannequin; it grows as it gets closer and lands on her.
 * The mannequin art lives in public/play/mq (body.webp bare, upper.png = head+neck shown under a dress);
 * each dress has <id>-layer.webp (placed on the same 768x1344 canvas) and <id>-thumb.webp under TRYON.
 */
const MQ = "/play/mq"; // the mannequin (fixed art)
// dress layers are made nightly on the VPS and uploaded to the site (wp-content/uploads/tryon, not in git)
const TRYON = "/wp-content/uploads/tryon";
const layerUrl = (d, kind) => `${TRYON}/${d.id}-${kind}.webp?v=${d.tryonV || 0}`;
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - Math.pow(1 - t, 3);
const animate = (ms, fn) =>
  new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      fn(ease(t));
      if (t < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });

function TryOn({ dresses, worn, onWear, onUndress, ar }) {
  const stageRef = useRef(null);
  const [hot, setHot] = useState(false);
  const [dragging, setDragging] = useState(null);

  // Touch: the drag only starts once the finger moves up; sideways swipes scroll
  // the tray and downward swipes scroll the page (see touch-action in play.css).
  const pressItem = (e, dress) => {
    if (e.pointerType === "mouse") {
      if (e.button !== 0) return;
      startDrag(e, dress);
      return;
    }
    const item = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const done = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
    };
    const move = (ev) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (dy < -8 && -dy > Math.abs(dx)) {
        done();
        startDrag(ev, dress, item);
      } else if (Math.abs(dx) > 12 || dy > 12) done();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  };

  const startDrag = (e, dress, fromItem) => {
    e.preventDefault();
    const item = fromItem || e.currentTarget;
    const sr = stageRef.current.getBoundingClientRect();
    const hangY = sr.top + sr.height * 0.2; // shoulders
    const ghost = new Image();
    ghost.src = layerUrl(dress, "layer");
    ghost.className = "to-ghost";
    ghost.style.width = `${sr.width}px`;
    document.body.appendChild(ghost);
    const startY = e.clientY;
    const minS = 0.16;
    let s = minS;
    let last = { x: e.clientX, y: e.clientY };
    let isHot = false;
    const place = (x, y) => {
      last = { x, y };
      const p = Math.max(0, Math.min(1, (startY - y) / Math.max(1, startY - hangY)));
      s = mix(minS, 1, ease(p));
      ghost.style.transform = `translate(${x - sr.width / 2}px, ${y - sr.height * 0.2}px) scale(${s})`;
      isHot = p > 0.7;
      setHot(isHot);
    };
    place(e.clientX, e.clientY);
    setDragging(dress.id);
    const move = (ev) => place(ev.clientX, ev.clientY);
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setHot(false);
      const x0 = last.x - sr.width / 2;
      const y0 = last.y - sr.height * 0.2;
      const s0 = s;
      if (isHot) {
        await animate(280, (t) => {
          ghost.style.transform = `translate(${mix(x0, sr.left, t)}px, ${mix(y0, sr.top, t)}px) scale(${mix(s0, 1, t)})`;
        });
        onWear(dress);
        await animate(200, (t) => (ghost.style.opacity = String(1 - t)));
      } else {
        const ir = item.getBoundingClientRect();
        await animate(300, (t) => {
          ghost.style.transform = `translate(${mix(x0, ir.left + ir.width / 2 - sr.width / 2, t)}px, ${mix(y0, ir.top + ir.height / 2 - sr.height * 0.2, t)}px) scale(${mix(s0, 0.1, t)})`;
          ghost.style.opacity = String(1 - t * 0.8);
        });
      }
      ghost.remove();
      setDragging(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div className="to-wrap">
      <div ref={stageRef} className={`to-stage${hot ? " hot" : ""}`}>
        <div className="to-glow" />
        <img src={`${MQ}/body.webp`} alt="" className="to-img" style={{ opacity: worn ? 0 : 1 }} />
        <img src={`${MQ}/upper.png`} alt="" className="to-img" style={{ opacity: worn ? 1 : 0 }} />
        {dresses.map((d) => (
          <img key={d.id} src={layerUrl(d, "layer")} alt="" className={`to-img to-layer${worn?.id === d.id ? " on" : ""}`} />
        ))}
        {worn ? (
          <button type="button" className="to-undress" onClick={onUndress}>
            {ar ? "اقلعي الفستان" : "Take it off"}
          </button>
        ) : (
          <p className="to-hint">{ar ? "اسحبي فستان من تحت وحطيه على المانيكان" : "Drag a dress onto the mannequin"}</p>
        )}
      </div>
      <div className="to-tray">
        {dresses.map((d) => (
          <button
            key={d.id}
            type="button"
            className={`to-item${worn?.id === d.id ? " on" : ""}`}
            style={{ opacity: dragging === d.id ? 0.35 : 1 }}
            onPointerDown={(e) => pressItem(e, d)}
            title={d.name}
          >
            <img src={layerUrl(d, "thumb")} alt={d.name} draggable="false" />
          </button>
        ))}
      </div>
    </div>
  );
}

function Band({ dress, band }) {
  const image = dress?.image || dress?.image_thumb;
  const h = band.to - band.from;
  return (
    <div className="st-band" style={{ height: `${h}%` }}>
      {image && (
        <div
          className="st-band-img"
          style={{
            backgroundImage: `url("${image}")`,
            height: `${(100 / h) * 100}%`,
            top: `${-(band.from / h) * 100}%`,
          }}
        />
      )}
    </div>
  );
}

function Studio({ wardrobe, onSave, ar }) {
  const [pick, setPick] = useState({ top: 0, mid: 0, skirt: 0 });
  const labels = ar ? { top: "الجزء العلوي", mid: "الوسط", skirt: "الجيبة" } : { top: "Top", mid: "Waist", skirt: "Skirt" };
  if (wardrobe.length === 0) {
    return <p className="state-msg">{ar ? "خزنتك فاضية — جمّعي بازل فستان الأول." : "Your wardrobe is empty — solve a puzzle first."}</p>;
  }
  const at = (k) => wardrobe[pick[k] % wardrobe.length];
  return (
    <div className="st-wrap">
      <div className="st-canvas">
        {BANDS.map((b) => (
          <Band key={b.key} dress={at(b.key)} band={b} />
        ))}
      </div>
      <div className="st-controls">
        {BANDS.map((b) => (
          <div key={b.key} className="st-row">
            <span>{labels[b.key]}</span>
            <div className="st-strip">
              {wardrobe.map((d, i) => (
                <button
                  key={d.id}
                  type="button"
                  className={pick[b.key] === i ? "on" : ""}
                  style={{ backgroundImage: `url("${d.image_thumb || d.image}")` }}
                  onClick={() => setPick((p) => ({ ...p, [b.key]: i }))}
                  title={d.name}
                />
              ))}
            </div>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-rose"
          onClick={() => onSave({ top: at("top").id, mid: at("mid").id, skirt: at("skirt").id, at: Date.now() })}
        >
          {ar ? "احفظي تصميمك" : "Save my design"}
        </button>
        <p className="st-note">
          {ar
            ? "في النسخة النهائية: زرار «عايزة الفستان ده» يبعت التصميم للإدارة كطلب تفصيل."
            : "Final version: an “I want this dress” button sends the design to the team as a custom order."}
        </p>
      </div>
    </div>
  );
}

export default function Play() {
  const { lang } = useLanguage();
  const { user, logout } = useAuth();
  const ar = lang === "ar";
  const [state, setState] = useState(null); // { points, solved: ["id-grid"], wardrobe: [ids], designs }
  const [dresses, setDresses] = useState([]);
  const [tab, setTab] = useState("puzzle");
  const [current, setCurrent] = useState(null); // the dress whose puzzle is open
  const [worn, setWorn] = useState(null); // the dress on the mannequin
  const puzzleRef = useRef(null);

  // only dresses that already have a fitted try-on layer take part in the game
  useEffect(() => {
    fetch(`${TRYON}/manifest.json?t=${Date.now()}`)
      .then((r) => r.json())
      .then((m) =>
        fetchProducts({ ids: m.ids, limit: 100 }).then((rows) => {
          // keep the manifest's order; the list only has published, visible products
          const byId = new Map(rows.map((p) => [Number(p.id), p]));
          return m.ids.map((id) => byId.get(Number(id))).filter((p) => p && p.image).map((p) => ({ ...p, tryonV: m.v }));
        }),
      )
      .then(setDresses)
      .catch(() => setDresses([]));
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchGame()
      .then(setState)
      .catch((err) => {
        if (err?.status === 401) logout();
        setState({ points: 0, solved: [], wardrobe: [], designs: [] });
      });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // the dress lands on the mannequin, then its puzzle (product photo) opens
  const onWear = (dress) => {
    setWorn(dress);
    setTimeout(() => {
      setCurrent(dress);
      requestAnimationFrame(() => puzzleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }, 900);
  };

  // the server decides the points; the reply is the account's new game state
  const onSolved = (dress, grid) =>
    solvePuzzle(dress.id, grid).then((r) => {
      setState({ points: r.points, solved: r.solved, wardrobe: r.wardrobe, designs: r.designs });
      return r;
    });

  const byId = useMemo(() => new Map(dresses.map((d) => [Number(d.id), d])), [dresses]);
  const wardrobe = useMemo(
    () => (state?.wardrobe || []).map((id) => byId.get(Number(id))).filter(Boolean),
    [state?.wardrobe, byId],
  );
  const T = (a, e) => (ar ? a : e);

  if (!user) {
    return (
      <div className="wrap page play">
        <div className="play-gate">
          <span className="play-gate-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 9.5 8.5 4 9.3l4 3.9-.9 5.5L12 16l4.9 2.7-.9-5.5 4-3.9-5.5-.8z" /></svg>
          </span>
          <h1>{T("العبي واكسبي نقط", "Play & earn points")}</h1>
          <p>
            {T(
              "سجّلي دخول عشان تلعبي وتجمّعي نقط. نقطك بتتحفظ في حسابك وتلاقيها على الموبايل والكمبيوتر.",
              "Sign in to play and collect points. Your points are saved to your account, on your phone and your computer.",
            )}
          </p>
          <div className="play-gate-actions">
            <Link to="/login" state={{ from: "/play" }} className="btn btn-rose">{T("تسجيل الدخول", "Sign in")}</Link>
            <Link to="/register" state={{ from: "/play" }} className="btn btn-outline">{T("حساب جديد", "Create account")}</Link>
          </div>
        </div>
      </div>
    );
  }

  if (!state) return <div className="wrap page play"><p className="state-msg">{T("جاري التحميل...", "Loading...")}</p></div>;

  return (
    <div className="wrap page play">
      <div className="page-head">
        <span className="story-eyebrow">{T("نسخة تجريبية", "Prototype")}</span>
        <h1>{T("العبي وصمّمي فستانك", "Play & design your dress")}</h1>
        <p className="page-sub">
          {T(
            "جمّعي صورة الفستان واكسبي نقط، وكل فستان تجمعيه يدخل خزنتك وتقدري تركّبي منه تصميم جديد.",
            "Put the dress photo back together to earn points; every dress you solve joins your wardrobe for the design studio.",
          )}
        </p>
      </div>

      <div className="play-points">
        <b>{state.points}</b> {T("نقطة", "points")}
        <span>{T("النقط هتتحول لخصم قريب", "Points will turn into a discount soon")}</span>
      </div>

      <div className="play-tabs">
        {[
          ["puzzle", T("البازل", "Puzzle")],
          ["wardrobe", T(`خزنتي (${wardrobe.length})`, `Wardrobe (${wardrobe.length})`)],
          ["studio", T("صمّمي فستانك", "Design studio")],
        ].map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "puzzle" && (
        <>
          {dresses.length ? (
            <TryOn dresses={dresses} worn={worn} onWear={onWear} onUndress={() => setWorn(null)} ar={ar} />
          ) : (
            <p className="state-msg">{T("جاري التحميل...", "Loading...")}</p>
          )}
          <div ref={puzzleRef}>
            {current && (
              <>
                <h3 className="play-h3">{T("جمّعي صورة الفستان واكسبي نقط", "Put the dress photo back together to earn points")}</h3>
                <Puzzle dress={current} onSolved={onSolved} ar={ar} />
              </>
            )}
          </div>
        </>
      )}

      {tab === "wardrobe" && (
        <div className="play-pick big">
          {wardrobe.length === 0 && <p className="state-msg">{T("لسه مفيش فساتين في خزنتك.", "No dresses yet.")}</p>}
          {wardrobe.map((d) => (
            <div key={d.id} className="wr-card">
              <div style={{ backgroundImage: `url("${d.image_thumb || d.image}")` }} />
              <span>{d.name}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "studio" && (
        <Studio
          wardrobe={wardrobe}
          ar={ar}
          onSave={(design) =>
            saveGameDesign(design)
              .then((r) => setState({ points: r.points, solved: r.solved, wardrobe: r.wardrobe, designs: r.designs }))
              .catch(() => {})
          }
        />
      )}

      {tab === "studio" && state.designs.length > 0 && (
        <p className="st-note" style={{ textAlign: "center" }}>
          {T(`محفوظ عندك ${state.designs.length} تصميم`, `${state.designs.length} saved design(s)`)}
        </p>
      )}
    </div>
  );
}
