"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, type RefObject, useEffect, useState } from "react";

import { formatVideoTime } from "./video-time";
import {
  ControlButton,
  ControlsBar,
  ControlsShade,
  ProgressInput,
  ProgressTrack,
  TimeLabel,
} from "./VideoPlayer.styles";

type VideoControlsProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  wrapRef: RefObject<HTMLDivElement | null>;
  /** Running time known before the file loads (seconds), shown until it does. */
  knownDuration: number | null;
  isVisible: boolean;
  /** Any use of a control keeps the controls on screen a little longer. */
  onActivity: () => void;
};

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * Variant A (owner, 2026-12-10): a thin seekable line along the bottom, the
 * time on the left, sound and full screen as two glass buttons on the right.
 * Shown while the pointer is over the video and after a tap; a pause clears them.
 */
export default function VideoControls({
  videoRef,
  wrapRef,
  knownDuration,
  isVisible,
  onActivity,
}: VideoControlsProps) {
  const t = useTranslations("Common");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(knownDuration ?? 0);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    const syncTime = () => setCurrentTime(video.currentTime);
    const syncDuration = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
      }
    };
    const syncMuted = () => setIsMuted(video.muted);
    const listeners = [
      ["timeupdate", syncTime],
      ["seeked", syncTime],
      ["loadedmetadata", syncDuration],
      ["durationchange", syncDuration],
      ["volumechange", syncMuted],
    ] as const;

    listeners.forEach(([type, listener]) => video.addEventListener(type, listener));
    syncTime();
    syncDuration();
    syncMuted();

    return () => {
      listeners.forEach(([type, listener]) => video.removeEventListener(type, listener));
    };
  }, [videoRef]);

  useEffect(() => {
    const syncFullscreen = () =>
      setIsFullscreen(
        Boolean(wrapRef.current) && document.fullscreenElement === wrapRef.current,
      );

    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, [wrapRef]);

  const toggleMuted = () => {
    const video = videoRef.current;
    if (video) video.muted = !video.muted;
    onActivity();
  };

  const toggleFullscreen = () => {
    const wrap = wrapRef.current;
    const video = videoRef.current as FullscreenVideo | null;
    onActivity();

    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    // iOS Safari ignores element full screen for a player like this one
    // (checked on an iPhone with iOS 26.5), so a touch device that offers the
    // video's own full screen gets the system player. Everywhere else the
    // whole player goes full screen, so these controls come along.
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (isTouch && video?.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    } else if (wrap && document.fullscreenEnabled) {
      void wrap.requestFullscreen().catch(() => undefined);
    } else {
      video?.webkitEnterFullscreen?.();
    }
  };

  const seek = (value: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = value;
    setCurrentTime(value);
    onActivity();
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <>
      <ControlsShade $isVisible={isVisible} aria-hidden />
      <ControlsBar $isVisible={isVisible} data-video-controls>
        <TimeLabel aria-hidden>
          {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
        </TimeLabel>
        <ProgressTrack style={{ "--vp-progress": progress } as CSSProperties}>
          <ProgressInput
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(currentTime, duration || 0)}
            aria-label={t("seekVideo")}
            aria-valuetext={`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`}
            disabled={duration <= 0}
            onChange={(event) => seek(Number(event.target.value))}
          />
        </ProgressTrack>
        <ControlButton
          type="button"
          aria-label={isMuted ? t("unmuteVideo") : t("muteVideo")}
          onClick={toggleMuted}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />
            {isMuted ? (
              <path d="M16 9.5l5 5M21 9.5l-5 5" />
            ) : (
              <>
                <path d="M15.5 9a4 4 0 0 1 0 6" />
                <path d="M18 6.5a7.5 7.5 0 0 1 0 11" />
              </>
            )}
          </svg>
        </ControlButton>
        <ControlButton
          type="button"
          aria-label={isFullscreen ? t("exitFullscreenVideo") : t("fullscreenVideo")}
          onClick={toggleFullscreen}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            {isFullscreen ? (
              <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
            ) : (
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            )}
          </svg>
        </ControlButton>
      </ControlsBar>
    </>
  );
}
