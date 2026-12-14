// Google Identity Services OAuth2 token popup helper

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (err: { message?: string; type?: string }) => void;
          }) => GoogleTokenClient;
        };
      };
    };
  }
}

let gisScriptPromise: Promise<void> | null = null;

export function getGoogleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? "";
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(getGoogleClientId());
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    if (existing) {
      if (window.google?.accounts?.oauth2) {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => {
          gisScriptPromise = null;
          reject(new Error("Failed to load Google Sign-In script"));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error("Failed to load Google Sign-In script"));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

function openTokenPopup(
  oauth2: NonNullable<NonNullable<Window["google"]>["accounts"]>["oauth2"],
  clientId: string,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const tokenClient = oauth2!.initTokenClient({
      client_id: clientId,
      scope: "openid email profile",
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                "Google sign-in was cancelled",
            ),
          );
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || "Google sign-in popup closed"));
      },
    });

    tokenClient.requestAccessToken({ prompt: "select_account" });
  });
}

export async function requestGoogleAccessToken(): Promise<string> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error("Google Sign-In is not configured.");
  }

  // Fast synchronous path when preloaded — preserves user gesture for popup blockers
  const readyOauth2 = window.google?.accounts?.oauth2;
  if (readyOauth2) {
    return openTokenPopup(readyOauth2, clientId);
  }

  await loadGoogleIdentityScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error("Google Identity Services is unavailable");
  }

  return openTokenPopup(oauth2, clientId);
}
