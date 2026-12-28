/* Acceso unificado: Supabase Auth + Face ID (WebAuthn) idéntico a Capital & Ledger */
(function () {
  const SUPABASE_URL = "https://twslpgpawqrxpadrrshb.supabase.co";
  const SUPABASE_KEY = "sb_publishable_Yw2-jhL-kTAjduVe3EV5qQ_-NbUxQsB";
  const FACE_ID_KEY = "CAPITAL_LEDGER_FACEID_V1";

  const supabaseClient =
    window.supabase && typeof window.supabase.createClient === "function"
      ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
          auth: { storageKey: "capital-ledger-auth-v1" },
        })
      : null;

  window.airtmSupabaseClient = supabaseClient;

  window.runAirtmAuthGate = async function (appTitle, onReady) {
    const gate = document.createElement("div");
    gate.id = "ledger-auth-gate";
    document.body.append(gate);

    const layersSvg =
      '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>';
    const faceIdSvg =
      '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.6V6.2C3 4.43 4.43 3 6.2 3h1.4"/><path d="M16.4 3h1.4C19.57 3 21 4.43 21 6.2v1.4"/><path d="M21 16.4v1.4c0 1.77-1.43 3.2-3.2 3.2h-1.4"/><path d="M7.6 21H6.2C4.43 21 3 19.57 3 17.8v-1.4"/><path d="M8.5 8.5v2"/><path d="M15.5 8.5v2"/><path d="M12 8.5v4.15c0 .72-.4 1.1-1.08 1.1h-.42"/><path d="M8.55 16.15c.95 1.05 2.15 1.55 3.45 1.55s2.5-.5 3.45-1.55"/></svg>';

    const screen = (subtitle, actionsHtml) => {
      gate.innerHTML =
        '<form class="auth-gate-shell">' +
        '<div class="auth-gate-hero">' +
        '<div class="auth-gate-emblem-wrap">' +
        '<div class="auth-gate-emblem-glow"></div>' +
        '<div class="auth-gate-emblem">' +
        layersSvg +
        '<span class="auth-gate-emblem-dot"></span></div>' +
        "</div>" +
        '<h2 class="auth-gate-title">' +
        appTitle +
        "</h2>" +
        '<p class="auth-gate-subtitle">' +
        subtitle +
        "</p>" +
        "</div>" +
        '<div class="auth-gate-actions">' +
        actionsHtml +
        '<p data-msg class="auth-gate-msg"></p>' +
        "</div>" +
        "</form>";
      return gate.firstChild;
    };

    const say = (t) => {
      const m = gate.querySelector("[data-msg]");
      if (m) m.textContent = t;
    };

    const enter = () => {
      document.documentElement.classList.remove("auth-gate-pending");
      gate.classList.add("is-unlocking");
      if (typeof onReady === "function") onReady();
      setTimeout(() => {
        gate.remove();
      }, 290);
    };

    if (!supabaseClient) {
      screen(
        "Sin conexión con el servidor de acceso",
        '<button type="button" onclick="location.reload()" class="auth-gate-primary">Reintentar</button>'
      );
      return;
    }

    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) {
      const form = screen(
        "Accede con tu cuenta privada",
        '<input name="email" type="email" placeholder="Correo de acceso" autocomplete="username" required class="auth-gate-input">' +
          '<input name="password" type="password" placeholder="Contraseña" autocomplete="current-password" required class="auth-gate-input">' +
          '<button class="auth-gate-primary">Entrar</button>'
      );
      form.onsubmit = async (e) => {
        e.preventDefault();
        const { error } = await supabaseClient.auth.signInWithPassword({
          email: form.email.value,
          password: form.password.value,
        });
        if (error) {
          say("No se pudo iniciar sesión. Revisa el correo y la contraseña.");
          return;
        }
        location.reload();
      };
      return;
    }

    const available =
      window.PublicKeyCredential &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false));
    const isPhone = /iPhone|iPad/.test(navigator.userAgent);
    let saved = null;
    try {
      saved = localStorage.getItem(FACE_ID_KEY);
    } catch (_) {}

    if (!available || !isPhone || saved === "no") {
      enter();
      return;
    }

    const random = () => crypto.getRandomValues(new Uint8Array(32));
    if (saved) {
      const form = screen(
        "Acceso protegido · Face ID",
        '<button type="submit" data-unlock class="auth-gate-primary">' +
          faceIdSvg +
          '<span data-unlock-label>Desbloquear con Face ID</span></button>' +
          '<button type="button" data-out class="auth-gate-secondary">Usar contraseña</button>'
      );
      const unlockBtn = form.querySelector("[data-unlock]");
      const unlockLabel = form.querySelector("[data-unlock-label]");
      let unlockInFlight = false;
      let unlockAbort = null;

      const setUnlockBusy = (busy) => {
        unlockInFlight = busy;
        if (unlockBtn) {
          unlockBtn.disabled = busy;
          unlockBtn.style.opacity = busy ? "0.72" : "";
          unlockBtn.style.pointerEvents = busy ? "none" : "";
        }
        if (unlockLabel) {
          unlockLabel.textContent = busy ? "Verificando Face ID…" : "Desbloquear con Face ID";
        }
      };

      const unlock = async () => {
        if (unlockInFlight) return;
        setUnlockBusy(true);
        say("");
        unlockAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
        let unlocked = false;
        try {
          const id = Uint8Array.from(atob(saved), (c) => c.charCodeAt(0));
          const opts = {
            publicKey: {
              challenge: random(),
              allowCredentials: [{ type: "public-key", id }],
              userVerification: "required",
            },
          };
          if (unlockAbort) opts.signal = unlockAbort.signal;
          await navigator.credentials.get(opts);
          unlocked = true;
          enter();
        } catch (_) {
          say("Face ID cancelado. Toca para volver a intentarlo.");
        } finally {
          unlockAbort = null;
          if (!unlocked) {
            setTimeout(() => setUnlockBusy(false), 380);
          }
        }
      };

      form.onsubmit = (e) => {
        e.preventDefault();
        unlock();
      };
      form.querySelector("[data-out]").onclick = async () => {
        try {
          if (unlockAbort) unlockAbort.abort();
        } catch (_) {}
        try {
          localStorage.removeItem(FACE_ID_KEY);
        } catch (_) {}
        await supabaseClient.auth.signOut({ scope: "local" });
        location.reload();
      };
      unlock();
      return;
    }

    const form = screen(
      "Desbloquea en un instante con biometría",
      '<button class="auth-gate-primary">' +
        faceIdSvg +
        "<span>Activar Face ID</span></button>" +
        '<button type="button" data-skip class="auth-gate-secondary">Ahora no</button>'
    );
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        const cred = await navigator.credentials.create({
          publicKey: {
            challenge: random(),
            rp: { name: "Capital & AirTM Suite" },
            user: { id: random(), name: data.session.user.email, displayName: appTitle },
            pubKeyCredParams: [
              { type: "public-key", alg: -7 },
              { type: "public-key", alg: -257 },
            ],
            authenticatorSelection: {
              authenticatorAttachment: "platform",
              userVerification: "required",
            },
          },
        });
        localStorage.setItem(FACE_ID_KEY, btoa(String.fromCharCode(...new Uint8Array(cred.rawId))));
        enter();
      } catch (_) {
        say("No se pudo activar Face ID.");
      }
    };
    form.querySelector("[data-skip]").onclick = () => {
      try {
        localStorage.setItem(FACE_ID_KEY, "no");
      } catch (_) {}
      enter();
    };
  };
})();
