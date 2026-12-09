/// Configuración global. Todo lo que cambie entre desarrollo y producción
/// (o entre mock y backend real) vive aquí.
abstract final class AppConfig {
  static const String appName = 'LUMEN';
  static const String version = '0.1.0';

  /// Efecto de líneas de escaneo sobre toda la app.
  static const bool crtEffect = true;

  /// Intentos de login fallidos antes de bloquear la cuenta (SCR-19).
  static const int maxLoginAttempts = 5;

  /// Latencia artificial de los repositorios mock.
  static const Duration mockLatency = Duration(milliseconds: 700);

  /// Correo de soporte técnico. Valor provisional.
  static const String supportEmail = 'soporte@lumen.dev';

  /// Sobrescribible por entorno para emulador, dispositivo o despliegue.
  static const String apiBaseUrl = String.fromEnvironment(
    'LUMEN_API_BASE_URL',
    defaultValue: 'http://172.26.62.55:8000',
  );

  static const String oidcIssuer = String.fromEnvironment(
    'LUMEN_OIDC_ISSUER',
    defaultValue: 'http://172.26.62.55:8080/realms/lumen',
  );
  static const String oidcClientId = String.fromEnvironment(
    'LUMEN_OIDC_CLIENT_ID',
    defaultValue: 'lumen-mobile',
  );
  static const String oidcRedirectUri = String.fromEnvironment(
    'LUMEN_OIDC_REDIRECT_URI',
    defaultValue: 'com.example.lumen:/oauth2redirect',
  );
  static const String oidcWebRedirectUri = String.fromEnvironment(
    'LUMEN_OIDC_WEB_REDIRECT_URI',
  );
}
