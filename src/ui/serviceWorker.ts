// Registers the service worker that keeps the app working offline, and asks it whether the
// timetable it served came from the server.

/** The worker, at the site's root so that it controls every page. */
const WORKER_URL = "./sw.js";

/** The one Trusted Types policy the page's CSP allows, to name the worker's script. */
const POLICY = "vtime-worker";

declare global {
  /** A script address a Trusted Types policy made. The DOM library doesn't declare them. */
  interface TrustedScriptURL {
    toJSON: () => string;
  }
  interface TrustedTypePolicy {
    createScriptURL: (input: string) => TrustedScriptURL;
  }
  interface Window {
    /** Missing in browsers without Trusted Types. */
    trustedTypes?: {
      createPolicy: (
        name: string,
        rules: { createScriptURL: (input: string) => string },
      ) => TrustedTypePolicy;
    };
  }
  interface ServiceWorkerContainer {
    // oxlint-disable-next-line typescript/method-signature-style -- a property can't overload the DOM library's method
    register(
      scriptURL: TrustedScriptURL | string,
      options?: RegistrationOptions,
    ): Promise<ServiceWorkerRegistration>;
  }
}

/**
 * The worker's address as the browser wants it. Under the page's CSP, Trusted Types only
 * accept a script address made by a policy, and this policy makes only the worker's.
 */
function workerUrl(): TrustedScriptURL | string {
  const policy = window.trustedTypes?.createPolicy(POLICY, {
    createScriptURL: (input) => {
      if (input !== WORKER_URL) {
        throw new TypeError(`Not the service worker: ${input}`);
      }
      return input;
    },
  });
  return policy?.createScriptURL(WORKER_URL) ?? WORKER_URL;
}

/**
 * Registers the service worker. A new version installs in the background and serves the
 * next page load; nothing changes under the running page, and nobody is asked to reload.
 */
export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  navigator.serviceWorker.register(workerUrl()).catch((error: unknown) => {
    // The app works without it, just not offline.
    console.warn("Couldn't register the service worker", error);
  });
}

/**
 * Whether the server answered the latest request for the timetable: false when the worker
 * served its saved copy and couldn't reach the server to check it. True when no worker
 * controls the page, as the request then went to the server itself.
 */
export function timetableChecked(): Promise<boolean> {
  const worker = "serviceWorker" in navigator ? navigator.serviceWorker.controller : null;
  if (worker === null) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.addEventListener("message", (event) => {
      resolve(event.data !== false);
      channel.port1.close();
    });
    channel.port1.start();
    worker.postMessage("timetable-checked", [channel.port2]);
  });
}
