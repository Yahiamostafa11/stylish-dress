import { useEffect, useMemo, useState } from "react";
import { fetchProducts } from "../api/client";
import { useLanguage } from "../context/LanguageContext";
import "../styles/play.css";

/*
 * PROTOTYPE — dress puzzle + wardrobe + mix-and-match studio.
 * Points, wardrobe and designs live in localStorage only (the real version keeps them on the server
 * so points can't be faked and turn into a discount coupon). Not linked from the menus.
 */

const STORE = "styliiiish_play_v1";
const GRIDS = { 3: 20, 4: 40, 5: 70 }; // grid size -> base points
const POINTS_PER_50_EGP = 100;
// Vertical bands of a dress photo used by the studio: top, waist, skirt (percent of image height).
const BANDS = [
  { key: "top", from: 0, to: 38 },
  { key: "mid", from: 38, to: 58 },
  { key: "skirt", from: 58, to: 100 },
];

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || "{}");
    return { points: s.points || 0, wardrobe: s.wardrobe || [], designs: s.designs || [], solved: s.solved || {} };
  } catch {
    return { points: 0, wardrobe: [], designs: [], solved: {} };
  }
}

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
      const speedBonus = Math.max(0, 30 - Math.floor(seconds / 10));
      const result = { seconds, moves: moves + 1, points: GRIDS[grid] + speedBonus };
      setDone(result);
      onSolved(dress, grid, result);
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
              +{done.points} {ar ? "نقطة" : "points"} · {done.moves} {ar ? "حركة" : "moves"} · {done.seconds}
              {ar ? " ثانية" : "s"}
            </span>
            <span>{ar ? "الفستان اتضاف لخزنتك" : "The dress was added to your wardrobe"}</span>
          </div>
        )}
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
  const ar = lang === "ar";
  const [state, setState] = useState(loadState);
  const [dresses, setDresses] = useState([]);
  const [tab, setTab] = useState("puzzle");
  const [current, setCurrent] = useState(null);

  useEffect(() => {
    fetchProducts({ limit: 24 })
      .then((list) => {
        const withImg = list.filter((p) => p.image);
        setDresses(withImg);
        setCurrent((c) => c ?? withImg[0] ?? null);
      })
      .catch(() => setDresses([]));
  }, []);

  const save = (next) => {
    setState(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  const onSolved = (dress, grid, result) => {
    const key = `${dress.id}-${grid}`;
    const first = !state.solved[key]; // points once per dress per level
    save({
      ...state,
      points: state.points + (first ? result.points : 0),
      solved: { ...state.solved, [key]: true },
      wardrobe: state.wardrobe.some((d) => d.id === dress.id)
        ? state.wardrobe
        : [...state.wardrobe, { id: dress.id, name: dress.name, image: dress.image, image_thumb: dress.image_thumb }],
    });
  };

  const egp = useMemo(() => Math.floor(state.points / POINTS_PER_50_EGP) * 50, [state.points]);
  const T = (a, e) => (ar ? a : e);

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
        <span>
          {T(`= خصم ${egp} ج.م`, `= ${egp} EGP off`)} · {T("كل 100 نقطة = 50 ج.م", "every 100 pts = 50 EGP")}
        </span>
      </div>

      <div className="play-tabs">
        {[
          ["puzzle", T("البازل", "Puzzle")],
          ["wardrobe", T(`خزنتي (${state.wardrobe.length})`, `Wardrobe (${state.wardrobe.length})`)],
          ["studio", T("صمّمي فستانك", "Design studio")],
        ].map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "puzzle" && (
        <>
          {current ? <Puzzle dress={current} onSolved={onSolved} ar={ar} /> : <p className="state-msg">{T("جاري التحميل...", "Loading...")}</p>}
          <h3 className="play-h3">{T("اختاري فستان تاني", "Pick another dress")}</h3>
          <div className="play-pick">
            {dresses.map((d) => (
              <button
                key={d.id}
                type="button"
                className={current?.id === d.id ? "on" : ""}
                style={{ backgroundImage: `url("${d.image_thumb || d.image}")` }}
                onClick={() => setCurrent(d)}
                title={d.name}
              >
                {state.wardrobe.some((w) => w.id === d.id) && <i>✓</i>}
              </button>
            ))}
          </div>
        </>
      )}

      {tab === "wardrobe" && (
        <div className="play-pick big">
          {state.wardrobe.length === 0 && <p className="state-msg">{T("لسه مفيش فساتين في خزنتك.", "No dresses yet.")}</p>}
          {state.wardrobe.map((d) => (
            <div key={d.id} className="wr-card">
              <div style={{ backgroundImage: `url("${d.image_thumb || d.image}")` }} />
              <span>{d.name}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "studio" && (
        <Studio wardrobe={state.wardrobe} ar={ar} onSave={(design) => save({ ...state, designs: [...state.designs, design] })} />
      )}

      {tab === "studio" && state.designs.length > 0 && (
        <p className="st-note" style={{ textAlign: "center" }}>
          {T(`محفوظ عندك ${state.designs.length} تصميم`, `${state.designs.length} saved design(s)`)}
        </p>
      )}
    </div>
  );
}
