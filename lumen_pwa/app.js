const $ = (selector, root = document) => root.querySelector(selector);
const API_BASE_URL = window.LUMEN_CONFIG.apiBaseUrl;
const PUBLIC_ROUTES = new Set(["splash", "login", "register", "recovery", "lock", "unlock", "loading"]);
const ROUTE_ALIASES = {
  inicio: "home",
  misiones: "achievements",
  quests: "achievements",
  ajustes: "settings",
  "codex/enemies": "enemies",
  "codex/memories": "memories",
  "about-software": "about-software",
  "about-team": "about-team"
};

const state = {
  section: "",
  rankScope: "Global",
  memorySector: "Todos",
  threatKind: "Enemigos",
  online: navigator.onLine,
  offlineQueue: [],
  offlineMode: false,
  apiOnline: false,
  apiError: "",
  account: null,
  apiDataLoaded: false,
  progress: {
    act_name: "Sin partida sincronizada",
    act_progress: 0,
    overall_completion: 0,
    zones_unlocked: 0,
    zones_total: 5,
    codex_unlocked: 0,
    codex_total: 12,
    achievements_unlocked: 0,
    achievements_total: 24,
    current_scene: "",
    checkpoint_id: "",
    level: 1,
    exp: 0,
    playtime_seconds: 0,
    last_session: null
  },
  features: {},
  inventory: [],
  leaderboard: { entries: [], player_rank: 0, player_score: 0 },
  deviceStatus: {
    location: "",
    camera: "",
    push: window.LUMEN_CONFIG.vapidPublicKey ? "No activadas" : "Falta configurar VAPID"
  },
  settings: {
    language: "es",
    notifications_enabled: true,
    crt_enabled: true,
    sound_volume: 0.7
  }
};

const nav = [
  { id: "home", label: "Inicio", icon: "⌂" },
  { id: "achievements", label: "Logros", icon: "★" },
  { id: "inventory", label: "Inventario", icon: "◇" },
  { id: "codex", label: "Códex", icon: "▣" },
  { id: "leaderboard", label: "Ránking", icon: "▲" }
];

const zones = [
  { name: "Sector G", subtitle: "Fundición", description: "Zona inicial de la ciudad." },
  { name: "Dársena 04", subtitle: "Fábrica inundada", description: "Pasajes industriales anegados." },
  { name: "Núcleo central", subtitle: "Zona de energía", description: "Centro de control de LUMEN." },
  { name: "Jardín metálico", subtitle: "Zona exterior", description: "Antiguo corredor de mantenimiento." },
  { name: "Distrito cero", subtitle: "Último sector", description: "El origen de la señal." }
];
const zoneLabels = {
  Interior_Fabrica: "Interior de la fábrica",
  Exterior_Fabrica: "Exterior de la fábrica",
  Almacen_Fabrica: "Almacén de la fábrica",
  Avenida_Fabrica: "Avenida de la fábrica"
};

const skillInfo = [
  { id: "impact", name: "Impacto", branch: "Combate", description: "Aumenta el daño de los ataques.", cost: 1, max: 3, requires: [] },
  { id: "overload", name: "Sobrecarga", branch: "Combate", description: "Desata una descarga de energía.", cost: 2, max: 1, requires: ["impact"] },
  { id: "scanner", name: "Escáner", branch: "Exploración", description: "Detecta recursos y registros cercanos.", cost: 1, max: 3, requires: [] },
  { id: "salvage", name: "Recuperación", branch: "Exploración", description: "Mejora los objetos recuperados.", cost: 2, max: 1, requires: ["scanner"] },
  { id: "repair", name: "Reparación", branch: "Soporte", description: "Mejora la reparación de M-4.", cost: 1, max: 3, requires: [] },
  { id: "shield", name: "Escudo", branch: "Soporte", description: "Activa una barrera protectora.", cost: 2, max: 1, requires: ["repair"] }
];

const team = [
  ["Erick Matias", "Project Manager / Compositor musical secundario", "EMATIAS230045"],
  ["Derek Sesni", "Lead Programmer / Game Designer", "DevFntxy"],
  ["Diego Rivera", "Artista 2D / 3D / Compositor musical principal", "DiegoMiguel04"],
  ["José García", "Documentador principal / Tester QA", "ppyo1234"]
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function token() {
  return sessionStorage.getItem("lumen_access_token") ||
    sessionStorage.getItem("lumen_refresh_token") || "";
}

function accountKey(account = state.account) {
  return account?.sub || account?.id || account?.email || "";
}

async function persistOfflineSnapshot() {
  const id = accountKey();
  if (!id || !state.apiDataLoaded) return;
  const data = {
    progress: state.progress,
    features: state.features,
    inventory: state.inventory,
    leaderboard: state.leaderboard,
    account: state.account,
    settings: state.settings
  };
  try {
    await window.LumenOfflineStore.putSnapshot(id, data);
    localStorage.setItem("lumen_last_account_id", id);
    state.apiError = "";
  } catch (error) {
    state.apiError = `No se pudo guardar la copia offline: ${error.message}`;
    console.error(state.apiError, error);
  }
}

async function restoreOfflineSnapshot(id = accountKey()) {
  if (!id) return false;
  const snapshot = await window.LumenOfflineStore.getSnapshot(id);
  if (!snapshot?.data?.account) return false;
  Object.assign(state, snapshot.data);
  state.offlineMode = true;
  state.apiOnline = false;
  await refreshOfflineQueue();
  return true;
}

async function refreshOfflineQueue() {
  const id = accountKey();
  state.offlineQueue = id ? await window.LumenOfflineStore.listOutbox(id) : [];
}

async function queueOfflineMutation(path, body) {
  const id = accountKey();
  if (!id) throw new Error("Inicia sesión antes de guardar cambios offline.");
  await window.LumenOfflineStore.enqueue(id, { method: "PUT", path, body });
  await refreshOfflineQueue();
  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready;
      if (registration.sync) await registration.sync.register("lumen-offline-sync");
    } catch (error) {
      console.warn("Background Sync no está disponible; se usará la reconexión de la página.", error);
    }
  }
}

function isRetryableError(error) {
  return !navigator.onLine || error instanceof TypeError || error.status >= 500;
}

function clearSession() {
  sessionStorage.removeItem("lumen_access_token");
  sessionStorage.removeItem("lumen_access_token_expires_at");
  sessionStorage.removeItem("lumen_refresh_token");
  state.account = null;
  state.apiDataLoaded = false;
  state.offlineMode = false;
  state.offlineQueue = [];
}

async function logoutSession() {
  state.apiError = "";
  const id = accountKey();
  const refresh = sessionStorage.getItem("lumen_refresh_token");
  if (refresh) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh })
      });
      if (!response.ok) throw new Error(`Error del API (${response.status}).`);
    } catch (error) {
      state.apiError = `No se pudo revocar la sesión en el servidor: ${error.message}`;
      toast(state.apiError);
    }
  }
  if (id) {
    try {
      await window.LumenOfflineStore.clearAccount(id);
    } catch (error) {
      state.apiError = `No se pudo eliminar la copia local: ${error.message}`;
      console.error(state.apiError, error);
    }
    if (localStorage.getItem("lumen_last_account_id") === id) {
      localStorage.removeItem("lumen_last_account_id");
    }
  }
  clearSession();
  return navigate("login");
}

function expireSession() {
  clearSession();
  state.offlineMode = false;
  localStorage.removeItem("lumen_last_account_id");
  state.section = "login";
  if (location.hash !== "#login") location.hash = "login";
}

let refreshTask;
async function accessToken() {
  const access = sessionStorage.getItem("lumen_access_token");
  const expiresAt = Number(sessionStorage.getItem("lumen_access_token_expires_at") || 0);
  if (access && expiresAt > Date.now()) return access;

  const refresh = sessionStorage.getItem("lumen_refresh_token");
  if (!refresh) {
    expireSession();
    return "";
  }
  if (!refreshTask) {
    refreshTask = (async () => {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.access_token) {
        if (response.status === 401) expireSession();
        throw new Error(data.detail || "No se pudo renovar la sesión.");
      }
      sessionStorage.setItem("lumen_access_token", data.access_token);
      sessionStorage.setItem(
        "lumen_access_token_expires_at",
        String(Date.now() + data.expires_in * 1000 - 30000)
      );
      if (data.refresh_token) {
        sessionStorage.setItem("lumen_refresh_token", data.refresh_token);
      }
      return data.access_token;
    })();
  }
  try {
    return await refreshTask;
  } finally {
    refreshTask = null;
  }
}

function normalizeRoute(value) {
  const route = (value || "").replace(/^\/+|\/+$/g, "");
  return ROUTE_ALIASES[route] || route || (token() ? "home" : "login");
}

async function apiRequest(path, options = {}) {
  const bearer = await accessToken();
  if (!bearer) throw new Error("Inicia sesión para consultar tus datos.");
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${bearer}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      expireSession();
    }
    const error = new Error(body.detail || `Error del API (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return body;
}

async function checkApi() {
  try {
    const response = await fetch(`${API_BASE_URL}/health`);
    if (!response.ok) throw new Error(`Error del API (${response.status}).`);
    state.apiOnline = (await response.json()).status === "ok";
    if (state.apiOnline && !state.account) state.apiError = "";
  } catch (error) {
    state.apiOnline = false;
    state.apiError = error.message;
  }
  render();
}

function notifySyncedGameEvents(previousProgress, previousInventory, progress, inventory) {
  if (!state.settings.notifications_enabled) return;

  const previousItems = new Map();
  for (const item of previousInventory || []) {
    const current = previousItems.get(item.id) || { name: item.name, quantity: 0 };
    current.quantity += Number(item.quantity) || 0;
    previousItems.set(item.id, current);
  }

  const currentItems = new Map();
  for (const item of inventory || []) {
    const current = currentItems.get(item.id) || { name: item.name, quantity: 0 };
    current.quantity += Number(item.quantity) || 0;
    currentItems.set(item.id, current);
  }

  const messages = [];
  for (const [id, item] of currentItems) {
    const quantity = item.quantity - (previousItems.get(id)?.quantity || 0);
    if (quantity > 0) messages.push(`Objeto obtenido: ${item.name} x${quantity}`);
  }

  const previousZones = new Set(previousProgress.unlocked_zones || []);
  for (const zone of progress.unlocked_zones || []) {
    if (!previousZones.has(zone)) {
      const label = zoneLabels[zone] || String(zone).replace(/_/g, " ");
      messages.push(`Nueva zona desbloqueada: ${label}`);
    }
  }
  const previousAchievements = new Set(previousProgress.unlocked_achievements || []);
  for (const id of progress.unlocked_achievements || []) {
    if (!previousAchievements.has(id)) {
      const achievement = state.features.achievements?.entries?.find(entry => entry.id === id);
      messages.push(`Logro desbloqueado: ${achievement?.name || id}`);
    }
  }
  if (messages.length) toast(messages.join(" · "));
}

async function loadApiData() {
  const scopes = { Global: "global", Amigos: "friends", Semanal: "weekly" };
  const paths = [
    "/me/progress",
    "/me/mobile/codex",
    "/me/mobile/achievements",
    "/me/mobile/threats",
    "/me/mobile/memories",
    "/me/mobile/skills",
    "/me/mobile/profile",
    "/me/inventory",
    `/leaderboard?scope=${scopes[state.rankScope] || "global"}`,
    "/auth/me",
    "/me/settings"
  ];
  const [
    progress, codex, achievements, threats, memories, skills, profile,
    inventory, leaderboard, account, settings
  ] = await Promise.all(paths.map(path => apiRequest(path)));
  if (state.apiDataLoaded)
    notifySyncedGameEvents(state.progress, state.inventory, progress, inventory);
  state.progress = progress;
  state.features = {
    codex: codex.data,
    achievements: achievements.data,
    threats: threats.data,
    memories: memories.data,
    skills: skills.data,
    profile: profile.data
  };
  state.inventory = inventory;
  state.leaderboard = leaderboard;
  state.account = account;
  state.settings = { ...state.settings, ...(settings.values || {}) };
  state.apiDataLoaded = true;
  state.offlineMode = false;
  state.apiOnline = true;
  state.apiError = "";
  await persistOfflineSnapshot();
  await refreshOfflineQueue();
}

async function refreshApiData() {
  if (!token()) return;
  try {
    await loadApiData();
  } catch (error) {
    if (!isRetryableError(error)) {
      state.apiError = error.message;
      toast(error.message);
      render();
      return;
    }
    try {
      const restored = await restoreOfflineSnapshot();
      if (restored) {
        state.apiError = `Sin conexión con el API. Mostrando datos guardados.`;
        toast(state.apiError);
      } else {
        state.apiError = error.message;
        toast(error.message);
      }
    } catch (storageError) {
      state.apiError = `No se pudieron recuperar los datos offline: ${storageError.message}`;
      console.error(state.apiError, storageError);
    }
  }
  render();
}

let progressRefreshInFlight = false;

async function refreshProgress() {
  if (
    progressRefreshInFlight ||
    !token() ||
    !state.apiDataLoaded ||
    document.visibilityState === "hidden"
  ) return;
  progressRefreshInFlight = true;
  try {
    const progress = await apiRequest("/me/progress");
    const progressChanged = JSON.stringify(progress) !== JSON.stringify(state.progress);
    const saveChanged = progress.last_session &&
      progress.last_session !== state.progress.last_session;
    if (saveChanged) {
      await loadApiData();
    } else {
      state.progress = progress;
      state.apiOnline = true;
      state.offlineMode = false;
      state.apiError = "";
      if (progressChanged) await persistOfflineSnapshot();
    }
    if (progressChanged || saveChanged) render();
  } catch (error) {
    state.apiError = error.message;
    if (isRetryableError(error)) {
      state.apiOnline = false;
      state.offlineMode = Boolean(state.apiDataLoaded);
    }
    render();
  } finally {
    progressRefreshInFlight = false;
  }
}

function storeSession(data) {
  sessionStorage.setItem("lumen_access_token", data.access_token);
  sessionStorage.setItem(
    "lumen_access_token_expires_at",
    String(Date.now() + data.expires_in * 1000 - 30000)
  );
  sessionStorage.setItem("lumen_refresh_token", data.refresh_token);
}

async function authenticate(form, register = false) {
  const formData = new FormData(form);
  const email = formData.get("email").toString().trim();
  const password = formData.get("password").toString();
  if (register && password !== formData.get("confirm_password").toString()) {
    toast("Las contraseñas no coinciden.");
    return;
  }
  const payload = register
    ? {
        username: formData.get("username").toString().trim(),
        email,
        password
      }
    : { email, password };
  try {
    const response = await fetch(`${API_BASE_URL}/auth/${register ? "register" : "login"}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `Error del API (${response.status}).`);
    storeSession(data);
    state.account = data.user;
    state.apiDataLoaded = false;
    state.apiError = "";
    navigate("home");
    await loadApiData();
    if (state.offlineQueue.length) await syncQueue();
    render();
  } catch (error) {
    state.apiError = error.message;
    render();
    toast(error.message);
  }
}

function panel(content, accent = false) {
  return `<section class="panel${accent ? " accent" : ""}"><div class="panel-inner">${content}</div></section>`;
}

function header(title, back = "home", subtitle = "") {
  return `<header class="header">
    ${back ? `<button class="text-button back-button" type="button" data-nav="${back}" aria-label="Volver">‹</button>` : `<span class="header-spacer"></span>`}
    <div><h1 class="title">${escapeHtml(title)}</h1>${subtitle ? `<div class="eyebrow">${escapeHtml(subtitle)}</div>` : ""}</div>
    <button class="icon-button" type="button" data-nav="settings" aria-label="Ajustes">⚙</button>
  </header>`;
}

function progressBar(value) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return `<div class="progress" role="progressbar" aria-label="Progreso" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>`;
}

function percent(value) {
  const number = Number(value) || 0;
  return Math.max(0, Math.min(100, Math.round(number <= 1 ? number * 100 : number)));
}

function formatPlaytime(seconds) {
  const totalMinutes = Math.floor(Math.max(0, Number(seconds) || 0) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours} h ${minutes} min` : `${minutes} min`;
}

function navCard(title, subtitle, route) {
  return `<button type="button" class="panel nav-card" data-nav="${route}">
    <span><strong>${escapeHtml(title)}</strong><br><span class="eyebrow">${escapeHtml(subtitle)}</span></span><b class="arrow">›</b>
  </button>`;
}

function authShell(title, content, subtitle = "TERMINAL CODEX") {
  return `<div class="auth-shell">
    <div class="auth-brand"><div class="brand-mark">L</div><h1 class="title">LUMEN</h1><span class="eyebrow">${subtitle}</span></div>
    ${panel(`<h2>${escapeHtml(title)}</h2>${content}`, true)}
  </div>`;
}

function homeView() {
  const progress = state.progress;
  const username = state.account?.username || "Operador";
  const actProgress = percent(progress.act_progress);
  return `${header("LUMEN", null, "OPERADOR")}
    <button type="button" class="profile-banner" data-nav="profile">
      <span class="avatar-mark">${escapeHtml((username[0] || "M").toUpperCase())}</span>
      <span><strong>${escapeHtml(username)}</strong><br><span class="eyebrow">Ver perfil del operador</span></span>
      <b class="arrow">›</b>
    </button>
    ${panel(`
      <div class="panel-label">${escapeHtml(progress.act_name || "Campaña LUMEN")}</div>
      <h2 class="panel-title">SINCRONIZACIÓN DE PARTIDA</h2>
      ${progressBar(actProgress)}
      <p class="eyebrow">Nivel ${progress.level || 1} · ${escapeHtml(progress.current_scene || "Sin escena guardada")}</p>
      <div class="summary-grid">
        <div class="metric"><strong>${percent(progress.overall_completion)}%</strong><span>Avance global</span></div>
        <div class="metric"><strong>${progress.zones_unlocked} / ${progress.zones_total}</strong><span>Zonas</span></div>
        <div class="metric"><strong>${progress.achievements_unlocked} / ${progress.achievements_total}</strong><span>Logros</span></div>
        <div class="metric"><strong>${escapeHtml(formatPlaytime(progress.playtime_seconds))}</strong><span>Tiempo jugado</span></div>
      </div>
    `, true)}
    ${navCard("Resumen de progreso", `${progress.zones_unlocked} de ${progress.zones_total} zonas desbloqueadas`, "progress")}
    ${navCard("Índice del códex", `${progress.codex_unlocked} de ${progress.codex_total} fichas identificadas`, "codex")}
    ${navCard("Registro de logros", `${progress.achievements_unlocked} de ${progress.achievements_total} obtenidos`, "achievements")}
    ${navCard("Mapa de zonas", "Explora los sectores de la ciudad", "map")}`;
}

function loginView() {
  return authShell("Iniciar sesión", `
    <p class="eyebrow">Tu cuenta LUMEN se valida con la API local; la contraseña se almacena como hash en PostgreSQL.</p>
    <form id="loginForm" class="auth-form">
      <label class="field">Correo electrónico<input name="email" type="email" autocomplete="username" required placeholder="operador@correo.com"></label>
      <label class="field">Contraseña<input name="password" type="password" autocomplete="current-password" minlength="8" required></label>
      <button class="primary-button" type="submit">INICIAR SESIÓN</button>
    </form>
    <div class="link-row">
      <button class="text-button" type="button" data-nav="recovery">¿Olvidaste tu contraseña?</button>
      <button class="text-button" type="button" data-nav="register">Crear cuenta</button>
    </div>
    ${state.loginMessage ? `<p class="status-message">${escapeHtml(state.loginMessage)}</p>` : ""}
    ${state.apiError ? `<p class="status-message error" role="alert">${escapeHtml(state.apiError)}</p>` : ""}
  `, "ACCESO SEGURO");
}

function registerView() {
  return authShell("Crear cuenta", `
    <p class="eyebrow">La cuenta se crea en la API LUMEN y se comparte con el juego y la app mobile.</p>
    <form id="registerForm" class="auth-form">
      <label class="field">Nombre de operador<input name="username" type="text" autocomplete="nickname" minlength="2" maxlength="80" required></label>
      <label class="field">Correo electrónico<input name="email" type="email" autocomplete="email" required placeholder="operador@correo.com"></label>
      <label class="field">Contraseña<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
      <label class="field">Confirmar contraseña<input name="confirm_password" type="password" autocomplete="new-password" minlength="8" required></label>
      <button class="primary-button" type="submit">CREAR CUENTA</button>
    </form>
    <button class="text-button" type="button" data-nav="login">¿Ya tienes cuenta? Inicia sesión</button>
  `, "REGISTRO SEGURO");
}

function recoveryView() {
  return authShell("Recuperar contraseña", `
    <p class="eyebrow">El restablecimiento por correo requiere configurar un servicio SMTP. Contacta al administrador de LUMEN para recuperar el acceso.</p>
    <button class="text-button" type="button" data-nav="login">Volver al inicio de sesión</button>
  `, "RECUPERACIÓN SEGURA");
}

function splashView() {
  return authShell("Terminal Codex", `
    <p class="eyebrow">Crónicas de una ciudad olvidada.</p>
    <button class="primary-button" type="button" data-nav="${token() ? "home" : "login"}">${token() ? "CONTINUAR" : "INICIAR SESIÓN"}</button>
  `);
}

function loadingView() {
  return authShell("Sincronizando datos de M-4…", `
    <div class="loading-indicator" aria-label="Cargando"></div>
    <p class="eyebrow">Conectando con el terminal de LUMEN.</p>
    <button class="text-button" type="button" data-nav="${token() ? "home" : "login"}">Continuar</button>
  `);
}

function lockView() {
  return authShell("Cuenta bloqueada", `
    <p>El acceso local no bloquea la cuenta automáticamente. Verifica tus credenciales o contacta al administrador.</p>
    <button class="primary-button" type="button" data-nav="login">VOLVER AL INICIO DE SESIÓN</button>
  `, "SEGURIDAD DE CUENTA");
}

function unlockView() {
  return authShell("Desbloquear cuenta", `
    <p>La recuperación por correo todavía no está configurada. Contacta al administrador de LUMEN.</p>
    <button class="text-button" type="button" data-nav="login">Volver al inicio de sesión</button>
  `, "SEGURIDAD DE CUENTA");
}

function inventoryView() {
  const items = state.inventory.map(item => panel(`
    <button class="item-detail" type="button" data-detail="item" data-id="${escapeHtml(item.id)}">
      <span class="item-icon">◇</span><span><strong>${escapeHtml(item.name)}</strong><br><span class="eyebrow">${escapeHtml(item.type)} · ${item.quantity}${item.capacity ? ` / ${item.capacity}` : ""}</span><br><span class="eyebrow">${escapeHtml((item.stats || []).map(stat => `${stat.label}: ${stat.value}`).join(" · ") || item.description)}</span></span>
    </button>
  `)).join("");
  return `${header("Inventario", "home")}
    ${navCard("Árbol de habilidades", "Mejora las capacidades de M-4", "skills")}
    ${items ? `<p class="eyebrow">${state.inventory.length} objetos</p>${items}` : panel("<strong>Inventario vacío</strong><p>Los objetos que recolecte M-4 aparecerán aquí al sincronizar tu partida.</p>")}`;
}

function codexView() {
  const entries = state.features.codex?.entries || [];
  const unlocked = entries.filter(entry => entry.is_unlocked).length;
  return `${header("Códex de personajes", "home")}
    ${panel(`<strong>Archivos identificados: ${unlocked} de ${entries.length}</strong>${progressBar(entries.length ? unlocked / entries.length * 100 : 0)}`, true)}
    ${entries.length ? `<div class="codex-grid">${entries.map(entry => `
      <button class="panel codex-card ${entry.is_unlocked ? "" : "locked"}" type="button" data-detail="codex" data-id="${escapeHtml(entry.id)}">
        <span class="item-icon">${entry.is_unlocked ? "M" : "?"}</span><strong>${escapeHtml(entry.is_unlocked ? entry.name : "???")}</strong>
      </button>`).join("")}</div>` : panel("El códex aún no tiene registros.")}
    ${navCard("Códex de amenazas", "Consulta enemigos y jefes", "enemies")}
    ${navCard("Fragmentos de memoria", "Revisa archivos narrativos", "memories")}
    ${navCard("Logros", "Consulta tus insignias y hazañas", "achievements")}`;
}

function threatsView() {
  const entries = state.features.threats?.entries || [];
  const kind = state.threatKind === "Jefes" ? "boss" : "enemy";
  const visible = entries.filter(entry => entry.kind === kind);
  const identified = visible.filter(entry => entry.is_identified).length;
  return `${header("Códex de amenazas", "codex")}
    <div class="segment"><button type="button" data-threat-kind="Enemigos" aria-pressed="${kind === "enemy"}" class="${kind === "enemy" ? "active" : ""}">Enemigos</button><button type="button" data-threat-kind="Jefes" aria-pressed="${kind === "boss"}" class="${kind === "boss" ? "active" : ""}">Jefes</button></div>
    ${panel(`${identified} de ${visible.length} identificados`, true)}
    ${visible.length ? visible.map(entry => panel(`
      <button class="item-detail" type="button" data-detail="threat" data-id="${escapeHtml(entry.id)}">
        <span class="item-icon">${entry.is_identified ? "◈" : "?"}</span><span><strong>${escapeHtml(entry.is_identified ? entry.name : "???")}</strong><br><span class="eyebrow">${escapeHtml(entry.is_identified ? entry.description : "Registro sin identificar")}</span></span>
      </button>
    `)).join("") : panel("No hay registros en esta categoría.")}
    ${navCard("Códex de personajes", "Volver al archivo principal", "codex")}`;
}

function achievementsView() {
  const entries = state.features.achievements?.entries || [];
  const total = state.features.achievements?.total || entries.length;
  const complete = entries.filter(entry => entry.progress >= entry.target).length;
  const claimable = entries.filter(entry => entry.progress >= entry.target && !entry.reward_claimed).length;
  const beginnerIds = ["first-conversation", "first-item", "first-chest", "first-new-zone"];
  const orderedEntries = [...entries].sort((a, b) => {
    const aIndex = beginnerIds.indexOf(a.id);
    const bIndex = beginnerIds.indexOf(b.id);
    if (aIndex !== -1 || bIndex !== -1)
      return (aIndex === -1 ? beginnerIds.length : aIndex) - (bIndex === -1 ? beginnerIds.length : bIndex);
    return Number(b.progress >= b.target) - Number(a.progress >= a.target);
  });
  return `${header("Logros", "home", "OBJETIVOS DE PARTIDA")}
    ${panel(`
      <div class="achievement-overview">
        <div><span class="panel-label">Desbloqueados</span><strong class="large-number">${complete} / ${total}</strong></div>
        <span class="eyebrow">${claimable ? `${claimable} recompensa${claimable === 1 ? "" : "s"} por reclamar` : "Sigue explorando para descubrir más"}</span>
      </div>
      ${progressBar(total ? complete / total * 100 : 0)}
    `, true)}
    ${entries.length ? `<div class="achievement-grid">${orderedEntries.map(entry => {
      const unlocked = entry.progress >= entry.target;
      return `<article class="panel achievement-card ${unlocked ? "is-unlocked" : ""}">
        <button class="item-detail achievement-open" type="button" data-detail="achievement" data-id="${escapeHtml(entry.id)}">
          <span class="achievement-icon" aria-hidden="true">${unlocked ? "★" : "◇"}</span>
          <span class="achievement-copy"><strong>${escapeHtml(entry.name)}</strong><span>${escapeHtml(entry.description)}</span></span>
          <span class="achievement-state ${unlocked ? "is-unlocked" : ""}">${unlocked ? "Listo" : "En progreso"}</span>
        </button>
        <div class="achievement-footer">
          <span>${unlocked ? "Completado" : `${entry.progress} / ${entry.target}`}</span>
          <span>Recompensa: ${escapeHtml(entry.reward)}</span>
        </div>
        ${unlocked
          ? entry.reward_claimed
            ? `<span class="achievement-claimed">Recompensa reclamada</span>`
            : `<button class="secondary-button full-width" type="button" data-claim="achievements" data-id="${escapeHtml(entry.id)}">Reclamar recompensa</button>`
          : progressBar(entry.target ? entry.progress / entry.target * 100 : 0)}
      </article>`;
    }).join("")}</div>` : panel("Habla con personajes, recoge objetos y explora para desbloquear tus primeros logros.")}
    ${navCard("Ver progreso de partida", "Avance global de la campaña", "progress")}`;
}

function memoriesView() {
  const all = state.features.memories?.entries || [];
  const names = ["Todos", "Fundición", "Inundado", "Núcleo"];
  const sectorById = sector => ({ foundry: "Fundición", flooded: "Inundado", core: "Núcleo" })[sector] || sector;
  const visible = state.memorySector === "Todos" ? all : all.filter(item => sectorById(item.sector) === state.memorySector);
  const unlocked = all.filter(item => item.is_unlocked).length;
  return `${header("Fragmentos de memoria", "codex")}
    ${panel(`<div class="panel-label">Fragmentos descifrados</div><strong>${unlocked} / ${all.length}</strong>${progressBar(all.length ? unlocked / all.length * 100 : 0)}`, true)}
    <div class="segment memory-filters">${names.map(name => `<button type="button" data-memory-sector="${name}" aria-pressed="${state.memorySector === name}" class="${state.memorySector === name ? "active" : ""}">${name}</button>`).join("")}</div>
    ${visible.length ? `<div class="codex-grid">${visible.map(item => `<button class="panel codex-card ${item.is_unlocked ? "" : "locked"}" type="button" data-detail="memory" data-id="${escapeHtml(item.id)}"><span class="item-icon">${item.is_unlocked ? "▣" : "?"}</span><strong>${escapeHtml(item.is_unlocked ? item.title : "???")}</strong></button>`).join("")}</div>` : panel("No hay registros en esta sección.")}
    ${navCard("Volver al códex", "Archivos identificados", "codex")}`;
}

function mapView() {
  const unlocked = Number(state.progress.zones_unlocked) || 0;
  const total = Number(state.progress.zones_total) || zones.length;
  return `${header("Mapa de zonas", "progress")}
    ${panel(`<div class="panel-label">Progreso de zona</div><strong>${unlocked} / ${total} zonas abiertas</strong>${progressBar(total ? unlocked / total * 100 : 0)}`, true)}
    ${panel(`<div class="panel-label">${escapeHtml(state.progress.act_name || "Campaña LUMEN")}</div>
      <div class="zone-grid">${zones.map((zone, index) => {
        const open = index < unlocked;
        return `<button class="zone-node ${open ? "unlocked" : "locked"}" type="button" data-detail="zone" data-id="${index}">
          <span>${open ? "⌖" : "🔒"}</span><strong>${escapeHtml(zone.name)}</strong><small>${escapeHtml(zone.subtitle)}</small>
        </button>`;
      }).join("")}</div>
      ${progressBar(percent(state.progress.act_progress))}
      <p class="eyebrow">Acto ${percent(state.progress.act_progress)}% completado</p>`)}
    <h2 class="section-heading">ZONAS DE JEFE</h2>
    ${zones.slice(3).map((zone, index) => panel(`<strong>${escapeHtml(zone.name)}</strong><p class="eyebrow">Jefe: ${index ? "El Conductor" : "El Jardinero"} · ${index + 3 < unlocked ? "Desbloqueada" : "Bloqueada"}</p>`)).join("")}
    ${navCard("Ver logros", "Consulta objetivos y recompensas", "achievements")}
    ${navCard("Progreso de partida", "Resumen de tu aventura", "progress")}`;
}

function progressView() {
  const value = state.progress;
  return `${header("Progreso", "home")}
    ${panel(`<div class="panel-label">Avance de campaña</div>
      <p class="eyebrow">Acto actual</p><h2>${escapeHtml(value.act_name || "Sin partida")}</h2>${progressBar(percent(value.act_progress))}
      <p class="eyebrow">Finalización global · ${percent(value.overall_completion)}%</p>${progressBar(percent(value.overall_completion))}`, true)}
    <div class="metric-grid">
      ${metric("Nivel actual", value.level || 1)}
      ${metric("Experiencia", value.exp || 0)}
      ${metric("Tiempo jugado", formatPlaytime(value.playtime_seconds))}
      ${metric("Escena guardada", value.current_scene || "Sin partida")}
      ${metric("Checkpoint", value.checkpoint_id || "—")}
      ${metric("Última sincronización", value.last_session ? new Date(value.last_session).toLocaleString("es-MX") : "Sin sincronizar")}
      ${metric("Zonas restauradas", `${value.zones_unlocked} / ${value.zones_total}`)}
      ${metric("Códex descubierto", `${value.codex_unlocked} / ${value.codex_total}`)}
      ${metric("Logros obtenidos", `${value.achievements_unlocked} / ${value.achievements_total}`)}
    </div>
    ${navCard("Mapa de zonas", `${value.zones_unlocked} de ${value.zones_total} sectores restaurados`, "map")}
    ${navCard("Tabla de clasificación", "Consulta tu posición entre operadores", "leaderboard")}
    ${navCard("Logros", `${value.achievements_unlocked} de ${value.achievements_total} obtenidos`, "achievements")}`;
}

function metric(label, value) {
  return panel(`<span class="eyebrow">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>`);
}

function skillsView() {
  const skills = state.features.skills || { points: 0, levels: {} };
  const levels = skills.levels || {};
  const spent = skillInfo.reduce((sum, skill) => sum + (levels[skill.id] || 0) * skill.cost, 0);
  return `${header("Habilidades", "inventory")}
    ${panel(`<div class="panel-label">Puntos disponibles</div><strong class="large-number">${skills.points || 0}</strong><span class="eyebrow">${spent} invertidos</span>`, true)}
    ${["Combate", "Exploración", "Soporte"].map(branch => panel(`<h2>${branch}</h2>${skillInfo.filter(item => item.branch === branch).map(skill => {
      const level = levels[skill.id] || 0;
      const requires = skill.requires.every(id => (levels[id] || 0) > 0);
      return `<div class="skill-row">
        <div><strong>${escapeHtml(skill.name)}</strong><p class="eyebrow">${escapeHtml(skill.description)}</p><span class="eyebrow">${requires ? `Nivel ${level} / ${skill.max}` : `Bloqueada · requiere ${skill.requires.join(", ")}`}</span>${progressBar(level / skill.max * 100)}</div>
        <button class="secondary-button" type="button" data-upgrade="${skill.id}" ${!requires || level >= skill.max || (skills.points || 0) < skill.cost + level ? "disabled" : ""}>${level >= skill.max ? "MÁX." : `MEJORAR · ${skill.cost + level}`}</button>
      </div>`;
    }).join("")}`, true)).join("")}
    <button class="secondary-button full-width" type="button" data-action="respec" ${spent === 0 ? "disabled" : ""}>REASIGNAR PUNTOS</button>`;
}

function leaderboardView() {
  const rows = state.leaderboard.entries || [];
  return `${header("Ránking", "home")}
    <div class="segment">${["Global", "Amigos", "Semanal"].map(scope => `<button type="button" data-rank="${scope}" aria-pressed="${state.rankScope === scope}" class="${state.rankScope === scope ? "active" : ""}">${scope}</button>`).join("")}</div>
    ${rows.length ? rows.map(row => panel(`<div class="leaderboard-row"><strong class="rank">#${row.rank}</strong><strong>${escapeHtml(row.name)}</strong><div><span class="eyebrow">PUNTAJE</span><br>${Number(row.score).toLocaleString("es-MX")}</div></div>`, row.name === state.account?.username)).join("") : panel("Aún no hay operadores en este ránking.")}
    ${panel(`<strong>Tu posición: ${state.leaderboard.player_rank || "—"}</strong><p class="eyebrow">Puntaje: ${Number(state.leaderboard.player_score || 0).toLocaleString("es-MX")}</p>`, true)}`;
}

function profileView() {
  const account = state.account || {};
  const profile = state.features.profile || {};
  const avatar = profile.avatar_id || "m4";
  return `${header("Perfil", "home")}
    ${panel(`<div class="avatar-profile">${escapeHtml(avatar.toUpperCase())}</div><h2>${escapeHtml(account.username || "Operador")}</h2><p class="eyebrow">Toca un avatar para cambiarlo</p>
      <div class="avatar-picker">${["m4", "sentinel", "a7", "r5", "scavenger"].map(id => `<button type="button" class="avatar-option ${avatar === id ? "active" : ""}" data-avatar="${id}" aria-pressed="${avatar === id}" aria-label="Elegir avatar ${id}">${id.toUpperCase()}</button>`).join("")}</div>`, true)}
    ${metric("Usuario", account.username || "—")}
    ${metric("Correo", account.email || "—")}
    ${metric("Cuenta creada", account.created_at ? new Date(account.created_at).toLocaleDateString("es-MX") : "—")}
    ${panel("<strong>Cuentas vinculadas</strong><p class=\"eyebrow\">El acceso se administra con tu cuenta LUMEN.</p>")}
    ${token()
      ? `<button class="secondary-button full-width" type="button" data-action="logout">CERRAR SESIÓN</button>`
      : `<button class="secondary-button full-width" type="button" data-action="login">INICIAR SESIÓN PARA SINCRONIZAR</button>`}
    <button class="text-button full-width" type="button" data-action="delete-account">ELIMINAR CUENTA</button>`;
}

function settingsView() {
  const settings = state.settings;
  return `${header("Ajustes", "home")}
    ${panel(`<div class="settings-row"><div><strong>Conexión con API</strong><br><span class="eyebrow">${state.apiOnline ? "API disponible" : state.offlineMode ? "Datos guardados en este dispositivo" : "API no disponible"} · ${state.account ? `Cuenta: ${escapeHtml(state.account.username)}` : "Sin sesión"}</span></div><button class="secondary-button" type="button" data-action="${token() ? "logout" : "login"}">${token() ? "CERRAR SESIÓN" : "INICIAR SESIÓN"}</button></div>${state.apiError ? `<p class="status-message error" role="alert">${escapeHtml(state.apiError)}</p>` : ""}`, true)}
    ${panel(`<h2>Preferencias</h2>
      <label class="settings-row">Idioma<select data-setting="language"><option value="es" ${settings.language === "es" ? "selected" : ""}>Español</option><option value="en" ${settings.language === "en" ? "selected" : ""}>English</option></select></label>
      <label class="settings-row">Notificaciones<input type="checkbox" data-setting="notifications_enabled" ${settings.notifications_enabled ? "checked" : ""}></label>
      <label class="settings-row">Efecto CRT<input type="checkbox" data-setting="crt_enabled" ${settings.crt_enabled ? "checked" : ""}></label>
      <label class="settings-control">Volumen · ${Math.round((settings.sound_volume || 0) * 100)}%<input type="range" min="0" max="1" step="0.05" value="${settings.sound_volume ?? 0.7}" data-setting="sound_volume"></label>`)}
    ${panel(`<h2>APIs del dispositivo</h2>
      <div class="settings-control"><strong>Notificaciones Push</strong><span class="eyebrow" role="status" aria-live="polite">${escapeHtml(state.deviceStatus.push)}</span>
        <div class="settings-row"><button class="secondary-button" type="button" data-action="push-enable">ACTIVAR PUSH</button><button class="secondary-button" type="button" data-action="push-disable">DESACTIVAR</button></div>
      </div>
      <div class="settings-control"><strong>Geolocalización</strong><span class="eyebrow" role="status" aria-live="polite">${escapeHtml(state.deviceStatus.location || "No solicitada")}</span><button class="secondary-button" type="button" data-action="geolocation">CONSULTAR UBICACIÓN</button><span class="eyebrow">Las coordenadas se muestran localmente y no se envían al API.</span></div>
      <div class="settings-control"><strong>Cámara</strong><span class="eyebrow" role="status" aria-live="polite">${escapeHtml(state.deviceStatus.camera || "Apagada")}</span><button class="secondary-button" type="button" data-action="camera">ABRIR CÁMARA</button><span class="eyebrow">El video no se guarda ni se transmite.</span></div>`)}
    ${panel(`<h2>Cuenta</h2>${navCard("Cuentas vinculadas", "Gestionar tu cuenta LUMEN", "profile")}${navCard("Restablecer contraseña", "Recuperación por correo aún no configurada", "recovery")}<button class="text-button" type="button" data-action="privacy">Privacidad y datos</button>`)}
    ${panel(`<h2>Acerca de</h2>${navCard("Acerca del software", "Versión y características", "about-software")}${navCard("Acerca del equipo", "Conoce al equipo de LUMEN", "about-team")}`)}
    <div class="sync-footer"><span class="eyebrow">${state.online ? "Conectado" : "Modo offline"} · Cola: ${state.offlineQueue.length}</span><button class="secondary-button" type="button" data-action="sync">SINCRONIZAR</button></div>`;
}

function aboutSoftwareView() {
  const items = [
    ["Versión de la app", "v0.1.0 · LUMEN PWA"],
    ["Motor del juego", "Unity 6 (C#)"],
    ["Plataforma del juego", "Windows 10 y 11 (64 bits)"],
    ["Esta app", "Progressive Web App"],
    ["Desarrollador principal", "Derek Sesni · Lead Programmer / Game Designer"]
  ];
  const features = [
    ["Progreso e inventario", "Consulta el avance, los logros y los objetos sincronizados con el API de LUMEN."],
    ["Códex", "Explora personajes, amenazas y fragmentos narrativos."],
    ["Habilidades y logros", "Revisa tus habilidades y reclama logros completados."],
    ["Acceso seguro", "Autenticación local con cuentas LUMEN y contraseñas protegidas."]
  ];
  return `${header("Acerca del software", "settings")}
    ${panel(`<h2>Ficha técnica</h2>${items.map(([label, value]) => `<p><span class="eyebrow">${label}</span><br><strong>${value}</strong></p>`).join("")}`, true)}
    ${panel(`<h2>Arquitectura PWA</h2>
      <p>La interfaz estática forma el App Shell; JavaScript renderiza las vistas en el cliente (CSR) y consulta los datos privados mediante la API REST después de iniciar sesión. No se usa SSR/ISR porque el companion no ofrece contenido privado indexable.</p>
      <p>El Service Worker usa Network First para navegación, Stale-While-Revalidate para código y estilos, y Cache First para fuentes e imágenes. IndexedDB conserva la última copia de datos por cuenta y una cola de cambios offline; Background Sync la envía al recuperar conexión, con el evento online como alternativa.</p>
      <p>Se eligió PWA frente a una web tradicional por la instalación y el uso offline, y frente a una app nativa porque una sola interfaz funciona en distintos dispositivos con APIs web y permisos explícitos. Las funciones de red y dispositivo en producción requieren HTTPS.</p>`, true)}
    ${panel(`<h2>Entorno y diseño adaptable</h2>
      <p>Flujo de desarrollo: VS Code, Node.js 20+, Git/GitHub y Chrome DevTools. El diseño responsivo se adapta a móvil y escritorio; el manifiesto declara nombre, iconos, colores, start_url y modo standalone.</p>`, true)}
    <h2 class="section-heading">CARACTERÍSTICAS CLAVE</h2>
    ${features.map(([title, detail]) => panel(`<strong>${title}</strong><p class="eyebrow">${detail}</p>`)).join("")}
    ${navCard("Créditos del estudio", "Conoce al equipo de desarrollo", "about-team")}
    ${navCard("Volver al menú principal", "Inicio de LUMEN", "home")}`;
}

function aboutTeamView() {
  return `${header("Acerca del equipo", "settings")}
    ${panel(`<h2>Equipo de desarrollo: DIMATREK</h2>${team.map(([name, role, github]) => `<div class="team-member"><strong>${escapeHtml(name)}</strong><span>${escapeHtml(role)}</span><a href="https://github.com/${encodeURIComponent(github)}" target="_blank" rel="noopener noreferrer">github.com/${escapeHtml(github)}</a></div>`).join("")}<p class="eyebrow">Equipo central: ${team.length} personas</p>`, true)}
    ${panel(`<h2>Proyecto</h2><strong>LUMEN: Crónicas de una Ciudad Olvidada</strong><p>Videojuego 3D para Windows y su app complementaria Terminal Codex.</p><span class="eyebrow">github.com/DevFntxy/Lumen</span>`)}
    ${panel("<h2>Misión</h2><p>Desarrollar un videojuego de aventura y exploración en tercera dimensión donde el jugador investiga una ciudad industrial abandonada, resuelve desafíos, enfrenta enemigos y descubre su historia mediante narrativa ambiental y sistemas de progresión.</p>")}
    ${panel("<h2>Herramientas</h2><p>Unity, Blender, FMOD Studio, LMMS, Cakewalk, Jira, Git y GitHub, Flutter</p>")}
    ${navCard("Información del software", "Ficha técnica y características", "about-software")}
    ${navCard("Volver al menú principal", "Inicio de LUMEN", "home")}`;
}

function detailFor(type, id) {
  if (type === "zone") {
    const zone = zones[Number(id)];
    return { title: zone.name, body: Number(id) < state.progress.zones_unlocked ? zone.description : "Esta zona está bloqueada. Continúa la partida para desbloquear el acceso." };
  }
  if (type === "item") {
    const item = state.inventory.find(entry => entry.id === id);
    return { title: item?.name, body: `${item?.description || ""}\n${(item?.stats || []).map(stat => `${stat.label}: ${stat.value}`).join("\n")}` };
  }
  const key = { codex: "codex", threat: "threats", achievement: "achievements", memory: "memories" }[type];
  const collection = state.features[key];
  const entry = collection?.entries?.find(item => item.id === id);
  if (!entry) return { title: "Registro", body: "No se encontró el registro." };
  const locked = type === "codex" ? !entry.is_unlocked : type === "threat" ? !entry.is_identified : type === "memory" ? !entry.is_unlocked : false;
  if (type === "memory") return {
    title: locked ? "Fragmento cifrado" : entry.title,
    body: locked ? "Este registro está cifrado. Explora el sector para encontrar el fragmento original." : `${entry.summary}\n\n“${entry.transcript}”`
  };
  if (type === "achievement") return {
    title: entry.name,
    body: `${entry.description}\n\nProgreso: ${entry.progress} / ${entry.target}\nRecompensa: ${entry.reward}`
  };
  return {
    title: locked ? (type === "threat" ? "Registro cifrado" : "Registro cifrado") : entry.name,
    body: locked ? "Encuentra esta unidad en una partida sincronizada para descifrar el registro." : `${entry.description || ""}${entry.weakness ? `\nDebilidad: ${entry.weakness}` : ""}`
  };
}

function render() {
  const views = {
    splash: splashView,
    login: loginView,
    register: registerView,
    recovery: recoveryView,
    lock: lockView,
    unlock: unlockView,
    loading: loadingView,
    home: homeView,
    inventory: inventoryView,
    codex: codexView,
    enemies: threatsView,
    achievements: achievementsView,
    memories: memoriesView,
    map: mapView,
    progress: progressView,
    skills: skillsView,
    leaderboard: leaderboardView,
    profile: profileView,
    settings: settingsView,
    "about-software": aboutSoftwareView,
    "about-team": aboutTeamView
  };
  const signedIn = Boolean(token() || state.offlineMode);
  $("#app").innerHTML = (views[state.section] || (signedIn ? homeView : loginView))();
  const bottomNav = $("#bottomNav");
  const showNav = signedIn && !PUBLIC_ROUTES.has(state.section);
  bottomNav.hidden = !showNav;
  bottomNav.innerHTML = showNav ? nav.map(item =>
    `<button type="button" class="nav-button ${state.section === item.id ? "active" : ""}" data-nav="${item.id}" aria-label="${item.label}" ${state.section === item.id ? 'aria-current="page"' : ""}>
      <span class="nav-icon" aria-hidden="true">${item.icon}</span><span>${item.label}</span>
    </button>`
  ).join("") : "";
  document.body.classList.toggle("crt-disabled", !state.settings.crt_enabled);
  if (!["login", "register", "recovery", "lock", "unlock", "splash", "loading"].includes(state.section)) {
    window.scrollTo(0, 0);
  }
}

function navigate(route) {
  let destination = normalizeRoute(route);
  if (!token() && !state.offlineMode && !PUBLIC_ROUTES.has(destination)) destination = "login";
  if (token() && ["login", "register", "splash"].includes(destination)) destination = "home";
  state.section = destination;
  if (location.hash !== `#${destination}`) location.hash = destination;
  render();
}

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => element.classList.remove("show"), 2800);
}

function openDetails(title, body) {
  $("#detailTitle").textContent = title || "Registro";
  $("#detailBody").textContent = body || "";
  $("#detailDialog").showModal();
}

async function saveSettings() {
  try {
    const body = { values: state.settings };
    const result = await saveIdempotentMutation("/me/settings", body);
    if (result?.values) state.settings = { ...state.settings, ...result.values };
    await persistOfflineSnapshot();
    toast(result?.queued ? "Preferencias guardadas offline; se sincronizarán al reconectar." : "Preferencias guardadas");
  } catch (error) {
    state.apiError = error.message;
    toast(error.message);
  }
  render();
}

async function claimReward(feature, id) {
  try {
    await apiRequest(`/me/mobile/${feature}/${encodeURIComponent(id)}/claim`, { method: "POST" });
    await loadApiData();
    render();
    toast("Recompensa reclamada");
  } catch (error) {
    state.apiError = error.message;
    render();
    toast(error.message);
  }
}

async function changeAvatar(id) {
  try {
    const profile = { ...(state.features.profile || {}), avatar_id: id };
    const result = await saveIdempotentMutation("/me/mobile/profile", { data: profile });
    state.features.profile = profile;
    if (!result?.queued) await loadApiData();
    else await persistOfflineSnapshot();
    render();
    toast(result?.queued ? "Avatar guardado offline; se sincronizará al reconectar." : "Avatar actualizado");
  } catch (error) {
    state.apiError = error.message;
    render();
    toast(error.message);
  }
}

async function syncQueue() {
  if (!navigator.onLine) {
    toast("Sin conexión: la cola seguirá guardada");
    return;
  }
  if (!token()) {
    if (state.offlineQueue.length) toast("Inicia sesión con esta cuenta para sincronizar los cambios guardados.");
    return;
  }
  try {
    await refreshOfflineQueue();
    let synced = 0;
    for (const operation of state.offlineQueue) {
      if (operation.method !== "PUT" ||
          !["/me/settings", "/me/mobile/profile"].includes(operation.path)) {
        throw new Error(`Operación offline no permitida: ${operation.path}`);
      }
      await apiRequest(operation.path, {
        method: operation.method,
        body: JSON.stringify(operation.body)
      });
      await window.LumenOfflineStore.removeOutbox(operation.id);
      synced++;
    }
    await loadApiData();
    await refreshOfflineQueue();
    render();
    toast(synced ? `${synced} cambio(s) sincronizado(s) con el API.` : "Datos actualizados desde el API");
  } catch (error) {
    state.apiError = error.message;
    await refreshOfflineQueue();
    render();
    toast(error.message);
  }
}

function applicationServerKey(value) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const decoded = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

async function enablePushNotifications() {
  const publicKey = window.LUMEN_CONFIG.vapidPublicKey;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("Este navegador no admite notificaciones Push.");
  }
  if (!publicKey) {
    throw new Error("Falta configurar la clave pública VAPID de la PWA.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("El permiso de notificaciones no fue concedido.");
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(publicKey)
    });
  }
  await apiRequest("/me/push-subscriptions", {
    method: "PUT",
    body: JSON.stringify({ subscription: subscription.toJSON() })
  });
  state.deviceStatus.push = "Activas";
  render();
  toast("Notificaciones Push activadas");
}

async function disablePushNotifications() {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await apiRequest("/me/push-subscriptions", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: subscription.endpoint })
    });
    await subscription.unsubscribe();
  }
  state.deviceStatus.push = "Desactivadas";
  render();
  toast("Notificaciones Push desactivadas");
}

function requestDeviceLocation() {
  if (!window.isSecureContext) {
    state.deviceStatus.location = "Requiere HTTPS o localhost";
    render();
    return;
  }
  if (!("geolocation" in navigator)) {
    state.deviceStatus.location = "No disponible en este navegador";
    render();
    return;
  }
  state.deviceStatus.location = "Solicitando permiso…";
  render();
  navigator.geolocation.getCurrentPosition(
    position => {
      const { latitude, longitude } = position.coords;
      state.deviceStatus.location = `${latitude.toFixed(5)}, ${longitude.toFixed(5)} (solo en este dispositivo)`;
      render();
    },
    error => {
      state.deviceStatus.location = error.code === error.PERMISSION_DENIED
        ? "Permiso denegado"
        : `No disponible: ${error.message}`;
      render();
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
}

let cameraStream;
async function openDeviceCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("La cámara requiere HTTPS y un navegador compatible.");
  }
  cameraStream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" } },
    audio: false
  });
  const preview = $("#cameraPreview");
  preview.srcObject = cameraStream;
  preview.hidden = false;
  $("#detailTitle").textContent = "Cámara de LUMEN";
  $("#detailBody").textContent = "La vista de cámara se procesa solo en este dispositivo.";
  $("#detailDialog").showModal();
  state.deviceStatus.camera = "Activa en esta sesión";
  render();
}

function stopDeviceCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }
  const preview = $("#cameraPreview");
  preview.srcObject = null;
  preview.hidden = true;
  state.deviceStatus.camera = "Apagada";
}

async function saveIdempotentMutation(path, body) {
  if (!token() || !navigator.onLine) {
    await queueOfflineMutation(path, body);
    return { queued: true };
  }
  try {
    return await apiRequest(path, { method: "PUT", body: JSON.stringify(body) });
  } catch (error) {
    if (!isRetryableError(error)) throw error;
    await queueOfflineMutation(path, body);
    return { queued: true };
  }
}

document.addEventListener("click", event => {
  const target = event.target;
  const navButton = target.closest("[data-nav]");
  if (navButton) return navigate(navButton.dataset.nav);

  const rank = target.closest("[data-rank]");
  if (rank) {
    state.rankScope = rank.dataset.rank;
    return refreshApiData();
  }

  const sector = target.closest("[data-memory-sector]");
  if (sector) { state.memorySector = sector.dataset.memorySector; return render(); }

  const threatKind = target.closest("[data-threat-kind]");
  if (threatKind) { state.threatKind = threatKind.dataset.threatKind; return render(); }

  const detail = target.closest("[data-detail]");
  if (detail) {
    const { title, body } = detailFor(detail.dataset.detail, detail.dataset.id);
    return openDetails(title, body);
  }

  const claim = target.closest("[data-claim]");
  if (claim) return claimReward(claim.dataset.claim, claim.dataset.id);

  const avatar = target.closest("[data-avatar]");
  if (avatar) return changeAvatar(avatar.dataset.avatar);

  const upgrade = target.closest("[data-upgrade]");
  if (upgrade) {
    return apiRequest("/me/mobile/skills/upgrade", {
      method: "POST",
      body: JSON.stringify({ skill_id: upgrade.dataset.upgrade })
    }).then(loadApiData).then(render).catch(error => {
      state.apiError = error.message;
      render();
      toast(error.message);
    });
  }

  const actionButton = target.closest("[data-action]");
  if (!actionButton) return;
  if (actionButton.dataset.action === "logout") {
    return logoutSession();
  }
  if (actionButton.dataset.action === "login") return navigate("login");
  if (actionButton.dataset.action === "sync") return syncQueue();
  if (actionButton.dataset.action === "geolocation") return requestDeviceLocation();
  if (actionButton.dataset.action === "camera") {
    return openDeviceCamera().catch(error => {
      state.deviceStatus.camera = error.message;
      render();
      toast(error.message);
    });
  }
  if (actionButton.dataset.action === "push-enable") {
    return enablePushNotifications().catch(error => {
      state.apiError = error.message;
      render();
      toast(error.message);
    });
  }
  if (actionButton.dataset.action === "push-disable") {
    return disablePushNotifications().catch(error => {
      state.apiError = error.message;
      render();
      toast(error.message);
    });
  }
  if (actionButton.dataset.action === "delete-account") {
    return openDetails("Eliminar cuenta", "La eliminación de cuentas requiere asistencia del administrador de LUMEN.");
  }
  if (actionButton.dataset.action === "privacy") {
    return openDetails("Privacidad", "Tus preferencias y progreso se sincronizan con el servicio LUMEN asociado a tu cuenta.");
  }
  if (actionButton.dataset.action === "respec") {
    if (!window.confirm("Se reiniciarán las habilidades y recuperarás los puntos invertidos. ¿Continuar?")) return;
    return apiRequest("/me/mobile/skills/respec", { method: "POST" })
      .then(loadApiData).then(render).catch(error => toast(error.message));
  }
});

document.addEventListener("submit", event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === "loginForm") authenticate(form);
  if (form.id === "registerForm") authenticate(form, true);
});

document.addEventListener("change", event => {
  const input = event.target.closest("[data-setting]");
  if (!input) return;
  const key = input.dataset.setting;
  state.settings[key] = input.type === "checkbox" ? input.checked : input.type === "range" ? Number(input.value) : input.value;
  saveSettings();
});

$("#detailDialog").addEventListener("close", stopDeviceCamera);
window.addEventListener("hashchange", () => {
  const requested = normalizeRoute(location.hash.slice(1));
  navigate(requested);
});
window.addEventListener("online", () => {
  state.online = true;
  checkApi();
  if (token()) syncQueue();
  else if (state.offlineQueue.length) {
    toast("Conexión recuperada. Inicia sesión con la misma cuenta para sincronizar los cambios.");
  }
});
window.addEventListener("offline", () => {
  state.online = false;
  render();
  toast("Modo offline activado");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshProgress();
});

let deferredPrompt;
const installBanner = $("#installBanner");
installBanner.hidden = true;
if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
  installBanner.hidden = true;
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
    installBanner.hidden = true;
    return;
  }
  deferredPrompt = event;
  installBanner.hidden = false;
});
$("#installButton").addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBanner.hidden = true;
  if (choice.outcome === "accepted") toast("LUMEN instalada");
});
window.addEventListener("appinstalled", () => {
  deferredPrompt = null;
  installBanner.hidden = true;
  toast("LUMEN instalada");
});

const hadServiceWorkerController = Boolean(navigator.serviceWorker?.controller);
let reloadingForServiceWorker = false;
navigator.serviceWorker?.addEventListener("controllerchange", () => {
  if (!hadServiceWorkerController || reloadingForServiceWorker) return;
  reloadingForServiceWorker = true;
  window.location.reload();
});
navigator.serviceWorker?.addEventListener("message", event => {
  if (event.data?.type === "SYNC_OFFLINE_QUEUE") syncQueue();
});

async function initializeApp() {
  state.section = normalizeRoute(location.hash.slice(1));
  if (!token() && !PUBLIC_ROUTES.has(state.section)) state.section = "login";
  if (token() && ["login", "register", "splash"].includes(state.section)) state.section = "home";
  render();

  if ("serviceWorker" in navigator) {
    try {
      const registration = await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
      await registration.update();
      if (registration.pushManager && "Notification" in window &&
          Notification.permission === "granted" &&
          await registration.pushManager.getSubscription()) {
        state.deviceStatus.push = "Activas";
      }
    } catch (error) {
      state.apiError = `No se pudo iniciar el Service Worker: ${error.message}`;
      console.error(state.apiError, error);
      render();
    }
  } else {
    state.apiError = "Este navegador no admite Service Workers; la PWA requiere HTTPS.";
    render();
  }

  checkApi();
  if (token()) {
    await refreshApiData();
  } else if (!navigator.onLine) {
    try {
      const restored = await restoreOfflineSnapshot(localStorage.getItem("lumen_last_account_id"));
      if (restored) {
        state.section = "home";
        render();
        toast("Modo offline: se muestran los últimos datos sincronizados.");
      }
    } catch (error) {
      state.apiError = `No se pudieron recuperar los datos offline: ${error.message}`;
      console.error(state.apiError, error);
      render();
    }
  }
}

initializeApp();
setInterval(refreshProgress, 5000);
window.addEventListener("pagehide", stopDeviceCamera);
