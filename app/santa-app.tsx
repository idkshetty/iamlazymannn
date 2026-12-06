"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { assetPath } from "@/lib/assets";
import Snowfall from "./snowfall";
import WheelView from "./wheel-view";

type View = "home" | "wheel";
type ModalKind = "how" | "privacy" | null;

function Modal({ kind, close }: { kind: ModalKind; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (kind) ref.current?.showModal();
    else ref.current?.close();
  }, [kind]);

  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
      aria-labelledby="modal-title"
    >
      <button
        type="button"
        className="icon-button modal-close"
        onClick={close}
        aria-label="Close dialog"
      >
        ✕
      </button>
      {kind === "how" && (
        <>
          <span className="eyebrow">THE EXTREMELY OFFICIAL RULEBOOK</span>
          <h2 id="modal-title">
            Type your name.
            <br />
            Spin once.
          </h2>
          <div className="modal-steps">
            <p>
              <span>
                <strong>1. Click to start.</strong> Smash the dangling button to
                reach the Secret Santa wheel.
              </span>
            </p>
            <p>
              <span>
                <strong>2. Type your exact name.</strong> Enter your name from the
                wheel and hit spin. Everyone stays visible on the wheel!
              </span>
            </p>
            <p>
              <span>
                <strong>3. Taken names are skipped automatically.</strong> Even
                though all 16 names remain on the wheel, anyone who already has a
                giver is automatically ignored so every person gets exactly one
                unique Secret Santa.
              </span>
            </p>
          </div>
          <button type="button" className="button dark full" onClick={close}>
            Understood. I’m festive.
          </button>
        </>
      )}
      {kind === "privacy" && (
        <>
          <span className="eyebrow">THE SECRET PART IS SERIOUS</span>
          <h2 id="modal-title">
            One spin per IP.
            <br />
            No peeking.
          </h2>
          <p>
            Once you spin the wheel, your device and public IP are locked globally
            in Firebase so you cannot spin again even from another tab or
            Incognito.
          </p>
          <p>
            Nobody can draw themselves, and no two people can draw the same
            recipient. Taken names are skipped live across all devices without
            removing them from the wheel, and the counter tracks how many people
            have spun.
          </p>
          <p>
            Reopening the site on your locked IP/device will keep the wheel
            locked and remind you who you got.
          </p>
          <button type="button" className="button dark full" onClick={close}>
            My lips are sealed
          </button>
        </>
      )}
    </dialog>
  );
}

function Home({
  start,
  falling,
  squished,
}: {
  start: (button: HTMLButtonElement, figure: HTMLImageElement) => void;
  falling: boolean;
  squished: boolean;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const figureRef = useRef<HTMLImageElement>(null);
  return (
    <main id="main" className="disaster-home wrapper">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={figureRef}
        className={"home-figure" + (squished ? " squished" : "")}
        src={assetPath("/person-cutout.png")}
        alt="The person standing in the field"
      />
      <button
        ref={buttonRef}
        type="button"
        aria-label="Start the Secret Santa wheel and play the scream"
        className={"button dark dangling-button" + (falling ? " falling" : "")}
        onClick={(event) => {
          if (figureRef.current) start(event.currentTarget, figureRef.current);
        }}
        disabled={falling}
      >
        CLICK TO START
      </button>
    </main>
  );
}

export default function SantaApp() {
  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<ModalKind>(null);
  const impactSequenceRef = useRef<HTMLAudioElement>(null);
  const bgMusicRef = useRef<HTMLAudioElement>(null);
  const [buttonFalling, setButtonFalling] = useState(false);
  const [personSquished, setPersonSquished] = useState(false);
  const chaosGateRef = useRef({
    landed: false,
    soundFinished: false,
    navigated: false,
  });

  const ensureBgMusicPlaying = useCallback(() => {
    const audio = bgMusicRef.current;
    if (!audio) return;
    audio.loop = true;
    audio.volume = 0.55;
    if (audio.paused) {
      const playback = audio.play();
      if (playback) void playback.catch(() => {});
    }
  }, []);

  useEffect(() => {
    const audio = bgMusicRef.current;
    if (!audio) return;

    ensureBgMusicPlaying();

    const unlockEvents = ["pointerdown", "click", "touchstart", "keydown"] as const;
    const unlock = () => ensureBgMusicPlaying();
    const removeUnlockListeners = () => {
      unlockEvents.forEach((evt) =>
        window.removeEventListener(evt, unlock, true),
      );
    };
    const onPlaying = () => removeUnlockListeners();

    unlockEvents.forEach((evt) =>
      window.addEventListener(evt, unlock, { capture: true, passive: true }),
    );
    audio.addEventListener("playing", onPlaying);

    return () => {
      removeUnlockListeners();
      audio.removeEventListener("playing", onPlaying);
    };
  }, [ensureBgMusicPlaying]);

  useEffect(() => {
    function sync() {
      const fragment = window.location.hash.slice(1);
      if (fragment === "wheel") {
        setView("wheel");
      } else {
        setView("home");
      }
      window.scrollTo({ top: 0 });
    }
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function navigate(fragment: string) {
    if (fragment === "") {
      setButtonFalling(false);
      setPersonSquished(false);
    }
    window.location.hash = fragment;
  }

  function finishChaosIfReady() {
    const gate = chaosGateRef.current;
    if (gate.landed && gate.soundFinished && !gate.navigated) {
      gate.navigated = true;
      navigate("wheel");
    }
  }

  function handleButtonLanded() {
    const gate = chaosGateRef.current;
    if (gate.landed) return;
    gate.landed = true;
    setPersonSquished(true);
    ensureBgMusicPlaying();
    const impactSequence = impactSequenceRef.current;
    if (impactSequence) {
      impactSequence.currentTime = 0;
      const playback = impactSequence.play();
      if (playback) void playback.catch(handleScreamFinished);
      else handleScreamFinished();
    } else {
      handleScreamFinished();
    }
    finishChaosIfReady();
  }

  function handleScreamFinished() {
    chaosGateRef.current.soundFinished = true;
    finishChaosIfReady();
  }

  function startChaos(button: HTMLButtonElement, figure: HTMLImageElement) {
    if (buttonFalling) return;
    ensureBgMusicPlaying();
    const buttonRect = button.getBoundingClientRect();
    const figureRect = figure.getBoundingClientRect();
    const impactY =
      figureRect.bottom -
      figureRect.height * 0.5 -
      (buttonRect.top + buttonRect.height / 2);
    chaosGateRef.current = {
      landed: false,
      soundFinished: false,
      navigated: false,
    };
    setButtonFalling(true);
    setPersonSquished(false);
    button.style.transform = "translate3d(0, 0, 0)";
    const dropDistance = Math.max(0, impactY);
    const gravity = 1800;
    const fallDuration = Math.sqrt((2 * dropDistance) / gravity);
    const fallStartedAt = performance.now();

    function advanceFall(now: number) {
      const elapsed = Math.max(0, (now - fallStartedAt) / 1000);
      const traveled = Math.min(dropDistance, 0.5 * gravity * elapsed * elapsed);
      button.style.transform = `translate3d(0, ${traveled}px, 0)`;
      if (elapsed < fallDuration) {
        window.requestAnimationFrame(advanceFall);
      } else {
        button.style.transform = `translate3d(0, ${dropDistance}px, 0)`;
        handleButtonLanded();
      }
    }
    window.requestAnimationFrame(advanceFall);
  }

  return (
    <>
      {view !== "home" && (
        <a className="skip-link" href="#main">
          Skip to content
        </a>
      )}
      <header className={"header wrapper" + (view === "home" ? " home-header" : "")}>
        <a
          href="#home"
          className={"brand" + (view === "home" ? " home-title" : "")}
          onClick={(event) => {
            event.preventDefault();
            if (!(view === "home" && buttonFalling)) navigate("");
          }}
          aria-label="Home"
        >
          i am too lazy to think of a name
        </a>
        <nav aria-label="Main navigation">
          <button type="button" className="nav-link" onClick={() => setModal("how")}>
            how it works??
          </button>
          <button
            type="button"
            className="nav-link"
            onClick={() => setModal("privacy")}
          >
            privacy (ugh)
          </button>
          <button
            type="button"
            className="nav-link"
            onClick={() => navigate("wheel")}
            disabled={view === "home" && buttonFalling}
          >
            spin the wheel
          </button>
        </nav>
      </header>
      {view === "home" && (
        <Home start={startChaos} falling={buttonFalling} squished={personSquished} />
      )}
      {view === "wheel" && <WheelView />}
      <audio
        ref={bgMusicRef}
        src={assetPath("/bg-music.mp3")}
        loop
        autoPlay
        preload="auto"
        playsInline
        aria-hidden="true"
        onEnded={() => ensureBgMusicPlaying()}
      />
      <audio
        ref={impactSequenceRef}
        src={assetPath("/impact-and-scream.m4a")}
        preload="auto"
        aria-hidden="true"
        onEnded={handleScreamFinished}
      />
      <Snowfall />
      <Modal kind={modal} close={() => setModal(null)} />
    </>
  );
}
