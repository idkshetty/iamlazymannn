"use client";

import { useEffect, useRef } from "react";

/** A lightweight DOM version of the supplied falling-snow animation. */
export default function Snowfall() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const root = container;
    const maxSnowflakes = 200;
    const snowflakes = new Set<HTMLDivElement>();
    let snowflakeInterval: number | undefined;
    let resizeTimeout: number | undefined;
    let isTabActive = !document.hidden;

    function resetSnowflake(snowflake: HTMLDivElement) {
      const size = Math.random() * 5 + 1;
      const animationDuration = (Math.random() * 3 + 2) / 1.25;
      snowflake.style.animationName = "none";
      snowflake.style.width = `${size}px`;
      snowflake.style.height = `${size}px`;
      snowflake.style.left = `${Math.random() * (window.innerWidth - size)}px`;
      snowflake.style.top = `-${size}px`;
      snowflake.style.animationDuration = `${animationDuration}s`;
      snowflake.style.animationTimingFunction = "linear";
      snowflake.style.animationPlayState = isTabActive ? "running" : "paused";
      void snowflake.offsetWidth;
      snowflake.style.animationName = Math.random() < 0.5 ? "fall" : "diagonal-fall";
    }

    function createSnowflake() {
      if (!isTabActive || snowflakes.size >= maxSnowflakes) return;
      const snowflake = document.createElement("div");
      snowflake.className = "snowflake";
      snowflake.addEventListener("animationend", () => resetSnowflake(snowflake));
      snowflakes.add(snowflake);
      root.appendChild(snowflake);
      resetSnowflake(snowflake);
    }

    function generateSnowflakes() {
      const numberOfParticles = Math.ceil((window.innerWidth * window.innerHeight) / 1000) * 0.1;
      const interval = 5000 / Math.max(1, numberOfParticles);
      if (snowflakeInterval !== undefined) window.clearInterval(snowflakeInterval);
      snowflakeInterval = window.setInterval(createSnowflake, interval);
    }

    function handleVisibilityChange() {
      isTabActive = !document.hidden;
      root.querySelectorAll<HTMLDivElement>(".snowflake").forEach(snowflake => {
        snowflake.style.animationPlayState = isTabActive ? "running" : "paused";
      });
      if (isTabActive) generateSnowflakes();
      else if (snowflakeInterval !== undefined) window.clearInterval(snowflakeInterval);
    }

    function handleResize() {
      if (resizeTimeout !== undefined) window.clearTimeout(resizeTimeout);
      resizeTimeout = window.setTimeout(generateSnowflakes, 1000);
    }

    const initialCount = Math.min(maxSnowflakes, Math.ceil((window.innerWidth * window.innerHeight) / 1000) * 0.1);
    for (let index = 0; index < initialCount; index++) createSnowflake();
    generateSnowflakes();
    window.addEventListener("resize", handleResize, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      if (snowflakeInterval !== undefined) window.clearInterval(snowflakeInterval);
      if (resizeTimeout !== undefined) window.clearTimeout(resizeTimeout);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      root.replaceChildren();
    };
  }, []);

  return <div ref={containerRef} className="snow-container" aria-hidden="true" />;
}
