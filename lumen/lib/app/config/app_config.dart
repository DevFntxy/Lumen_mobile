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

  /// Frecuencia para detectar cambios nuevos en la partida guardada.
  static const Duration apiRefreshInterval = Duration(seconds: 5);

  /// Correo de soporte técnico. Valor provisional.
  static const String supportEmail = 'soporte@lumen.dev';

  /// Sobrescribible por entorno para emulador, dispositivo o despliegue.
  static const String apiBaseUrl = String.fromEnvironment(
    'LUMEN_API_BASE_URL',
    defaultValue: 'http://192.168.1.70:8000',
  );
}
