"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, useTransform, useMotionValue } from "framer-motion";

const DEFAULT_ITEMS = Array.from({ length: 15 }, (_, i) => {
  const ids = [
    1015, 1025, 1039, 1043, 1044, 1050, 1062, 1069, 1074, 1080, 1084, 106, 110,
    133, 164,
  ];
  return {
    image: `https://picsum.photos/id/${ids[i % ids.length]}/600/400`,
    title: `Tile ${i + 1}`,
    href: undefined,
  };
});

const cx = (...parts) => parts.filter(Boolean).join(" ");

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * تابع محاسبه ضریب متغیر سرعت ستون‌ها بر مبنای نسبت طلایی
 * برای ایجاد حس حرکت ارگانیک چندلایه (Parallax Variance)
 * 
 * @param {number} index - شماره ستون
 * @param {number} variance - شدت تفاوت سرعت
 * @returns {number} ضریب سرعت ستون
 */
const columnFactor = (index, variance) => {
  const pseudo = ((index * 0.6180339887 + 0.35) % 1) * 2 - 1;
  return 1 + variance * pseudo;
};

/**
 * کامپوننت پخش ویدیوی لوپ هاور روی کاشی‌های پروژه
 * به محض هاور کاربر یا فوکوس، ویدیو از زمان شروع تعیین‌شده (hoverClip.start) پخش می‌شود.
 */
function TileVideo({ src, poster, hoverClip, isActive, className }) {
  const videoRef = useRef(null);
  const [showPoster, setShowPoster] = useState(true);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !src) return;

    const start = hoverClip?.start ?? 0;

    if (isActive) {
      try {
        el.currentTime = start;
      } catch {
        // ignore if not ready
      }
      const playPromise = el.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {});
      }
    } else {
      el.pause();
      try {
        el.currentTime = start;
      } catch {
        // ignore
      }
    }
  }, [isActive, src, hoverClip]);

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    const start = hoverClip?.start ?? 0;
    const end = hoverClip?.end;

    if (typeof end === "number" && el.currentTime >= end) {
      el.pause();
      try {
        el.currentTime = start;
      } catch {
        // ignore
      }
    }
  };

  const handleEnded = () => {
    const el = videoRef.current;
    if (!el) return;
    const start = hoverClip?.start ?? 0;
    el.pause();
    try {
      el.currentTime = start;
    } catch {
      // ignore
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0b12]">
      <video
        ref={videoRef}
        src={src}
        muted
        playsInline
        preload="none"
        onPlay={() => setShowPoster(false)}
        onPause={() => setShowPoster(true)}
        onEnded={handleEnded}
        onTimeUpdate={handleTimeUpdate}
        className={className}
      />
      {poster && (
        <img
          src={poster}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className={cx(
            className,
            "absolute inset-0 pointer-events-none transition-opacity duration-300",
            showPoster ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </div>
  );
}

function DriftColumn({ c, scrollYProgress, children, className }) {
  // ستون‌های زوج (۰، ۲، ۴) به سمت بالا حرکت می‌کنند: ورود از پایین (+320px)، استقرار در ۰، و خروج رو به بالا (-160px)
  // ستون‌های فرد (۱، ۳) به سمت پایین حرکت می‌کنند: ورود از بالا (-320px)، استقرار در ۰، و خروج رو به پایین (+160px)
  const isUp = c % 2 === 0;
  const enterY = isUp ? 320 : -320;
  const exitY = isUp ? -160 : 160;

  const dummyValue = useMotionValue(0.5);
  const targetProgress = scrollYProgress || dummyValue;
  const y = useTransform(
    targetProgress,
    [0, 0.22, 0.78, 1],
    [enterY, 0, 0, exitY]
  );

  return (
    <motion.div
      className={className}
      style={scrollYProgress ? { y } : undefined}
    >
      {children}
    </motion.div>
  );
}

/**
 * کامپوننت دیواره سه‌بعدی و شناور کاشی‌های پروژه (3D DriftWall).
 * 
 * ویژگی‌های کلیدی:
 * - آرایش ماتریس سه‌بعدی با زاویه دید پرسپکتیو (Perspective 3D Transform)
 * - تفکیک ستون‌ها به ۳ ستون در موبایل و ۵ ستون در دسکتاپ
 * - افکت پارالاکس حرکتی ماوس روی صفحه
 * - تشخیص هوشمند ضربه و کلیک روی کاشی‌ها حتی در زوایای سه‌بعدی (بدون elementFromPoint پرهزینه در حلقه حرکت)
 * - پخش خودکار پیش‌نمایش ویدیو با هاور کاربر و بازگشت نرم به پوستر اولیه
 * 
 * @param {Object} props
 * @param {Array} [props.items] - آرایه آیتم‌های پروژه‌ها
 * @param {number} [props.columns=5] - تعداد ستون‌های دیواره (۳ برای موبایل، ۵ برای دسکتاپ)
 * @param {import("framer-motion").MotionValue<number>} [props.scrollYProgress] - پیشرفت اسکرول والد
 * @param {number} [props.perspective=1200] - عمق پرسپکتیو سه‌بعدی به پیکسل
 * @param {Function} [props.onActiveChange] - کال‌بک تغییر پروژه فعال در هاور
 */
const DriftWall = ({
  items = DEFAULT_ITEMS,
  columns = 5,
  scrollYProgress,
  tileWidth = 200,
  tileHeight = 132,
  gap = 18,
  radius = 14,
  tilt = 16,
  turn = -14,
  roll = 0,
  perspective = 1200,
  depth = 120,
  speed = 42,
  direction = "up",
  variance = 0.45,
  parallax = 0.6,
  pauseOnHover = false,
  lift = 64,
  fade = 0.6,
  dim = 0.55,
  grayscale = false,
  overlayColor = "#060010",
  className = "",
  style,
  newTab = true, // ← جدید
  onActiveChange, // ← جدید
  previewDuration = 9500, // مدت زمان اسکرول نرم پیش‌نمایش به میلی‌ثانیه
}) => {
  const containerRef = useRef(null);
  const planeRef = useRef(null);
  const trackRefs = useRef([]);
  const rafRef = useRef(null);

  const downRef = useRef(null);

  const offsetsRef = useRef([]);
  const velocitiesRef = useRef([]);
  const hoveredColRef = useRef(-1);
  const wallHoveredRef = useRef(false);
  const pointerRef = useRef({ x: 0, y: 0 });
  const pointerDampedRef = useRef({ x: 0, y: 0 });
  const lastTsRef = useRef(null);
  const inViewRef = useRef(true);

  const [containerHeight, setContainerHeight] = useState(600);
  const [activeId, setActiveId] = useState(null);
  const activeIdRef = useRef(null);
  const releaseTimerRef = useRef(null);
  const [reduced, setReduced] = useState(prefersReducedMotion);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const columnItems = useMemo(() => {
    const cols = Array.from({ length: columns }, () => []);
    items.forEach((item, i) => cols[i % columns].push(item));
    return cols.map((col) => (col.length ? col : items.slice(0, 1)));
  }, [items, columns]);

  useEffect(() => {
    if (!onActiveChange) return;
    if (activeId === null) {
      onActiveChange(null);
      return;
    }
    const [c, , i] = activeId.split("-").map(Number);
    onActiveChange(columnItems[c]?.[i] ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const columnMeta = useMemo(() => {
    const unit = tileHeight + gap;
    return columnItems.map((col) => {
      const copyHeight = Math.max(unit, col.length * unit);
      const copies = Math.max(
        2,
        Math.ceil((containerHeight * 1.6) / copyHeight) + 1,
      );
      return { copyHeight, copies };
    });
  }, [columnItems, tileHeight, gap, containerHeight]);

  useLayoutEffect(() => {
    if (!containerRef.current) return;
    const ro = new ResizeObserver(([entry]) => {
      setContainerHeight(entry.contentRect.height || 600);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  const baseVelocities = useMemo(() => {
    const dirSign = direction === "up" ? 1 : -1;
    return columnItems.map((_, c) => {
      const altSign = c % 2 === 0 ? 1 : -1;
      return speed * columnFactor(c, variance) * dirSign * altSign;
    });
  }, [columnItems, speed, direction, variance]);

  useEffect(() => {
    offsetsRef.current = columnMeta.map(
      (meta, c) => meta.copyHeight * ((c * 0.37) % 1),
    );
    velocitiesRef.current = columnItems.map(() => 0);
  }, [columnMeta, columnItems]);

  const applyPlaneTransform = useCallback(
    (px, py) => {
      const plane = planeRef.current;
      if (!plane) return;
      plane.style.transform =
        `translate(-50%, -50%) scale(1.18) ` +
        `rotateX(${tilt + py}deg) rotateY(${turn + px}deg) rotateZ(${roll}deg) ` +
        `translateZ(${-depth}px)`;
    },
    [tilt, turn, roll, depth],
  );

  useEffect(() => {
    let cancelled = false;
    const applyStatic = () => {
      applyPlaneTransform(0, 0);
      for (let c = 0; c < trackRefs.current.length; c++) {
        const el = trackRefs.current[c];
        if (el) {
          el.style.transform = `translate3d(0, ${-(offsetsRef.current[c] ?? 0)}px, 0)`;
        }
      }
    };

    const stopLoop = () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
    };

    const animate = (ts) => {
      rafRef.current = null;
      if (lastTsRef.current === null) lastTsRef.current = ts;
      const dt = Math.min(0.05, Math.max(0, ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;

      const maxTilt = parallax * 8;
      const targetX = pointerRef.current.x * maxTilt;
      const targetY = -pointerRef.current.y * maxTilt;
      const damp = 1 - Math.exp(-dt / 0.12);
      pointerDampedRef.current.x +=
        (targetX - pointerDampedRef.current.x) * damp;
      pointerDampedRef.current.y +=
        (targetY - pointerDampedRef.current.y) * damp;
      applyPlaneTransform(
        pointerDampedRef.current.x,
        pointerDampedRef.current.y,
      );

      for (let c = 0; c < trackRefs.current.length; c++) {
        const meta = columnMeta[c];
        if (!meta) continue;
        const paused = wallHoveredRef.current && pauseOnHover;
        const factor = paused || hoveredColRef.current === c ? 0 : 1;
        const target = baseVelocities[c] * factor;

        const ease = 1 - Math.exp(-dt / (target === 0 ? 0.16 : 0.28));
        velocitiesRef.current[c] +=
          (target - velocitiesRef.current[c]) * ease;
        let next =
          (offsetsRef.current[c] ?? 0) + velocitiesRef.current[c] * dt;
        next = ((next % meta.copyHeight) + meta.copyHeight) % meta.copyHeight;
        offsetsRef.current[c] = next;

        const el = trackRefs.current[c];
        if (el) el.style.transform = `translate3d(0, ${-next}px, 0)`;
      }

      if (!cancelled && !reduced && inViewRef.current && !document.hidden) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        lastTsRef.current = null;
      }
    };

    const syncLoop = () => {
      stopLoop();
      if (reduced || !inViewRef.current || document.hidden) {
        pointerDampedRef.current = { x: 0, y: 0 };
        applyStatic();
        return;
      }
      rafRef.current = requestAnimationFrame(animate);
    };

    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (entries) => {
              inViewRef.current = entries[0]?.isIntersecting ?? true;
              syncLoop();
            },
            { rootMargin: "150px" }
          )
        : null;
    if (io && containerRef.current) io.observe(containerRef.current);

    const onVisibility = () => syncLoop();
    document.addEventListener("visibilitychange", onVisibility);

    syncLoop();
    return () => {
      cancelled = true;
      stopLoop();
      if (io) io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    baseVelocities,
    columnMeta,
    pauseOnHover,
    parallax,
    reduced,
    applyPlaneTransform,
  ]);

  useEffect(() => {
    return () => {
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
    };
  }, []);

  const activate = useCallback((id, index) => {
    if (releaseTimerRef.current) {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
    activeIdRef.current = id;
    hoveredColRef.current = index;
    setActiveId(id);
  }, []);
  const release = useCallback(() => {
    if (releaseTimerRef.current) {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }
    activeIdRef.current = null;
    hoveredColRef.current = -1;
    setActiveId(null);
  }, []);

  const handlePointerMove = useCallback(
    (e) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (parallax > 0 && !reduced) {
        pointerRef.current = {
          x: (e.clientX - rect.left) / rect.width - 0.5,
          y: (e.clientY - rect.top) / rect.height - 0.5,
        };
      }
      const tile = e.target?.closest ? e.target.closest("[data-tile-id]") : null;
      if (!tile) {
        if (activeIdRef.current !== null && !releaseTimerRef.current) {
          releaseTimerRef.current = setTimeout(() => {
            release();
            releaseTimerRef.current = null;
          }, 160);
        }
        return;
      }
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      const id = tile.dataset.tileId;
      if (id === activeIdRef.current) return;
      activeIdRef.current = id;
      hoveredColRef.current = Number(tile.dataset.col);
      setActiveId(id);
    },
    [parallax, reduced, release],
  );

  const handlePointerLeaveWall = useCallback(() => {
    wallHoveredRef.current = false;
    pointerRef.current = { x: 0, y: 0 };
    release();
  }, [release]);

  const handlePointerDown = useCallback((e) => {
    const tile = e.target?.closest?.("[data-tile-id]");
    downRef.current = {
      id: tile?.dataset.tileId ?? activeIdRef.current,
      x: e.clientX,
      y: e.clientY,
    };
  }, []);

  const navigate = useNavigate();

  const handleClick = useCallback(
    (e) => {
      // اگر کلیک مستقیم روی خود تایل افتاده، Link یا a خودشان عمل می‌کنند
      if (e.target.closest?.("[data-tile-id]")) return;

      const down = downRef.current;
      if (!down?.id) return;
      // کشیدن موس کلیک حساب نمی‌شود
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) return;

      const [c, , i] = down.id.split("-").map(Number);
      const item = columnItems[c]?.[i];
      if (!item?.href) return;

      if (item.href.startsWith("http")) {
        if (newTab) window.open(item.href, "_blank", "noopener,noreferrer");
        else window.location.assign(item.href);
      } else {
        navigate(item.href);
      }
    },
    [columnItems, navigate, newTab],
  );

  const hasMask = fade > 0;
  const maskStyle = hasMask
    ? "radial-gradient(ellipse 78% 82% at 50% 46%, #000 var(--dw-edge), transparent 100%), " +
      "linear-gradient(to top, #000 var(--dw-edge), transparent 100%)"
    : undefined;

  const cssVars = useMemo(() => {
    const vars = {
      "--dw-tile-w": `${tileWidth}px`,
      "--dw-tile-h": `${tileHeight}px`,
      "--dw-gap": `${gap}px`,
      "--dw-radius": `${radius}px`,
      "--dw-lift": `${lift}px`,
      "--dw-dim": dim,
      "--dw-gray": grayscale ? 1 : 0,
      "--dw-overlay": overlayColor,
      "--dw-edge": `${Math.max(0, (1 - fade) * 100)}%`,
      "--dw-scroll-duration": `${previewDuration}ms`,
      perspective: `${perspective}px`,
      perspectiveOrigin: "50% 50%",
      ...style,
    };
    if (maskStyle) {
      vars.WebkitMaskImage = maskStyle;
      vars.maskImage = maskStyle;
      vars.WebkitMaskComposite = "source-in";
      vars.maskComposite = "intersect";
    }
    return vars;
  }, [
    tileWidth,
    tileHeight,
    gap,
    radius,
    lift,
    dim,
    grayscale,
    overlayColor,
    fade,
    perspective,
    previewDuration,
    maskStyle,
    style,
  ]);

  const tileClass = cx(
    "group/tile relative block flex-none cursor-pointer outline-none",
    "w-full h-[calc(var(--dw-tile-h)+var(--dw-gap))] [transform-style:preserve-3d]",
  );
  const innerClass = cx(
    "absolute inset-[calc(var(--dw-gap)/2)] block overflow-hidden bg-[#0b0b12]",
    "rounded-[var(--dw-radius)] opacity-100 [transform:translateZ(0)]",
    "transition-[transform,opacity,box-shadow] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
    "group-[.is-active]/tile:opacity-100 group-[.is-active]/tile:[transform:translateZ(var(--dw-lift))]",
    "group-[.is-active]/tile:shadow-[0_24px_60px_-18px_rgba(0,0,0,0.7)]",
    "group-focus-visible/tile:opacity-100 group-focus-visible/tile:[transform:translateZ(var(--dw-lift))]",
    "group-focus-visible/tile:shadow-[0_24px_60px_-18px_rgba(0,0,0,0.7),0_0_0_2px_rgba(255,255,255,0.9)]",
  );
  const imgClass = cx(
    "block h-full w-full select-none object-cover",
    "[filter:grayscale(var(--dw-gray))_saturate(0.92)]",
    "transition-[filter] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
    "group-[.is-active]/tile:[filter:grayscale(0)_saturate(1.05)] group-focus-visible/tile:[filter:grayscale(0)_saturate(1.05)]",
  );
  const scrollImgClass = cx(
    "block w-full select-none will-change-transform",
    "[filter:grayscale(var(--dw-gray))_saturate(0.92)]",
    "[transform:translate3d(0,0,0)]",
    "transition-[transform,filter] duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)]",
    "group-[.is-active]/tile:[transform:translate3d(0,calc(-100%+var(--dw-tile-h)),0)] group-[.is-active]/tile:duration-[var(--dw-scroll-duration)] group-[.is-active]/tile:ease-[cubic-bezier(0.35,0,0.25,1)] group-[.is-active]/tile:[filter:grayscale(0)_saturate(1.05)]",
    "group-hover/tile:[transform:translate3d(0,calc(-100%+var(--dw-tile-h)),0)] group-hover/tile:duration-[var(--dw-scroll-duration)] group-hover/tile:ease-[cubic-bezier(0.35,0,0.25,1)] group-hover/tile:[filter:grayscale(0)_saturate(1.05)]",
    "group-focus-visible/tile:[transform:translate3d(0,calc(-100%+var(--dw-tile-h)),0)] group-focus-visible/tile:duration-[var(--dw-scroll-duration)] group-focus-visible/tile:ease-[cubic-bezier(0.35,0,0.25,1)] group-focus-visible/tile:[filter:grayscale(0)_saturate(1.05)]",
  );
  const overlayClass = cx(
    "pointer-events-none absolute inset-0 bg-[var(--dw-overlay)] opacity-[0.42]",
    "transition-opacity duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
    "group-[.is-active]/tile:opacity-0 group-focus-visible/tile:opacity-0",
  );

  const renderTile = (item, id, colIndex, copyIndex = 0) => {
    const isCurrentActive = activeId === id;
    const isVideo = Boolean(item.video);
    const scrollSrc = item.scrollImage || item.fullImage;
    const isScrollable = Boolean(scrollSrc && !isVideo);
    const imgLoading = copyIndex === 0 ? "eager" : "lazy";

    const inner = (
      <span className={innerClass}>
        {isVideo ? (
          <TileVideo
            src={item.video}
            poster={item.image}
            hoverClip={item.hoverClip}
            isActive={isCurrentActive}
            className={cx(
              "block h-full w-full select-none object-cover",
              "[filter:grayscale(var(--dw-gray))_saturate(0.92)]",
              "transition-[filter] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              "group-[.is-active]/tile:[filter:grayscale(0)_saturate(1.08)] group-focus-visible/tile:[filter:grayscale(0)_saturate(1.08)]",
            )}
          />
        ) : isScrollable ? (
          <img
            src={scrollSrc}
            alt={item.title ?? ""}
            loading={imgLoading}
            decoding="async"
            draggable={false}
            className={scrollImgClass}
          />
        ) : (
          <img
            src={item.image}
            alt={item.title ?? ""}
            loading={imgLoading}
            decoding="async"
            draggable={false}
            className={imgClass}
          />
        )}
        <span className={overlayClass} aria-hidden="true" />
      </span>
    );
    const commonProps = {
      className: cx(tileClass, isCurrentActive && "is-active"),
      "data-tile-id": id,
      "data-col": colIndex,
      onPointerEnter: () => activate(id, colIndex),
      onFocus: () => activate(id, colIndex),
      onBlur: release,
    };
    if (item.href) {
      const isExternal = item.href.startsWith("http");
      if (isExternal) {
        return (
          <a
            key={id}
            href={item.href}
            target={newTab ? "_blank" : undefined}
            rel={newTab ? "noreferrer noopener" : undefined}
            {...commonProps}
          >
            {inner}
          </a>
        );
      }
      return (
        <Link key={id} to={item.href} {...commonProps}>
          {inner}
        </Link>
      );
    }
    return (
      <div
        key={id}
        aria-label={item.title ?? undefined}
        {...commonProps}
      >
        {inner}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className={cx("relative h-full w-full overflow-hidden isolate [transform-style:flat]", className)}
      style={cssVars}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      onPointerEnter={() => {
        wallHoveredRef.current = true;
      }}
      onPointerLeave={handlePointerLeaveWall}
      role="group"
      aria-label="Drifting wall of tiles"
    >
      <div
        ref={planeRef}
        className="absolute left-1/2 top-1/2 flex cursor-pointer flex-row [transform-style:preserve-3d] [transform-origin:50%_50%] will-change-transform"
      >
        {columnItems.map((col, c) => {
          const meta = columnMeta[c];
          const copies = Array.from({ length: meta.copies });
          return (
            <DriftColumn
              key={`col-${c}`}
              c={c}
              scrollYProgress={scrollYProgress}
              className="relative w-[calc(var(--dw-tile-w)+var(--dw-gap))] [transform-style:preserve-3d]"
            >
              <div
                className="flex flex-col [transform-style:preserve-3d] will-change-transform"
                ref={(el) => (trackRefs.current[c] = el)}
              >
                {copies.map((_, copyIndex) =>
                  col.map((item, itemIndex) =>
                    renderTile(item, `${c}-${copyIndex}-${itemIndex}`, c, copyIndex),
                  ),
                )}
              </div>
            </DriftColumn>
          );
        })}
      </div>
    </div>
  );
};

export default DriftWall;
