"use client";

let currentAudio: HTMLAudioElement | null = null;
let keepAliveTimer: number | null = null;

/**
 * Stops any currently playing audio (HTML5 Audio or browser SpeechSynthesis).
 */
export function stopSpeech() {
  if (typeof window === "undefined") return;

  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      // ignore
    }
    currentAudio = null;
  }

  if (keepAliveTimer !== null) {
    window.clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }

  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Ranks and returns the highest quality human-sounding browser voice available.
 * Excludes robotic legacy voices specifically.
 */
function getBestNaturalVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || !voices.length) return null;

  // Filter to English voices
  const enVoices = voices.filter(
    (v) => v.lang.startsWith("en") || v.lang.includes("US") || v.lang.includes("GB")
  );
  const candidateVoices = enVoices.length ? enVoices : voices;

  // Exclude bad/robotic legacy voices
  const roboticNames = [
    "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos",
    "deranged", "fred", "good news", "hysterical", "jester", "junior",
    "kathy", "pipe organ", "princess", "ralph", "trinoids", "whisper", "zarvox",
  ];
  const cleanVoices = candidateVoices.filter(
    (v) => !roboticNames.some((bad) => v.name.toLowerCase().includes(bad))
  );
  const pool = cleanVoices.length ? cleanVoices : candidateVoices;

  // Rank voices by naturalness / neural quality keywords
  return pool.sort((a, b) => {
    const score = (v: SpeechSynthesisVoice) => {
      const name = v.name.toLowerCase();
      let s = 0;
      if (name.includes("natural") || name.includes("online (natural)")) s += 100;
      if (name.includes("siri") || name.includes("samantha") || name.includes("karen") || name.includes("moira") || name.includes("daniel") || name.includes("tessa")) s += 80;
      if (name.includes("enhanced") || name.includes("premium") || name.includes("high quality")) s += 60;
      if (name.includes("google us english") || name.includes("google uk english")) s += 50;
      if (v.default) s += 10;
      return s;
    };
    return score(b) - score(a);
  })[0] || null;
}

/**
 * Speaks text using the top-tier browser natural voice with proper audio pipeline unlocking.
 */
function speakBrowserNaturalVoice(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

  const cleanText = text.replace(/<[^>]*>?/gm, "").trim();
  if (!cleanText) return;

  // Cancel any prior speech and delay slightly to avoid Chrome/Safari audio cancellation bug
  window.speechSynthesis.cancel();

  window.setTimeout(() => {
    if (window.speechSynthesis.paused) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    }

    const bestVoice = getBestNaturalVoice();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    if (bestVoice) {
      utterance.voice = bestVoice;
    }
    utterance.rate = 1.0; // Natural human speaking speed
    utterance.pitch = 1.0;
    utterance.volume = 1.0; // Maximum volume and clarity

    // Keep-alive timer to prevent Chrome from cutting off utterances after 15 seconds
    keepAliveTimer = window.setInterval(() => {
      if (!window.speechSynthesis.speaking) {
        if (keepAliveTimer !== null) {
          window.clearInterval(keepAliveTimer);
          keepAliveTimer = null;
        }
      } else {
        try {
          window.speechSynthesis.pause();
          window.speechSynthesis.resume();
        } catch {
          // ignore
        }
      }
    }, 10000);

    utterance.onend = () => {
      if (keepAliveTimer !== null) {
        window.clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
    };
    utterance.onerror = () => {
      if (keepAliveTimer !== null) {
        window.clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
    };

    window.speechSynthesis.speak(utterance);
  }, 60);
}

/**
 * Dual-Engine Superior Speech:
 * 1. First attempts high-fidelity cloud audio via /api/tts (OpenAI, ElevenLabs, Google Cloud).
 * 2. Falls back seamlessly to the top-ranked natural neural browser voice.
 */
export async function speak(text: string) {
  if (typeof window === "undefined" || !text) return;

  stopSpeech();

  // Make sure system voices are requested/warmed up in Chrome right away
  if ("speechSynthesis" in window) {
    window.speechSynthesis.getVoices();
  }

  const cleanText = text.replace(/<[^>]*>?/gm, "").trim();
  if (!cleanText) return;

  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3500); // 3.5s max wait for cloud audio

    const response = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: cleanText }),
      signal: controller.signal,
    });

    window.clearTimeout(timeout);

    const contentType = response.headers.get("Content-Type") || "";
    if (response.ok && contentType.includes("audio/")) {
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.volume = 1.0;
      currentAudio = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        currentAudio = null;
        speakBrowserNaturalVoice(cleanText);
      };
      await audio.play();
      return;
    }
  } catch {
    // Cloud audio network error or timeout -> proceed immediately to natural system voice
  }

  speakBrowserNaturalVoice(cleanText);
}
