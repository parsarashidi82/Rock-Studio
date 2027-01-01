import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import PixelSprite from "../components/features/GrowingTogether/PixelSprite";
import {
  ACCOUNT_AVATAR,
  CARD_ICON,
  HEADER_LEAF,
  HEADER_LOGO,
  HEADER_TREE,
  OXY_SPROUT,
} from "../components/features/GrowingTogether/sprites";
import { createWorldEngine } from "../components/features/GrowingTogether/worldEngine";
const PixelEditorModal = lazy(() => import("../components/features/GrowingTogether/PixelEditorModal"));
const TreeInspectorModal = lazy(() => import("../components/features/GrowingTogether/TreeInspectorModal"));
const AuthModal = lazy(() => import("../components/features/GrowingTogether/AuthModal"));
const AccountModal = lazy(() => import("../components/features/GrowingTogether/AccountModal"));
import { fetchJson } from "../lib/fetchJson";
import { applySeo, resetSeo } from "../lib/seo";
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

const FRIENDLY_DB_NOTICE =
  "Live world connection is temporarily unavailable. You can still explore; saving will resume once service is back.";

/**
 * صفحه کمپین تعاملی ROK – Growing Together (/growing-together).
 */
export default function GrowingTogether() {
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const exploreQueueRef = useRef([]);
  const lastSeenRef = useRef(null);
  const pendingEditorRef = useRef(false);
  const focusIslandAfterLoadRef = useRef(false);
  const focusTimersRef = useRef(new Set());
  const toastTimerRef = useRef(null);
  const likePendingRef = useRef(false);
  const userRef = useRef(null);
  const modalOpenRef = useRef(false);
  const worldReqSeqRef = useRef(0);
  const worldAbortRef = useRef(null);
  // بازدیدهایی که در همین نشست مرورگر برای کاربر فعلی ثبت شده‌اند (برای جلوگیری از ارسال درخواست تکراری در کلیک‌های پیاپی)
  const viewedTreesRef = useRef(new Set());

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
  const [likeBusy, setLikeBusy] = useState(false);

  const anyModalOpen = showAuth || showEditor || showAccount || Boolean(selected);

  useEffect(() => {
    modalOpenRef.current = anyModalOpen;
    userRef.current = user;
  }, [anyModalOpen, user]);

  const showToast = useCallback((text) => {
    setToastMsg(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg("");
      toastTimerRef.current = null;
    }, 3600);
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
    const stages = campaign.stages?.length ? campaign.stages : DEFAULT_CAMPAIGN.stages;
    return stages.find((s) => !s.completed) || stages[stages.length - 1];
  }, [campaign]);

  const oxygenPct = useMemo(() => {
    const goal = activeStage?.goalTrees || 1000;
    return Math.min(100, (campaign.totalTrees / goal) * 100);
  }, [campaign.totalTrees, activeStage]);

  // فهرست داینامیک سیاره‌ها از وضعیت کمپین (اتحاد سیاره‌های باز و مراحل + ۱)
  const planetOptions = useMemo(() => {
    const allSet = new Set([1]);
    (campaign.unlockedPlanets || []).forEach((p) => {
      const n = Number(p);
      if (Number.isInteger(n) && n >= 1 && n <= 50) allSet.add(n);
    });
    (campaign.stages || []).forEach((s) => {
      const base = Number(s.unlocksPlanet);
      if (Number.isInteger(base) && base >= 1) {
        allSet.add(base);
        if (base + 1 <= 50) allSet.add(base + 1);
      }
    });
    const unlockedSet = new Set(
      (campaign.unlockedPlanets?.length ? campaign.unlockedPlanets : [1]).map(Number)
    );
    return [...allSet]
      .sort((a, b) => a - b)
      .map((id) => ({ id, unlocked: unlockedSet.has(id) }));
  }, [campaign]);

  const loadCampaign = useCallback(async () => {
    try {
      const data = await fetchJson("/api/gt/campaign", { credentials: "same-origin" });
      setCampaign(data);
      setDbNotice("");
      return true;
    } catch {
      setDbNotice((prev) => prev || FRIENDLY_DB_NOTICE);
      return false;
    }
  }, []);

  // دریافت دنیای هر سیاره با محافظ درخواست‌های کهنه (Race Condition) و AbortController
  const loadWorld = useCallback(async (targetPlanet, externalSignal) => {
    const seq = ++worldReqSeqRef.current;
    if (!externalSignal) {
      if (worldAbortRef.current) worldAbortRef.current.abort();
      const controller = new AbortController();
      worldAbortRef.current = controller;
      externalSignal = controller.signal;
    }

    try {
      const data = await fetchJson(
        `/api/gt/trees?planet=${encodeURIComponent(targetPlanet)}`,
        { credentials: "same-origin", signal: externalSignal }
      );
      if (seq !== worldReqSeqRef.current) return false;
      setIslands(Array.isArray(data.islands) ? data.islands : []);
      return true;
    } catch (err) {
      if (err?.name === "AbortError" || seq !== worldReqSeqRef.current) return false;
      setDbNotice((prev) => prev || FRIENDLY_DB_NOTICE);
      return false;
    }
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const data = await fetchJson("/api/gt/auth/me", { credentials: "same-origin" });
      setUser(data.user || null);
    } catch {
      setUser(null);
    }
  }, []);

  // راه‌اندازی یک‌باره موتور Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const engine = createWorldEngine(canvas, {
      onHover: (tip) => {
        if (modalOpenRef.current) {
          setHoverTip(null);
          return;
        }
        setHoverTip(tip);
      },
      onSelectTree: async (tree, island) => {
        setSelected({ tree, island });
        const viewer = userRef.current;
        // بازدید فقط برای کاربر لاگین‌شده (به‌جز صاحب درخت) حساب می‌شود
        if (!viewer || tree.ownerId === viewer.id) return;
        const viewKey = `${viewer.id}:${tree.id}`;
        // جلوگیری از ارسال درخواست پیاپی برای همان درخت در این نشست؛ سرور هم با جدول UNIQUE تضمین یکتا بودن دائمی را می‌دهد
        if (viewedTreesRef.current.has(viewKey)) return;
        viewedTreesRef.current.add(viewKey);
        try {
          const data = await fetchJson(`/api/gt/trees/${tree.id}/interact`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ action: "view" }),
          });
          if (typeof data.views === "number") {
            setSelected((cur) =>
              cur && cur.tree.id === tree.id
                ? { ...cur, tree: { ...cur.tree, views: data.views } }
                : cur
            );
            setIslands((prev) =>
              prev.map((isl) =>
                isl.tree?.id === tree.id
                  ? { ...isl, tree: { ...isl.tree, views: data.views } }
                  : isl
              )
            );
          }
        } catch {
          // ثبت بازدید غیربحرانی است؛ در صورت خطای موقت کلید آزاد می‌شود تا تلاش مجدد ممکن باشد
          viewedTreesRef.current.delete(viewKey);
        }
      },
    });
    engineRef.current = engine;

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // متادیتای سئوی اختصاصی صفحه کمپین
  useEffect(() => {
    applySeo({
      title: "ROK Growing Together — Plant a Tree. Grow Together.",
      description:
        "Plant your pixel tree on a floating island and grow a living galaxy together with the global Rok Studio community.",
      path: "/growing-together",
    });
    return () => resetSeo();
  }, []);

  // همگام‌سازی داده‌ها با موتور Canvas بدون بازسازی آن
  useEffect(() => {
    engineRef.current?.setData({ islands, user, stageOneDone });
  }, [islands, user, stageOneDone]);

  // توقف رندر پس‌زمینه هنگام باز بودن ادیتور یا فرم ورود برای صرفه‌جویی در CPU/GPU
  useEffect(() => {
    engineRef.current?.setPaused(Boolean(showEditor || showAuth || showAccount));
  }, [showEditor, showAuth, showAccount]);

  // فوکوس روی جزیره کاربر پس از کامل شدن لود جزیره‌ها (مثلاً بعد از تغییر سیاره یا کاشت درخت)
  useEffect(() => {
    if (!focusIslandAfterLoadRef.current || !user) return undefined;
    const found = islands.some((o) => o.ownerId === user.id);
    if (found) {
      focusIslandAfterLoadRef.current = false;
      engineRef.current?.focusUserIsland();
      return undefined;
    }
    // اگر جزیره در این سیاره نبود، تمرکز فقط یک‌بار ریست شود و فلگ آزاد بماند تا لودهای بعدی دوربین را نکشند
    const release = setTimeout(() => {
      focusIslandAfterLoadRef.current = false;
    }, 1200);
    return () => clearTimeout(release);
  }, [islands, user]);

  // دریافت اولیه نشست/کمپین؛ پس از آن فقط هر ۶۰ ثانیه و وقتی صفحه واقعاً فعال است.
  // از setTimeout زنجیره‌ای استفاده می‌کنیم تا درخواست‌های کند روی هم انباشته نشوند.
  useEffect(() => {
    let disposed = false;
    let timer = null;
    let campaignInFlight = false;

    const refreshCampaign = async () => {
      if (disposed) return;
      if (document.visibilityState === "visible" && !modalOpenRef.current && !campaignInFlight) {
        campaignInFlight = true;
        try {
          await loadCampaign();
        } finally {
          campaignInFlight = false;
        }
      }
      if (!disposed) timer = setTimeout(refreshCampaign, 60_000);
    };

    const bootId = setTimeout(() => {
      loadSession();
      refreshCampaign();
    }, 0);

    return () => {
      disposed = true;
      clearTimeout(bootId);
      if (timer) clearTimeout(timer);
    };
  }, [loadSession, loadCampaign]);

  // بارگذاری اولیه جهان و سپس تازه‌سازی هر ۶۰ ثانیه؛ درخواست‌ها overlap نمی‌شوند.
  useEffect(() => {
    let disposed = false;
    let timer = null;
    let worldInFlight = false;
    const controller = new AbortController();

    const refreshWorld = async (signal) => {
      if (disposed) return;
      if (document.visibilityState === "visible" && !modalOpenRef.current && !worldInFlight) {
        worldInFlight = true;
        try {
          await loadWorld(planetId, signal);
        } finally {
          worldInFlight = false;
        }
      }
      if (!disposed) timer = setTimeout(() => refreshWorld(), 60_000);
    };

    const initialLoadTimer = setTimeout(() => refreshWorld(controller.signal), 0);

    return () => {
      disposed = true;
      clearTimeout(initialLoadTimer);
      if (timer) clearTimeout(timer);
      controller.abort();
      worldReqSeqRef.current += 1;
    };
  }, [planetId, loadWorld]);

  // پاک‌سازی تایمر توست و تایمرهای فوکوس هنگام خروج
  useEffect(() => {
    const timers = focusTimersRef.current;
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      if (worldAbortRef.current) worldAbortRef.current.abort();
    };
  }, []);

  const scheduleFocusUserIsland = (delayMs) => {
    const timer = setTimeout(() => {
      focusTimersRef.current.delete(timer);
      engineRef.current?.focusUserIsland();
    }, delayMs);
    focusTimersRef.current.add(timer);
    return timer;
  };

  const handlePlanetChange = (nextPlanet) => {
    if (nextPlanet === planetId) return;
    setPlanetId(nextPlanet);
    setSelected(null);
  };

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
    const timer = setTimeout(() => {
      focusTimersRef.current.delete(timer);
      engineRef.current?.focusUserIsland();
      if (pendingEditorRef.current) {
        pendingEditorRef.current = false;
        setShowEditor(true);
      }
    }, 250);
    focusTimersRef.current.add(timer);
  };

  const handleLogout = async () => {
    try {
      await fetchJson("/api/gt/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // در صورت خطای شبکه هم وضعیت محلی پاک می‌شود
    }
    setUser(null);
    setShowAccount(false);
    // پاک‌سازی وضعیت liked شخصی از همه درخت‌های نمایش‌داده‌شده
    setIslands((prev) =>
      prev.map((isl) =>
        isl.tree ? { ...isl, tree: { ...isl.tree, liked: false } } : isl
      )
    );
    setSelected((cur) =>
      cur ? { ...cur, tree: { ...cur.tree, liked: false } } : cur
    );
    showToast("Signed out.");
    loadWorld(planetId);
  };

  const handleSaveTree = async ({ art, msg }) => {
    if (savingTree) return;
    setSavingTree(true);
    try {
      const data = await fetchJson("/api/gt/trees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ art, msg }),
      });
      if (data.campaign) setCampaign(data.campaign);

      const targetPlanet =
        Number.isInteger(Number(data.planetId)) && Number(data.planetId) >= 1
          ? Number(data.planetId)
          : planetId;
      const planetChanged = targetPlanet !== planetId;
      focusIslandAfterLoadRef.current = true;

      if (planetChanged) {
        setPlanetId(targetPlanet);
      } else {
        await loadWorld(targetPlanet);
      }

      setShowEditor(false);
      showToast("Your tree is planted in the shared galaxy!");
      scheduleFocusUserIsland(planetChanged ? 450 : 200);
    } catch (err) {
      if (err.status === 401) {
        setShowEditor(false);
        setUser(null);
        pendingEditorRef.current = true;
        setShowAuth(true);
        showToast("Your session expired. Please sign in again.");
      } else {
        showToast(err.message || "Could not save tree.");
      }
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
    if (likePendingRef.current || !tree?.id) return;
    likePendingRef.current = true;
    setLikeBusy(true);
    try {
      const data = await fetchJson(`/api/gt/trees/${tree.id}/interact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: tree.liked ? "unlike" : "like" }),
      });
      const patch = (t) => ({
        ...t,
        likes: typeof data.likes === "number" ? data.likes : t.likes,
        liked: typeof data.liked === "boolean" ? data.liked : !t.liked,
      });
      setSelected((cur) =>
        cur && cur.tree.id === tree.id ? { ...cur, tree: patch(cur.tree) } : cur
      );
      setIslands((prev) =>
        prev.map((isl) =>
          isl.tree?.id === tree.id ? { ...isl, tree: patch(isl.tree) } : isl
        )
      );
    } catch (err) {
      if (err.status === 401) {
        setUser(null);
        showToast("Please sign in again to like trees.");
      } else {
        showToast(err.message || "Could not update like.");
      }
    } finally {
      likePendingRef.current = false;
      setLikeBusy(false);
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
    <div className={`gt-root ${stageOneDone ? "gt-bloom" : ""}`} dir="ltr">
      <h1 className="sr-only">ROK Growing Together — Plant a Tree. Grow Together.</h1>
      <canvas
        ref={canvasRef}
        className="gt-world"
        aria-label="Interactive galaxy of floating islands. Use Explore to visit other trees."
      />

      <header className="gt-header">
        <Link to="/" className="gt-brand" aria-label="ROK Studio Home">
          <PixelSprite sprite={HEADER_LOGO} height={48} style={{ verticalAlign: "middle" }} />
          <span>
            ROK Growing Together
            <div className="gt-brand-sub">Plant a Tree. Grow Together.</div>
          </span>
        </Link>

        <div className="gt-oxy">
          <div className="gt-meter">
            <div className="gt-pct">
              <PixelSprite sprite={OXY_SPROUT} height={34} className="gt-pct-icon" />
              {(Math.floor(oxygenPct * 10) / 10).toFixed(1)}%
            </div>
            <div className="gt-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(oxygenPct)}>
              <div className="gt-fill" style={{ width: `${oxygenPct}%` }} />
            </div>
          </div>
          <div className="gt-stat-tree">
            <PixelSprite sprite={HEADER_LEAF} height={44} />
          </div>
          <div className="gt-stat">
            {Number(campaign.totalTrees || 0).toLocaleString("en")}
            {"\n"}
            {`Goal: ${Number(activeStage?.goalTrees || 1000).toLocaleString("en")}`}
          </div>
          <div className="gt-slogan">
            <PixelSprite sprite={HEADER_TREE} height={40} className="gt-globe-icon" />
            <span className="gt-slogan-text">{"A Greener\nTomorrow"}</span>
          </div>
        </div>

        <button
          type="button"
          className="gt-account" aria-label={user ? "Account" : "Sign in"}
          onClick={() => (user ? setShowAccount(true) : setShowAuth(true))}
        >
          <PixelSprite sprite={ACCOUNT_AVATAR} height={60} className="gt-account-avatar" />
          {user ? user.username : "Sign in"}
        </button>
      </header>

      <div className="gt-planets" role="group" aria-label="Planets">
        {planetOptions.map(({ id, unlocked }) => (
          <button
            key={id}
            type="button"
            disabled={!unlocked}
            className={`gt-planet-pill ${planetId === id ? "active" : ""}`}
            aria-pressed={planetId === id}
            onClick={() => unlocked && handlePlanetChange(id)}
          >
            {unlocked ? `Planet ${id}` : `Planet ${id} (Locked)`}
          </button>
        ))}
      </div>

      {dbNotice && (
        <div className="gt-notice" role="status">
          {dbNotice}
        </div>
      )}

      <div className="gt-card">
        <PixelSprite sprite={CARD_ICON} height={44} style={{ borderRadius: "50%" }} />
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
          aria-label="Focus my island"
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

      {hoverTip && !anyModalOpen && (
        <div
          className="gt-tip"
          style={{
            left: Math.max(8, Math.min(hoverTip.x + 12, window.innerWidth - 170)),
            top: Math.max(8, Math.min(hoverTip.y + 12, window.innerHeight - 44)),
          }}
        >
          {hoverTip.label || `${hoverTip.owner}’s tree`}
        </div>
      )}

      {toastMsg && (
        <div className="gt-toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}

      {showAuth && (
        <Suspense fallback={null}>
        <AuthModal
          onSuccess={handleAuthSuccess}
          onClose={() => {
            pendingEditorRef.current = false;
            setShowAuth(false);
          }}
        />
        </Suspense>
      )}

      {showEditor && (
        <Suspense fallback={null}>
        <PixelEditorModal
          existingTree={myTree}
          saving={savingTree}
          onCancel={() => setShowEditor(false)}
          onSave={handleSaveTree}
        />
        </Suspense>
      )}

      {selected && (
        <Suspense fallback={null}>
        <TreeInspectorModal
          tree={selected.tree}
          island={selected.island}
          isOwner={Boolean(user && selected.tree.ownerId === user.id)}
          onLike={handleLikeTree}
          likeDisabled={likeBusy}
          onEdit={() => {
            setSelected(null);
            setShowEditor(true);
          }}
          onClose={() => setSelected(null)}
        />
        </Suspense>
      )}

      {showAccount && user && (
        <Suspense fallback={null}>
        <AccountModal
          user={user}
          myTree={myTree}
          onEditTree={() => setShowEditor(true)}
          onLogout={handleLogout}
          onClose={() => setShowAccount(false)}
        />
        </Suspense>
      )}
    </div>
  );
}
