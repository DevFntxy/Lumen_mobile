const $ = (selector, root = document) => root.querySelector(selector);
const API_BASE_URL = "http://172.26.62.55:8000";
const OIDC_ISSUER = "http://172.26.62.55:8080/realms/lumen";
const OIDC_CLIENT_ID = "lumen-mobile";
const PUBLIC_ROUTES = new Set(["splash", "login", "register", "recovery", "lock", "unlock", "loading"]);
const ROUTE_ALIASES = {
  inicio: "home",
  misiones: "quests",
  ajustes: "settings",
  "codex/enemies": "enemies",
  "codex/memories": "memories",
  "about-software": "about-software",
  "about-team": "about-team"
};

const state = {
  section: "",
  filter: "activas",
  rankScope: "Global",
  memorySector: "Todos",
  threatKind: "Enemigos",
  online: navigator.onLine,
  offlineQueue: JSON.parse(localStorage.getItem("lumen_offline_queue") || "[]"),
  apiOnline: false,
  apiError: "",
  account: null,
  apiDataLoaded: false,
  progress: {
    act_name: "Acto II: Fábrica hundida",
    act_progress: 0.65,
    overall_completion: 0.38,
    zones_unlocked: 2,
    zones_total: 5,
    active_quests: 4,
    codex_unlocked: 5,
    codex_total: 12,
    achievements_unlocked: 7,
    achievements_total: 24
  },
  features: {},
  inventory: [],
  leaderboard: { entries: [], player_rank: 0, player_score: 0 },
  settings: {
    language: "es",
    notifications_enabled: true,
    crt_enabled: true,
    sound_volume: 0.7
  }
};

const nav = [
  { id: "home", label: "Inicio", icon: "⌂" },
  { id: "quests", label: "Misiones", icon: "!" },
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
  const value = sessionStorage.getItem("lumen_access_token");
  const expiresAt = Number(sessionStorage.getItem("lumen_access_token_expires_at") || 0);
  if (!value || expiresAt <= Date.now()) {
    sessionStorage.removeItem("lumen_access_token");
    sessionStorage.removeItem("lumen_access_token_expires_at");
    state.account = null;
    state.apiDataLoaded = false;
    return "";
  }
  return value;
}

function normalizeRoute(value) {
  const route = (value || "").replace(/^\/+|\/+$/g, "");
  return ROUTE_ALIASES[route] || route || (token() ? "home" : "login");
}

async function apiRequest(path, options = {}) {
  const accessToken = token();
  if (!accessToken) throw new Error("Inicia sesión para consultar tus datos.");
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      sessionStorage.removeItem("lumen_access_token");
      sessionStorage.removeItem("lumen_access_token_expires_at");
      state.account = null;
      state.apiDataLoaded = false;
    }
    throw new Error(body.detail || `Error del API (${response.status}).`);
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

async function loadApiData() {
  const scopes = { Global: "global", Amigos: "friends", Semanal: "weekly" };
  const paths = [
    "/me/progress",
    "/me/mobile/quests",
    "/me/mobile/codex",
    "/me/mobile/achievements",
    "/me/mobile/threats",
    "/me/mobile/memories",
    "/me/mobile/skills",
    "/me/mobile/profile",
    "/me/inventory",
    `/leaderboard?scope=${scopes[state.rankScope] || "global"}`,
    "/me/oidc",
    "/me/settings"
  ];
  const [
    progress, quests, codex, achievements, threats, memories, skills, profile,
    inventory, leaderboard, account, settings
  ] = await Promise.all(paths.map(path => apiRequest(path)));
  state.progress = progress;
  state.features = {
    quests: quests.data,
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
  state.apiError = "";
}

async function refreshApiData() {
  if (!token()) return;
  try {
    await loadApiData();
  } catch (error) {
    state.apiError = error.message;
    toast(error.message);
  }
  render();
}

function startLogin({ email = "", action = "", provider = "" } = {}) {
  if (!window.crypto?.subtle) {
    toast("Inicia la PWA desde localhost o HTTPS para autenticarte");
    return;
  }
  const encode = bytes => btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const stateToken = encode(crypto.getRandomValues(new Uint8Array(24)));
  sessionStorage.setItem("lumen_oidc_verifier", verifier);
  sessionStorage.setItem("lumen_oidc_state", stateToken);
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)).then(hash => {
    const url = new URL(`${OIDC_ISSUER}/protocol/openid-connect/auth`);
    const params = new URLSearchParams({
      client_id: OIDC_CLIENT_ID,
      redirect_uri: new URL("./redirect.html", location.href).href,
      response_type: "code",
      scope: "openid profile email",
      state: stateToken,
      code_challenge: encode(new Uint8Array(hash)),
      code_challenge_method: "S256"
    });
    if (email) params.set("login_hint", email);
    if (action) params.set("kc_action", action);
    if (provider) params.set("kc_idp_hint", provider);
    url.search = params;
    location.assign(url);
  }).catch(error => toast(`No fue posible iniciar sesión: ${error.message}`));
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
  return `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>`;
}

function percent(value) {
  const number = Number(value) || 0;
  return Math.max(0, Math.min(100, Math.round(number <= 1 ? number * 100 : number)));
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
      <div class="summary-grid">
        <div class="metric"><strong>${percent(progress.overall_completion)}%</strong><span>Avance global</span></div>
        <div class="metric"><strong>${progress.zones_unlocked} / ${progress.zones_total}</strong><span>Zonas</span></div>
        <div class="metric"><strong>${progress.active_quests}</strong><span>Misiones activas</span></div>
        <div class="metric"><strong>${progress.achievements_unlocked} / ${progress.achievements_total}</strong><span>Logros</span></div>
      </div>
    `, true)}
    ${navCard("Resumen de progreso", `${progress.zones_unlocked} de ${progress.zones_total} zonas desbloqueadas`, "progress")}
    ${navCard("Índice del códex", `${progress.codex_unlocked} de ${progress.codex_total} fichas identificadas`, "codex")}
    ${navCard("Registro de logros", `${progress.achievements_unlocked} de ${progress.achievements_total} obtenidos`, "achievements")}
    ${navCard("Mapa de zonas", "Explora los sectores de la ciudad", "map")}`;
}

function loginView() {
  return authShell("Iniciar sesión", `
    <p class="eyebrow">Acceso seguro administrado por Keycloak. La PWA nunca recibe tu contraseña.</p>
    <form id="loginForm" class="auth-form">
      <label class="field">Correo electrónico<input name="email" type="email" autocomplete="username" required placeholder="operador@correo.com"></label>
      <button class="primary-button" type="submit">CONTINUAR CON KEYCLOAK</button>
    </form>
    <div class="link-row">
      <button class="text-button" type="button" data-nav="recovery">¿Olvidaste tu contraseña?</button>
      <button class="text-button" type="button" data-nav="register">Crear cuenta</button>
    </div>
    <button class="text-button" type="button" data-nav="lock">¿Cuenta bloqueada?</button>
    <div class="provider-list">
      <span class="eyebrow">O CONTINÚA CON</span>
      ${["google", "apple", "github"].map(provider => `<button class="secondary-button" type="button" data-provider="${provider}">${provider[0].toUpperCase() + provider.slice(1)}</button>`).join("")}
    </div>
    ${state.loginMessage ? `<p class="status-message">${escapeHtml(state.loginMessage)}</p>` : ""}
    ${state.apiError ? `<p class="status-message error" role="alert">${escapeHtml(state.apiError)}</p>` : ""}
  `, "ACCESO SEGURO");
}

function registerView() {
  return authShell("Crear cuenta", `
    <p class="eyebrow">Continúa en Keycloak y elige “Registrarse”. Ahí crearás tu contraseña; la PWA nunca la recibe.</p>
    <form id="registerForm" class="auth-form">
      <label class="field">Correo electrónico (opcional)<input name="email" type="email" autocomplete="email" placeholder="operador@correo.com"></label>
      <button class="primary-button" type="submit">CONTINUAR CON KEYCLOAK</button>
    </form>
    <button class="text-button" type="button" data-nav="login">¿Ya tienes cuenta? Inicia sesión</button>
    <div class="provider-list"><span class="eyebrow">O REGÍSTRATE CON</span>
      ${["google", "apple", "github"].map(provider => `<button class="secondary-button" type="button" data-provider="${provider}">${provider[0].toUpperCase() + provider.slice(1)}</button>`).join("")}
    </div>
  `, "REGISTRO SEGURO");
}

function recoveryView() {
  return authShell("Recuperar contraseña", `
    <p class="eyebrow">La recuperación se realiza en Keycloak. Debe estar habilitada en el realm y configurado el correo saliente (SMTP).</p>
    <form id="recoveryForm" class="auth-form">
      <label class="field">Correo electrónico<input name="email" type="email" autocomplete="email" required placeholder="operador@correo.com"></label>
      <button class="primary-button" type="submit">CONTINUAR CON KEYCLOAK</button>
    </form>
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
    <p>Keycloak administra los intentos y bloqueos de acceso.</p>
    <button class="primary-button" type="button" data-nav="unlock">RECUPERAR ACCESO</button>
    <button class="secondary-button" type="button" data-nav="login">VOLVER AL INICIO DE SESIÓN</button>
    <a class="text-button" href="mailto:soporte@lumen.dev">Contactar soporte técnico</a>
  `, "SEGURIDAD DE CUENTA");
}

function unlockView() {
  return authShell("Desbloquear cuenta", `
    <p>El API de prueba no administra códigos de desbloqueo. Restablece tu contraseña o desbloquea la cuenta desde la pantalla segura de Keycloak.</p>
    <button class="primary-button" type="button" data-nav="recovery">ABRIR RECUPERACIÓN DE CUENTA</button>
    <button class="text-button" type="button" data-nav="login">Volver al inicio de sesión</button>
  `, "SEGURIDAD DE CUENTA");
}

function questList() {
  return state.features.quests?.entries || [];
}

function missionsView() {
  const all = questList();
  const active = all.filter(item => item.progress < item.target);
  const completed = all.filter(item => item.progress >= item.target);
  const visible = state.filter === "completadas" ? completed : active;
  return `${header("Misiones", "home")}
    ${panel(`<div class="quest-row"><strong>${active.length} misiones activas</strong><span class="status">${completed.filter(item => !item.reward_claimed).length} por reclamar</span></div>`, true)}
    <div class="segment">
      <button type="button" data-filter="activas" class="${state.filter === "activas" ? "active" : ""}">Activas (${active.length})</button>
      <button type="button" data-filter="completadas" class="${state.filter === "completadas" ? "active" : ""}">Completadas (${completed.length})</button>
    </div>
    ${visible.length ? visible.map(quest => panel(`
      <div class="quest-row"><h3>&gt; ${escapeHtml(quest.title)}</h3><span class="status">${quest.reward_claimed ? "RECLAMADA" : quest.progress >= quest.target ? "COMPLETADA" : "EN CURSO"}</span></div>
      <div class="panel-label">Progreso ${quest.progress} / ${quest.target}</div>
      ${progressBar(quest.progress / quest.target * 100)}
      <p class="eyebrow">Sector: ${escapeHtml(quest.location)} · Recompensa: ${escapeHtml(quest.reward)}</p>
      ${quest.progress >= quest.target && !quest.reward_claimed ? `<button class="primary-button" type="button" data-claim="quests" data-id="${escapeHtml(quest.id)}">RECLAMAR RECOMPENSA</button>` : ""}
    `)).join("") : panel(state.filter === "activas" ? "No hay misiones activas." : "Aún no hay misiones completadas.")}
    ${navCard("Progreso de partida", "Consulta el avance global de la campaña", "progress")}
    ${navCard("Mapa de zonas", "Explora los sectores y sus objetivos", "map")}`;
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
    <div class="segment"><button type="button" data-threat-kind="Enemigos" class="${kind === "enemy" ? "active" : ""}">Enemigos</button><button type="button" data-threat-kind="Jefes" class="${kind === "boss" ? "active" : ""}">Jefes</button></div>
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
  return `${header("Logros", "home")}
    ${panel(`<div class="panel-label">Logros desbloqueados</div><strong>${complete} / ${total}</strong>${progressBar(total ? complete / total * 100 : 0)}`, true)}
    ${entries.length ? entries.map(entry => panel(`
      <button class="item-detail" type="button" data-detail="achievement" data-id="${escapeHtml(entry.id)}">
        <span class="item-icon">${entry.progress >= entry.target ? "★" : "◇"}</span><span><strong>${escapeHtml(entry.name)}</strong><br><span class="eyebrow">${entry.progress >= entry.target ? "Completado" : `${entry.progress} / ${entry.target}`}</span><br><span class="eyebrow">Recompensa: ${escapeHtml(entry.reward)}</span></span>
      </button>
      ${entry.progress >= entry.target && !entry.reward_claimed ? `<button class="secondary-button" type="button" data-claim="achievements" data-id="${escapeHtml(entry.id)}">RECLAMAR RECOMPENSA</button>` : entry.reward_claimed ? `<span class="eyebrow">Recompensa reclamada</span>` : progressBar(entry.progress / entry.target * 100)}
    `)).join("") : panel("Completa misiones y explora para registrar logros.")}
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
    <div class="segment memory-filters">${names.map(name => `<button type="button" data-memory-sector="${name}" class="${state.memorySector === name ? "active" : ""}">${name}</button>`).join("")}</div>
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
    ${navCard("Misiones activas", "Consulta tus objetivos en curso", "quests")}
    ${navCard("Progreso de partida", "Resumen de tu aventura", "progress")}`;
}

function progressView() {
  const value = state.progress;
  return `${header("Progreso", "home")}
    ${panel(`<div class="panel-label">Avance de campaña</div>
      <p class="eyebrow">Acto actual</p><h2>${escapeHtml(value.act_name || "Sin partida")}</h2>${progressBar(percent(value.act_progress))}
      <p class="eyebrow">Finalización global · ${percent(value.overall_completion)}%</p>${progressBar(percent(value.overall_completion))}`, true)}
    <div class="metric-grid">
      ${metric("Zonas restauradas", `${value.zones_unlocked} / ${value.zones_total}`)}
      ${metric("Misiones activas", value.active_quests)}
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
    <div class="segment">${["Global", "Amigos", "Semanal"].map(scope => `<button type="button" data-rank="${scope}" class="${state.rankScope === scope ? "active" : ""}">${scope}</button>`).join("")}</div>
    ${rows.length ? rows.map(row => panel(`<div class="leaderboard-row"><strong class="rank">#${row.rank}</strong><strong>${escapeHtml(row.name)}</strong><div><span class="eyebrow">PUNTAJE</span><br>${Number(row.score).toLocaleString("es-MX")}</div></div>`, row.name === state.account?.username)).join("") : panel("Aún no hay operadores en este ránking.")}
    ${panel(`<strong>Tu posición: ${state.leaderboard.player_rank || "—"}</strong><p class="eyebrow">Puntaje: ${Number(state.leaderboard.player_score || 0).toLocaleString("es-MX")}</p>`, true)}`;
}

function profileView() {
  const account = state.account || {};
  const profile = state.features.profile || {};
  const avatar = profile.avatar_id || "m4";
  return `${header("Perfil", "home")}
    ${panel(`<div class="avatar-profile">${escapeHtml(avatar.toUpperCase())}</div><h2>${escapeHtml(account.username || "Operador")}</h2><p class="eyebrow">Toca un avatar para cambiarlo</p>
      <div class="avatar-picker">${["m4", "sentinel", "a7", "r5", "scavenger"].map(id => `<button type="button" class="avatar-option ${avatar === id ? "active" : ""}" data-avatar="${id}" aria-label="Elegir avatar ${id}">${id.toUpperCase()}</button>`).join("")}</div>`, true)}
    ${metric("Usuario", account.username || "—")}
    ${metric("Correo", account.email || "—")}
    ${metric("Cuenta creada", account.created_at ? new Date(account.created_at).toLocaleDateString("es-MX") : "—")}
    ${panel("<strong>Cuentas vinculadas</strong><p class=\"eyebrow\">La administración de proveedores está disponible en Keycloak.</p>")}
    <button class="secondary-button full-width" type="button" data-action="logout">CERRAR SESIÓN</button>
    <button class="text-button full-width" type="button" data-action="delete-account">ELIMINAR CUENTA</button>`;
}

function settingsView() {
  const settings = state.settings;
  return `${header("Ajustes", "home")}
    ${panel(`<div class="settings-row"><div><strong>Conexión con API</strong><br><span class="eyebrow">${state.apiOnline ? "API disponible" : "API no disponible"} · ${state.account ? `Sesión: ${escapeHtml(state.account.username)}` : "Sin sesión"}</span></div><button class="secondary-button" type="button" data-action="${state.account ? "logout" : "login"}">${state.account ? "CERRAR SESIÓN" : "INICIAR SESIÓN"}</button></div>${state.apiError ? `<p class="status-message error" role="alert">${escapeHtml(state.apiError)}</p>` : ""}`, true)}
    ${panel(`<h2>Preferencias</h2>
      <label class="settings-row">Idioma<select data-setting="language"><option value="es" ${settings.language === "es" ? "selected" : ""}>Español</option><option value="en" ${settings.language === "en" ? "selected" : ""}>English</option></select></label>
      <label class="settings-row">Notificaciones<input type="checkbox" data-setting="notifications_enabled" ${settings.notifications_enabled ? "checked" : ""}></label>
      <label class="settings-row">Efecto CRT<input type="checkbox" data-setting="crt_enabled" ${settings.crt_enabled ? "checked" : ""}></label>
      <label class="settings-control">Volumen · ${Math.round((settings.sound_volume || 0) * 100)}%<input type="range" min="0" max="1" step="0.05" value="${settings.sound_volume ?? 0.7}" data-setting="sound_volume"></label>`)}
    ${panel(`<h2>Cuenta</h2>${navCard("Cuentas vinculadas", "Gestionar proveedores conectados", "profile")}${navCard("Restablecer contraseña", "La administra Keycloak", "recovery")}<button class="text-button" type="button" data-action="privacy">Privacidad y datos</button>`)}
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
    ["Progreso e inventario", "Consulta el avance, las misiones y los objetos sincronizados con el API de LUMEN."],
    ["Códex", "Explora personajes, amenazas y fragmentos narrativos."],
    ["Habilidades y logros", "Revisa tus habilidades y reclama logros completados."],
    ["Acceso seguro", "Autenticación con Keycloak mediante OpenID Connect y PKCE."]
  ];
  return `${header("Acerca del software", "settings")}
    ${panel(`<h2>Ficha técnica</h2>${items.map(([label, value]) => `<p><span class="eyebrow">${label}</span><br><strong>${value}</strong></p>`).join("")}`, true)}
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
    quests: missionsView,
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
  $("#app").innerHTML = (views[state.section] || (token() ? homeView : loginView))();
  const bottomNav = $("#bottomNav");
  const showNav = Boolean(token()) && !PUBLIC_ROUTES.has(state.section);
  bottomNav.hidden = !showNav;
  bottomNav.innerHTML = showNav ? nav.map(item =>
    `<button type="button" class="nav-button ${state.section === item.id ? "active" : ""}" data-nav="${item.id}" aria-label="${item.label}">
      <span class="nav-icon">${item.icon}</span><span>${item.label}</span>
    </button>`
  ).join("") : "";
  document.body.classList.toggle("crt-disabled", !state.settings.crt_enabled);
  if (!["login", "register", "recovery", "lock", "unlock", "splash", "loading"].includes(state.section)) {
    window.scrollTo(0, 0);
  }
}

function navigate(route) {
  let destination = normalizeRoute(route);
  if (!token() && !PUBLIC_ROUTES.has(destination)) destination = "login";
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
    const response = await apiRequest("/me/settings", {
      method: "PUT",
      body: JSON.stringify({ values: state.settings })
    });
    state.settings = { ...state.settings, ...(response.values || {}) };
    toast("Preferencias guardadas");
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
    await apiRequest("/me/mobile/profile", { method: "PUT", body: JSON.stringify({ data: profile }) });
    await loadApiData();
    render();
    toast("Avatar actualizado");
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
    if (state.offlineQueue.length) toast("Inicia sesión para sincronizar con el API");
    return;
  }
  try {
    await loadApiData();
    state.offlineQueue = [];
    localStorage.setItem("lumen_offline_queue", "[]");
    render();
    toast("Datos actualizados desde el API");
  } catch (error) {
    state.apiError = error.message;
    render();
    toast(error.message);
  }
}

document.addEventListener("click", event => {
  const target = event.target;
  const navButton = target.closest("[data-nav]");
  if (navButton) return navigate(navButton.dataset.nav);

  const filter = target.closest("[data-filter]");
  if (filter) { state.filter = filter.dataset.filter; return render(); }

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

  const provider = target.closest("[data-provider]");
  if (provider) return startLogin({ provider: provider.dataset.provider });

  const actionButton = target.closest("[data-action]");
  if (!actionButton) return;
  if (actionButton.dataset.action === "logout") {
    sessionStorage.removeItem("lumen_access_token");
    sessionStorage.removeItem("lumen_access_token_expires_at");
    state.account = null;
    state.apiDataLoaded = false;
    state.apiError = "";
    return navigate("login");
  }
  if (actionButton.dataset.action === "login") return navigate("login");
  if (actionButton.dataset.action === "sync") return syncQueue();
  if (actionButton.dataset.action === "delete-account") {
    return openDetails("Eliminar cuenta", "La API móvil de pruebas no permite eliminar cuentas. Contacta soporte o administra la cuenta desde Keycloak.");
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
  const email = new FormData(form).get("email")?.toString().trim() || "";
  if (form.id === "loginForm") startLogin({ email });
  if (form.id === "registerForm") startLogin({ email, action: "REGISTER" });
  if (form.id === "recoveryForm") startLogin({ email, action: "UPDATE_PASSWORD" });
});

document.addEventListener("change", event => {
  const input = event.target.closest("[data-setting]");
  if (!input) return;
  const key = input.dataset.setting;
  state.settings[key] = input.type === "checkbox" ? input.checked : input.type === "range" ? Number(input.value) : input.value;
  saveSettings();
});

window.addEventListener("hashchange", () => {
  const requested = normalizeRoute(location.hash.slice(1));
  navigate(requested);
});
window.addEventListener("online", () => {
  state.online = true;
  checkApi();
  syncQueue();
});
window.addEventListener("offline", () => {
  state.online = false;
  render();
  toast("Modo offline activado");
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

navigator.serviceWorker?.register("./sw.js");
navigator.serviceWorker?.addEventListener("message", event => {
  if (event.data?.type === "SYNC_OFFLINE_QUEUE") syncQueue();
});

state.section = normalizeRoute(location.hash.slice(1));
if (!token() && !PUBLIC_ROUTES.has(state.section)) state.section = "login";
if (token() && ["login", "register", "splash"].includes(state.section)) state.section = "home";
render();
checkApi();
if (token()) refreshApiData();
