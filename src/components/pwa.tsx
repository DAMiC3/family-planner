"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { withBase } from "@/lib/base-path";

/** Registers the service worker so the app can be installed and opens offline. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // When a new version is published: check for it each time the app comes back to the front,
    // and reload once the new version has taken over (only if an older one was running).
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    const onChange = () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onChange);
    let reg: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker
      .register(withBase("/sw.js"), { scope: withBase("/") })
      .then((r) => (reg = r))
      .catch(() => {});
    const onVisible = () => {
      if (document.visibilityState === "visible") reg?.update().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function subscribeNothing() {
  return () => {};
}

function useIsStandalone() {
  return useSyncExternalStore(
    subscribeNothing,
    () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    () => true,
  );
}

function useIsIos() {
  return useSyncExternalStore(
    subscribeNothing,
    () =>
      /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    () => false,
  );
}

/**
 * "Install app" card. Android / Chrome / Edge get a one-tap install button;
 * iPhone / iPad get Add-to-Home-Screen instructions (Apple has no install prompt).
 */
export function InstallPrompt() {
  const standalone = useIsStandalone();
  const ios = useIsIos();
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setDeferred(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (standalone || dismissed || (!deferred && !ios)) return null;

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-950">
      <span className="text-2xl" aria-hidden>
        📲
      </span>
      <div className="flex-1">
        <p className="font-semibold">Install Family Planner on your phone</p>
        {deferred ? (
          <p className="mt-1">Add it to your home screen — it opens full-screen like a normal app.</p>
        ) : (
          <p className="mt-1">
            Tap the <strong>Share</strong> button <span aria-hidden>(⬆︎)</span> in Safari, then{" "}
            <strong>Add to Home Screen</strong>.
          </p>
        )}
        <div className="mt-3 flex gap-2">
          {deferred && (
            <button
              type="button"
              className="rounded-lg bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-500"
              onClick={async () => {
                await deferred.prompt();
                await deferred.userChoice;
                setDeferred(null);
              }}
            >
              Install app
            </button>
          )}
          <button type="button" className="rounded-lg px-3 py-1.5 text-brand-700" onClick={() => setDismissed(true)}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shows a small banner while the phone is offline. */
export function OfflineBanner() {
  const online = useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;
  return (
    <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
      You&apos;re offline — changes need an internet connection.
    </div>
  );
}

/** Block pinch-zoom on iPhone (Safari ignores user-scalable=no). Maps still pinch-zoom themselves. */
export function NoZoom() {
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("gesturestart", stop);
    document.addEventListener("gesturechange", stop);
    return () => {
      document.removeEventListener("gesturestart", stop);
      document.removeEventListener("gesturechange", stop);
    };
  }, []);
  return null;
}
