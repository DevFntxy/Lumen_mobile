const localApiUrl = new URL(window.location.href);
localApiUrl.port = "8000";

window.LUMEN_CONFIG = Object.freeze({
  apiBaseUrl: localApiUrl.origin,
  vapidPublicKey: "",
});
