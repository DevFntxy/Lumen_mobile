import 'package:oidc/oidc.dart';

import '../../../core/auth/oidc_user_manager_provider.dart';
import '../../../core/errors/app_failure.dart';
import '../models/auth_user.dart';
import '../models/sso_provider.dart';
import 'auth_repository.dart';

class OidcAuthRepository implements AuthRepository {
  OidcAuthRepository(this._manager);

  final OidcUserManager _manager;

  Future<void> _initialize() => initializeOidcManager(_manager);

  AuthUser _mapUser(OidcUser user) {
    final claims = user.aggregatedClaims;
    return AuthUser(
      id: user.uidRequired,
      email: claims['email'] as String? ?? '',
      displayName:
          claims['preferred_username'] as String? ??
          claims['name'] as String? ??
          user.uidRequired,
    );
  }

  AuthUser? _authUser() {
    final user = _manager.currentUser;
    return user == null ? null : _mapUser(user);
  }

  Future<AuthUser> _authorize({
    String? loginHint,
    Map<String, dynamic>? extraParameters,
  }) async {
    try {
      await _initialize();
      final user = await _manager.loginAuthorizationCodeFlow(
        loginHint: loginHint,
        extraParameters: extraParameters,
      );
      if (user == null) {
        throw const UnknownFailure('Se canceló el inicio de sesión.');
      }
      return _mapUser(user);
    } on OidcException catch (error) {
      throw UnknownFailure('Keycloak no pudo completar el acceso: $error');
    }
  }

  @override
  Future<AuthUser?> restoreSession() async {
    await _initialize();
    return _authUser();
  }

  @override
  Future<AuthUser> login({required String email, required String password}) =>
      _authorize(loginHint: email.trim());

  @override
  Future<AuthUser> loginWithProvider(SsoProvider provider) =>
      _authorize(extraParameters: {'kc_idp_hint': provider.name});

  @override
  Future<AuthUser> register({
    required String username,
    required String email,
    required String password,
  }) => _authorize(loginHint: email.trim());

  @override
  Future<void> logout() async {
    try {
      await _initialize();
      await _manager.logout();
    } on OidcException catch (error) {
      throw UnknownFailure('No se pudo cerrar la sesión de Keycloak: $error');
    }
  }

  @override
  Future<void> deleteAccount() => Future.error(
    const UnknownFailure(
      'La eliminación de cuentas requiere habilitar el endpoint administrativo '
      'de Keycloak en el servidor.',
    ),
  );

  @override
  Future<void> requestPasswordReset(String email) => Future.error(
    const UnknownFailure(
      'Usa “¿Olvidaste tu contraseña?” en la pantalla de Keycloak. '
      'El realm debe tener habilitada la recuperación y el correo saliente.',
    ),
  );

  @override
  Future<void> verifyResetCode({required String email, required String code}) =>
      Future.error(
        const UnknownFailure(
          'Los códigos de recuperación se verifican directamente en Keycloak.',
        ),
      );

  @override
  Future<void> resetPassword({
    required String email,
    required String code,
    required String newPassword,
  }) => Future.error(
    const UnknownFailure(
      'Restablece la contraseña en el formulario seguro de Keycloak.',
    ),
  );

  @override
  Future<void> requestUnlockCode() => Future.error(
    const UnknownFailure(
      'El desbloqueo de cuenta debe gestionarse mediante las políticas de '
      'Keycloak o con soporte.',
    ),
  );

  @override
  Future<void> unlockAccount(String code) => Future.error(
    const UnknownFailure(
      'Los códigos de desbloqueo locales no están disponibles con Keycloak.',
    ),
  );

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) => Future.error(
    const UnknownFailure('Cambia la contraseña desde la cuenta de Keycloak.'),
  );
}
