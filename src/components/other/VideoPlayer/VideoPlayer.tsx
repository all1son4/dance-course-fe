"use client";

import { useTranslations } from "next-intl";
import {
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import PreviewClip from "@/components/other/PreviewClip";
import { INSTAGRAM_BASE_URL } from "@/constants/links";
import { PAGE_VIDEOS } from "@/constants/page-videos";
import { trackAnalyticsEvent } from "@/lib/mixpanel-analytics";
import { Play } from "@/svg";

import { formatVideoTime, parseIsoDuration } from "./video-time";
import VideoControls from "./VideoControls";
import {
  BufferingRing,
  CenterButton,
  DurationChip,
  PosterOverlay,
  VideoWrap,
} from "./VideoPlayer.styles";
import type { TVideoPlayerProps } from "./VideoPlayer.types";

/**
 * How long the controls stay after the last pointer move, tap or use. A tap
 * gets longer: a phone user first looks at the controls, then decides.
 */
const CONTROLS_HIDE_DELAY_MS = { mouse: 2000, touch: 3000 } as const;

const INSTAGRAM_HOST = "instagram.com";
const INSTAGRAM_SHORT_HOST = "instagr.am";
const INSTAGRAM_WINDOW_TARGET = "_blank";
const INSTAGRAM_WINDOW_FEATURES = "noopener,noreferrer";

const getInstagramPostUrl = (value: string): string | null => {
  if (!value) return null;

  try {
    const url = new URL(value.trim());
    const host = url.hostname.replace("www.", "");
    if (host !== INSTAGRAM_HOST && host !== INSTAGRAM_SHORT_HOST) return null;

    const parts = url.pathname.split("/").filter(Boolean);
    const type = parts[0];
    const id = parts[1];

    if (!id) return null;
    if (type === "reel" || type === "p" || type === "tv") {
      return `${INSTAGRAM_BASE_URL}/${type}/${id}/`;
    }
  } catch {
    // Malformed values fall through to the native-video branch.
  }

  return null;
};

const isSpaceShortcut = (event: KeyboardEvent): boolean =>
  event.code === "Space" || event.key === " " || event.key === "Spacebar";

const shouldIgnorePauseShortcut = (
  element: Element | null,
  playButton: HTMLButtonElement | null,
): boolean => {
  if (!element) return false;
  // The play button answers Space/Enter itself (its click toggles playback),
  // so the document-level shortcut must not pause underneath it as well.
  if (playButton && playButton.contains(element)) return true;

  const tag = element.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "BUTTON" || tag === "A") return true;

  return (element as HTMLElement).isContentEditable;
};

export default function VideoPlayer({
  analyticsId,
  src,
  previewSrc,
  type = "video/mp4",
  poster,
  posterColor,
  preload = "none",
  className,
  maxWidth = "100%",
  width = "100%",
  height = "auto",
  aspectRatio = "2 / 1",
  radius = "100px",
  buttonSize = "95px",
  iconSize = "40px",
  playLabel,
  loop = false,
  muted = false,
  playsInline = true,
}: TVideoPlayerProps) {
  const t = useTranslations("Common");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>("mouse");
  const playButtonRef = useRef<HTMLButtonElement | null>(null);
  const hasTrackedStartRef = useRef(false);
  const hasTrackedCompletionRef = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  /** Asked to play, but no frame has been rendered yet. */
  const [isBuffering, setIsBuffering] = useState(false);
  const [areControlsShown, setAreControlsShown] = useState(false);

  const instagramPostUrl = useMemo(() => getInstagramPostUrl(src), [src]);
  const isInstagram = Boolean(instagramPostUrl);
  const videoProvider = isInstagram ? "instagram" : "native";
  const resolvedPlayLabel = playLabel ?? t("playVideo");
  const knownDuration = parseIsoDuration(PAGE_VIDEOS[src]?.duration);
  const hasControls = !isInstagram;
  // They follow the pointer or a tap; a pause clears them, so a small player
  // shows only the big glass button then, as on the variant A mockup.
  const isControlsVisible = hasStarted && areControlsShown;

  const showControls = useCallback(() => {
    setAreControlsShown(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(
      () => {
        hideTimerRef.current = null;
        // A keyboard user working the controls keeps them.
        const focused = document.activeElement;
        if (focused?.closest("[data-video-controls]")) return;
        setAreControlsShown(false);
      },
      CONTROLS_HIDE_DELAY_MS[lastPointerTypeRef.current === "mouse" ? "mouse" : "touch"],
    );
  }, []);

  useEffect(
    () => () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    setIsPlaying(false);
    setHasStarted(false);
    setIsBuffering(false);
    hasTrackedStartRef.current = false;
    hasTrackedCompletionRef.current = false;
  }, [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (isInstagram || !video) return undefined;

    const handlePlay = () => {
      setIsPlaying(true);
      setHasStarted(true);
      // With preload="none" nothing is buffered when play is pressed: the
      // poster would sit frozen, and the button gone, until the first frame
      // arrives - the ring covers that wait.
      setIsBuffering(video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);

      if (analyticsId && !hasTrackedStartRef.current) {
        hasTrackedStartRef.current = true;
        void trackAnalyticsEvent("video_started", {
          video_id: analyticsId,
          video_provider: videoProvider,
        });
      }
    };

    const handlePause = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setAreControlsShown(false);

      if (analyticsId && hasTrackedStartRef.current && !hasTrackedCompletionRef.current) {
        void trackAnalyticsEvent("video_paused", {
          video_id: analyticsId,
          video_provider: videoProvider,
        });
      }
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setIsBuffering(false);

      if (analyticsId && !hasTrackedCompletionRef.current) {
        hasTrackedCompletionRef.current = true;
        void trackAnalyticsEvent("video_completed", {
          video_id: analyticsId,
          video_provider: videoProvider,
        });
      }
    };

    const handleWaiting = () => setIsBuffering(true);
    const stopBuffering = () => setIsBuffering(false);

    const listeners = [
      ["play", handlePlay],
      ["pause", handlePause],
      ["ended", handleEnded],
      ["waiting", handleWaiting],
      ["playing", stopBuffering],
      ["canplay", stopBuffering],
      ["error", stopBuffering],
    ] as const;
    listeners.forEach(([type, listener]) => video.addEventListener(type, listener));

    if (!video.paused) {
      setIsPlaying(true);
      setHasStarted(true);
    }

    return () => {
      listeners.forEach(([type, listener]) => video.removeEventListener(type, listener));
    };
  }, [analyticsId, isInstagram, src, videoProvider]);

  const handlePlay = () => {
    if (isInstagram) {
      if (instagramPostUrl) {
        if (analyticsId && !hasTrackedStartRef.current) {
          hasTrackedStartRef.current = true;
          void trackAnalyticsEvent("video_started", {
            video_id: analyticsId,
            video_provider: "instagram",
          });
        }
        window.open(instagramPostUrl, INSTAGRAM_WINDOW_TARGET, INSTAGRAM_WINDOW_FEATURES);
      }
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    // Focus stays on the button after a click (`:focus-visible` keeps the
    // ring off for mouse and touch), so while playing the button can still
    // be activated - by keyboard, or by mouse while keyboard focus shows it -
    // and then it toggles.
    if (isPlaying) {
      video.pause();
      return;
    }

    // Rejected when the browser refuses or a pause interrupts the start;
    // either way nothing is coming, so the ring must not keep spinning.
    video.play().catch(() => {
      setIsBuffering(false);
    });
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = event.pointerType;
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && hasStarted) showControls();
  };

  const handlePointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse") setAreControlsShown(false);
  };

  const handleWrapClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!isPlaying) return;
    const target = event.target as Element | null;
    if (playButtonRef.current && target && playButtonRef.current.contains(target)) {
      return;
    }
    if (target?.closest("[data-video-controls]")) return;
    // On a touch screen the first tap brings the controls, the next one pauses
    // (owner, 2026-12-10); a mouse click pauses at once, as before.
    if (hasControls && lastPointerTypeRef.current !== "mouse" && !areControlsShown) {
      showControls();
      return;
    }
    videoRef.current?.pause();
  };

  useEffect(() => {
    if (!isPlaying) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isSpaceShortcut(event)) return;
      if (shouldIgnorePauseShortcut(document.activeElement, playButtonRef.current)) {
        return;
      }
      event.preventDefault();
      videoRef.current?.pause();
    };

    const options = { capture: true } as const;
    window.addEventListener("keydown", handleKeyDown, options);

    return () => {
      window.removeEventListener("keydown", handleKeyDown, options);
    };
  }, [isPlaying]);

  const renderMedia = () => {
    if (isInstagram) {
      return <div className="instagram-fallback" aria-hidden />;
    }

    return (
      <video
        ref={videoRef}
        playsInline={playsInline}
        preload={preload}
        poster={poster}
        loop={loop}
        muted={muted}
        controls={false}
      >
        <source src={src} type={type} />
      </video>
    );
  };

  return (
    <VideoWrap
      ref={wrapRef}
      className={className}
      onClickCapture={handleWrapClickCapture}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      $maxWidth={maxWidth}
      $width={width}
      $height={height}
      $aspectRatio={aspectRatio}
      $radius={radius}
      $buttonSize={buttonSize}
      $iconSize={iconSize}
      $posterColor={posterColor}
      aria-busy={isBuffering || undefined}
    >
      {poster && isInstagram && <PosterOverlay $src={poster} $isVisible aria-hidden />}
      {previewSrc && <PreviewClip src={previewSrc} disabled={hasStarted} />}
      <CenterButton
        type="button"
        aria-label={resolvedPlayLabel}
        aria-pressed={isPlaying}
        onClick={handlePlay}
        $isPlaying={isPlaying}
        ref={playButtonRef}
        data-video-play
      >
        <Play />
      </CenterButton>
      <BufferingRing $isVisible={isBuffering} aria-hidden />

      {renderMedia()}

      {hasControls && !hasStarted && knownDuration !== null && (
        <DurationChip>{formatVideoTime(knownDuration)}</DurationChip>
      )}
      {hasControls && (
        <VideoControls
          videoRef={videoRef}
          wrapRef={wrapRef}
          knownDuration={knownDuration}
          isVisible={isControlsVisible}
          onActivity={showControls}
        />
      )}
    </VideoWrap>
  );
}
