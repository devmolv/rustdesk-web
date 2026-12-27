// Entry point. Installs the globals the Flutter web shell expects
// (flutter/lib/web/common.dart evaluates isMobile()/getByName at import time,
// web_model.dart calls init() and waits for onInitFinished()).
import { getByName, refreshCodecProbe, setByName } from "./bridge";
import { initCrypto } from "./crypto";
import { applyRuntimeConfig } from "./config";
import { log } from "./log";
import { VERSION } from "./version";
import { sessions } from "./sessions";
import { WebRtcStream, buildIceServers, fingerprintFromSdp } from "./transport/webrtc";

interface Globals {
  init?: () => void;
  isMobile?: () => boolean;
  setByName?: (name: string, arg?: unknown) => unknown;
  getByName?: (name: string, arg?: unknown) => string;
  onInitFinished?: () => void;
  rdCore?: { version: string; ready: boolean; webrtc?: unknown };
  rustdeskLocalFonts?: boolean;
}

const g = globalThis as unknown as Globals;

// Capture the shell's callback assignments before Flutter boots.
sessions.installHooks();

// lib/web/terminal_font.dart: load Roboto Mono for the terminal from
// fonts/RobotoMono-Regular.ttf (shipped by the release build) instead of
// letting google_fonts fetch it from fonts.gstatic.com.
g.rustdeskLocalFonts = true;


let ready = false;
const pending: Array<[string, unknown]> = [];

g.isMobile = () =>
  /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent) && !/Windows/.test(navigator.userAgent) && false);

g.setByName = (name: string, arg?: unknown) => {
  if (!ready) {
    // Config writes are safe before init; session calls wait for sodium.
    if (name.startsWith("option") || name === "envvar") return setByName(name, arg);
    pending.push([name, arg]);
    return "";
  }
  return setByName(name, arg);
};

g.getByName = (name: string, arg?: unknown) => getByName(name, arg ?? "");

g.init = () => {
  void (async () => {
    try {
      applyRuntimeConfig();
      await initCrypto();
      await refreshCodecProbe();
      ready = true;
      if (loadTimeoutId !== undefined) globalThis.clearTimeout?.(loadTimeoutId);
      g.rdCore = { version: VERSION, ready: true, webrtc: { WebRtcStream, buildIceServers, fingerprintFromSdp } };
      for (const [n, a] of pending.splice(0)) setByName(n, a);
      log.info(`rustdesk web core ${VERSION} ready`);
    } catch (e) {
      log.error("init failed", e);
    } finally {
      try {
        g.onInitFinished?.();
      } catch (e) {
        log.error("onInitFinished threw", e);
      }
    }
  })();
};

// web_model.dart setFullscreenCallback: Dart installs window.onFullscreenChanged(bool)
// and keeps its toolbar/tab-bar state in sync with the browser.
globalThis.document?.addEventListener("fullscreenchange", () => {
  const fn = (globalThis as unknown as { onFullscreenChanged?: (v: boolean) => void }).onFullscreenChanged;
  if (typeof fn === "function") {
    try {
      fn(!!document.fullscreenElement);
    } catch (e) {
      log.error("onFullscreenChanged threw", e);
    }
  }
});

g.rdCore = { version: VERSION, ready: false, webrtc: { WebRtcStream, buildIceServers, fingerprintFromSdp } };

// BL-T-024: sync console language preference and provide a load-timeout hint
// without relying on inline <script> (compatible with strict CSP script-src 'self').
const detectedLang = (() => {
  try {
    const lang = globalThis.localStorage?.getItem("lang");
    if (lang && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(lang)) {
      const raw = globalThis.localStorage?.getItem("rd:local");
      const obj = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      if (obj.lang !== lang) {
        obj.lang = lang;
        globalThis.localStorage?.setItem("rd:local", JSON.stringify(obj));
      }
      return lang;
    }
  } catch {
    // ignore storage/JSON errors
  }
  return "en";
})();
if (globalThis.document?.documentElement) globalThis.document.documentElement.lang = detectedLang;
const isRu = detectedLang.toLowerCase().startsWith("ru");
const applyLoaderI18n = () => {
  const backEl = globalThis.document?.getElementById("rd-back");
  if (backEl) backEl.textContent = isRu ? "← В консоль" : "← Console";
  const loadMsgEl = globalThis.document?.getElementById("rd-load-msg");
  if (loadMsgEl && !ready) loadMsgEl.textContent = isRu ? "Загрузка веб-клиента…" : "Loading web client…";
};
if (globalThis.document?.readyState === "loading") {
  globalThis.document.addEventListener("DOMContentLoaded", applyLoaderI18n, { once: true });
} else {
  applyLoaderI18n();
}
const loadTimeoutId = globalThis.setTimeout?.(() => {
  if (ready) return;
  const el = globalThis.document?.getElementById("rd-load-msg");
  if (el) {
    el.textContent = isRu
      ? "Загрузка занимает больше обычного. Попробуйте обновить страницу или вернуться в консоль."
      : "Loading is taking longer than usual. Try refreshing or returning to the console.";
  }
}, 25_000);
void loadTimeoutId;
