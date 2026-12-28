import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CARD_ICON_SRC,
  HEADER_LEAF_SRC,
  HEADER_LOGO_SRC,
  HEADER_TREE_SRC,
} from "../components/features/GrowingTogether/assets";
import { createWorldEngine } from "../components/features/GrowingTogether/worldEngine";
import PixelEditorModal from "../components/features/GrowingTogether/PixelEditorModal";
import TreeInspectorModal from "../components/features/GrowingTogether/TreeInspectorModal";
import AuthModal from "../components/features/GrowingTogether/AuthModal";
import "../components/features/GrowingTogether/growingTogether.css";

const DEFAULT_CAMPAIGN = {
  totalTrees: 0,
  currentStage: 1,
  unlockedPlanets: [1],
  stages: [
    {
      stageNumber: 1,
      name: "First Atmosphere",
      goalTrees: 1000,
      unlocksPlanet: 1,
      atmosphereTheme: "blue-bloom",
      rewardLabel: "Planet 1 turns blue & lush; Planet 2 unlocks",
      completed: false,
    },
    {
      stageNumber: 2,
      name: "Living Galaxy",
      goalTrees: 100000,
      unlocksPlanet: 2,
      atmosphereTheme: "emerald-nebula",
      rewardLabel: "Planet 2 flourishes; Planet 3 unlocks",
      completed: false,
    },
  ],
};

/**
 * صفحه کمپین تعاملی ROK – Growing Together (/growing-together).
 *
 * معماری:
 * - موتور Canvas کاملاً مستقل در worldEngine.js (بدون تداخل با رندر React)
 * - دریافت داده‌ها و وضعیت مراحل کمپین از بک‌اند MySQL (/api/gt/*)
 * - استایل‌ها اسکوپ‌شده تحت .gt-root بدون اثر روی سایت اصلی ROK Studio
 */
export default function GrowingTogether() {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const exploreQueueRef = useRef([]);
  const lastSeenRef = useRef(null);
  const pendingEditorRef = useRef(false);

  const [planetId, setPlanetId] = useState(1);
  const [user, setUser] = useState(null);
  const [campaign, setCampaign] = useState(DEFAULT_CAMPAIGN);
  const [islands, setIslands] = useState([]);
  const [dbNotice, setDbNotice] = useState("");
  const [hoverTip, setHoverTip] = useState(null);
  const [toastMsg, setToastMsg] = useState("");

  const [showAuth, setShowAuth] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [savingTree, setSavingTree] = useState(false);
  const [selected, setSelected] = useState(null);

  const showToast = useCallback((text) => {
    setToastMsg(text);
    setTimeout(() => {
      setToastMsg((cur) => (cur === text ? "" : cur));
    }, 3000);
  }, []);

  const myTree = useMemo(() => {
    if (!user) return null;
    const isl = islands.find((o) => o.ownerId === user.id);
    return isl?.tree || null;
  }, [islands, user]);

  const stageOneDone = useMemo(
    () =>
      Boolean(
        campaign.stages?.find((s) => s.stageNumber === 1)?.completed ||
          campaign.totalTrees >= 1000
      ),
    [campaign]
  );

  const activeStage = useMemo(() => {
    const stages = campaign.stages || DEFAULT_CAMPAIGN.stages;
    return (
      stages.find((s) => !s.completed) || stages[stages.length - 1]
    );
  }, [campaign]);

  const oxygenPct = useMemo(() => {
    const goal = activeStage?.goalTrees || 1000;
    return Math.min(100, (campaign.totalTrees / goal) * 100);
  }, [campaign.totalTrees, activeStage]);

  const loadCampaign = useCallback(async () => {
    try {
      const res = await fetch("/api/gt/campaign");
      if (res.status === 503) {
        setDbNotice(
          "MySQL database is not connected yet. Add MYSQL_* and JWT_SECRET env vars in Vercel to enable live saving."
        );
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setCampaign(data);
      setDbNotice("");
    } catch {
      // حالت آفلاین / در دسترس نبودن موقت شبکه
    }
  }, []);

  const loadWorld = useCallback(async (targetPlanet = 1) => {
    try {
      const res = await fetch(`/api/gt/trees?planet=${targetPlanet}`);
      if (res.status === 503) return;
      if (!res.ok) return;
      const data = await res.json();
      setIslands(data.islands || []);
    } catch {
      // نادیده گرفتن خطای موقت شبکه
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/gt/auth/me");
      if (!res.ok) return;
      const data = await res.json();
      setUser(data.user || null);
    } catch {
      setUser(null);
    }
  }, []);

  // راه‌اندازی اولیه موتور Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const engine = createWorldEngine(canvas, {
      onHover: (tip) => setHoverTip(tip),
      onSelectTree: async (tree, island) => {
        setSelected({ tree, island });
        try {
          const res = await fetch(`/api/gt/trees/${tree.id}/interact`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "view" }),
          });
          if (res.ok) {
            const data = await res.json();
            setSelected((cur) =>
              cur && cur.tree.id === tree.id
                ? { ...cur, tree: { ...cur.tree, views: data.views } }
                : cur
            );
          }
        } catch {
          // خطای غیربحرانی
        }
      },
    });
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // همگام‌سازی داده‌ها با موتور Canvas بدون بازسازی آن
  useEffect(() => {
    engineRef.current?.setData({ islands, user, stageOneDone });
  }, [islands, user, stageOneDone]);

  // دریافت اولیه و Polling هوشمند برای شمارنده زنده کمپین
  useEffect(() => {
    const bootId = setTimeout(() => {
      loadSession();
      loadCampaign();
      loadWorld(planetId);
    }, 0);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") {
        loadCampaign();
      }
    }, 25000);
    return () => {
      clearTimeout(bootId);
      clearInterval(id);
    };
  }, [loadSession, loadCampaign, loadWorld, planetId]);

  const handlePlantClick = () => {
    if (!user) {
      pendingEditorRef.current = true;
      setShowAuth(true);
      return;
    }
    setShowEditor(true);
  };

  const handleAuthSuccess = async (authedUser) => {
    setUser(authedUser);
    setShowAuth(false);
    await loadWorld(planetId);
    setTimeout(() => {
      engineRef.current?.focusUserIsland();
      if (pendingEditorRef.current) {
        pendingEditorRef.current = false;
        setShowEditor(true);
      }
    }, 250);
  };

  const handleLogout = async () => {
    await fetch("/api/gt/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    setShowAccount(false);
    showToast("Signed out.");
  };

  const handleSaveTree = async ({ art, msg }) => {
    setSavingTree(true);
    try {
      const res = await fetch("/api/gt/trees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ art, msg }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not save tree.");
      }
      if (data.campaign) setCampaign(data.campaign);
      await loadWorld(planetId);
      setShowEditor(false);
      showToast("Your tree is planted in the shared galaxy!");
      setTimeout(() => engineRef.current?.focusUserIsland(), 150);
    } catch (err) {
      showToast(err.message || "Could not save tree.");
    } finally {
      setSavingTree(false);
    }
  };

  const handleLikeTree = async (tree) => {
    if (!user) {
      setSelected(null);
      setShowAuth(true);
      return;
    }
    try {
      const res = await fetch(`/api/gt/trees/${tree.id}/interact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "like" }),
      });
      if (!res.ok) return;
      const data = await res.json();
      setSelected((cur) =>
        cur && cur.tree.id === tree.id
          ? {
              ...cur,
              tree: { ...cur.tree, likes: data.likes, liked: data.liked },
            }
          : cur
      );
      setIslands((prev) =>
        prev.map((isl) =>
          isl.tree?.id === tree.id
            ? {
                ...isl,
                tree: { ...isl.tree, likes: data.likes, liked: data.liked },
              }
            : isl
        )
      );
    } catch {
      // نادیده گرفتن خطای موقت
    }
  };

  const handleExplore = () => {
    const others = islands.filter(
      (o) => o.tree && (!user || o.ownerId !== user.id)
    );
    if (!others.length) {
      showToast("No other trees planted on this planet yet.");
      return;
    }
    const ids = others.map((o) => o.islandId);
    let q = exploreQueueRef.current.filter((id) => ids.includes(id));
    if (!q.length) {
      q = [...ids];
      for (let i = q.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [q[i], q[j]] = [q[j], q[i]];
      }
      if (q.length > 1 && q[0] === lastSeenRef.current) {
        q.push(q.shift());
      }
    }
    const nextId = q.shift();
    exploreQueueRef.current = q;
    lastSeenRef.current = nextId;
    const target = others.find((o) => o.islandId === nextId);
    engineRef.current?.focusIsland(target);
  };

  return (
    <div className={`gt-root ${stageOneDone ? "gt-bloom" : ""}`}>
      <canvas
        ref={canvasRef}
        className="gt-world"
        aria-label="Galaxy of floating islands"
      />

      <header className="gt-header">
        <Link to="/" className="gt-brand">
          <img
            src={HEADER_LOGO_SRC}
            alt=""
            style={{ height: 48, verticalAlign: "middle" }}
          />
          <span>
            ROK Growing Together
            <div className="gt-brand-sub">Plant a Tree. Grow Together.</div>
          </span>
        </Link>

        <div className="gt-oxy">
          <div className="gt-meter">
            <div className="gt-pct">
              <img
                src={HEADER_LEAF_SRC}
                alt=""
                style={{ height: 28, borderRadius: "50%" }}
              />
              {(Math.floor(oxygenPct * 10) / 10).toFixed(1)}%
            </div>
            <div className="gt-bar">
              <div className="gt-fill" style={{ width: `${oxygenPct}%` }} />
            </div>
          </div>
          <div className="gt-stat">
            {campaign.totalTrees.toLocaleString("en")}
            {"\n"}
            {`Goal: ${(activeStage?.goalTrees || 1000).toLocaleString("en")}`}
          </div>
          <img
            className="gt-slogan"
            src={HEADER_TREE_SRC}
            alt=""
            style={{ height: 40 }}
          />
        </div>

        <button
          type="button"
          className="gt-btn gt-btn-ghost"
          onClick={() => (user ? setShowAccount(true) : setShowAuth(true))}
        >
          <img
            src={CARD_ICON_SRC}
            alt=""
            style={{ height: 34, borderRadius: "50%" }}
          />
          {user ? user.username : "Sign in"}
        </button>
      </header>

      <div className="gt-planets">
        {[1, 2].map((p) => {
          const unlocked = (campaign.unlockedPlanets || [1]).includes(p);
          return (
            <button
              key={p}
              type="button"
              disabled={!unlocked}
              className={`gt-planet-pill ${planetId === p ? "active" : ""}`}
              onClick={() => setPlanetId(p)}
            >
              {unlocked ? `Planet ${p}` : `Planet ${p} (Locked)`}
            </button>
          );
        })}
      </div>

      {dbNotice && <div className="gt-notice">{dbNotice}</div>}

      <div className="gt-card">
        <img
          src={CARD_ICON_SRC}
          alt=""
          style={{ height: 44, borderRadius: "50%" }}
        />
        <span>
          Stage {campaign.currentStage}: {activeStage?.name || "First Atmosphere"}
          <br />
          <span className="gt-muted" style={{ fontSize: 12 }}>
            Plant a tree and help the world grow!
          </span>
        </span>
      </div>

      <div className="gt-zoom">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => engineRef.current?.zoomBy(1.4)}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => engineRef.current?.zoomBy(0.7)}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Galaxy view"
          onClick={() => {
            const ok = engineRef.current?.focusUserIsland();
            if (!ok) showToast("Sign in to jump to your island.");
          }}
        >
          ⌂
        </button>
      </div>

      <div className="gt-dock">
        <button type="button" className="gt-btn" onClick={handleExplore}>
          Explore
        </button>
        <button
          type="button"
          className="gt-btn gt-btn-primary"
          onClick={handlePlantClick}
        >
          {myTree ? "Edit my tree" : "Plant a tree"}
        </button>
      </div>

      {hoverTip && (
        <div
          className="gt-tip"
          style={{ left: hoverTip.x + 12, top: hoverTip.y + 12 }}
        >
          {hoverTip.owner}’s tree
        </div>
      )}

      {toastMsg && (
        <div className="gt-tip" style={{ left: 16, bottom: 86 }}>
          {toastMsg}
        </div>
      )}

      {showAuth && (
        <AuthModal
          onSuccess={handleAuthSuccess}
          onClose={() => {
            pendingEditorRef.current = false;
            setShowAuth(false);
          }}
        />
      )}

      {showEditor && (
        <PixelEditorModal
          existingTree={myTree}
          saving={savingTree}
          onCancel={() => setShowEditor(false)}
          onSave={handleSaveTree}
        />
      )}

      {selected && (
        <TreeInspectorModal
          tree={selected.tree}
          island={selected.island}
          isOwner={Boolean(user && selected.tree.ownerId === user.id)}
          onLike={handleLikeTree}
          onEdit={() => {
            setSelected(null);
            setShowEditor(true);
          }}
          onClose={() => setSelected(null)}
        />
      )}

      {showAccount && user && (
        <div className="gt-backdrop" onClick={() => setShowAccount(false)}>
          <div
            className="gt-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>{user.username}</h2>
            <div className="gt-muted" style={{ fontSize: 13 }}>
              Your island and tree stay in the shared galaxy after you sign out.
            </div>
            <button
              type="button"
              className="gt-btn gt-btn-primary"
              onClick={() => {
                setShowAccount(false);
                setShowEditor(true);
              }}
            >
              {myTree ? "Edit my tree" : "Plant my tree"}
            </button>
            <button type="button" className="gt-btn" onClick={handleLogout}>
              Sign out
            </button>
            <button
              type="button"
              className="gt-btn"
              onClick={() => setShowAccount(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
