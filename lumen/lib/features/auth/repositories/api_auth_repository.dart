import 'dart:convert';

import 'package:http/http.dart' as http;

import '../../../core/auth/api_session_store.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/network/lumen_api_client.dart';
import '../../../core/network/lumen_api_models.dart';
import '../models/auth_user.dart';
import '../models/sso_provider.dart';
import 'auth_repository.dart';

class ApiAuthRepository implements AuthRepository {
  ApiAuthRepository(this._api, this._sessionStore);

  final LumenApiClient _api;
  final ApiSessionStore _sessionStore;

  @override
  Future<AuthUser?> restoreSession() async {
    final token = await _sessionStore.accessToken(_api);
    if (token == null) return null;
    try {
      return _mapAccount(await _api.getAuthMe(token: token));
    } on LumenApiException catch (error) {
      if (error.statusCode == 401) {
        await _sessionStore.clear();
        return null;
      }
      throw _failure(error);
    } on http.ClientException {
      throw const NetworkFailure();
    }
  }

  @override
  Future<AuthUser> login({
    required String email,
    required String password,
  }) async {
    try {
      final session = await _api.login(email: email.trim(), password: password);
      await _sessionStore.save(session);
      return _mapSession(session);
    } on LumenApiException catch (error) {
      throw _failure(error);
    } on http.ClientException {
      throw const NetworkFailure();
    }
  }

  @override
  Future<AuthUser> register({
    required String username,
    required String email,
    required String password,
  }) async {
    try {
      final session = await _api.register(
        username: username.trim(),
        email: email.trim(),
        password: password,
      );
      await _sessionStore.save(session);
      return _mapSession(session);
    } on LumenApiException catch (error) {
      throw _failure(error);
    } on http.ClientException {
      throw const NetworkFailure();
    }
  }

  @override
  Future<void> logout() async {
    final refreshToken = await _sessionStore.refreshToken();
    try {
      if (refreshToken != null) await _api.logout(refreshToken: refreshToken);
    } finally {
      await _sessionStore.clear();
    }
  }

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    try {
      final token = await _requireAccessToken();
      await _api.changePassword(
        token: token,
        currentPassword: currentPassword,
        newPassword: newPassword,
      );
    } on LumenApiException catch (error) {
      if (error.statusCode == 401) {
        if (await _sessionStore.refreshToken() == null) {
          throw const UnknownFailure(
            'La sesión expiró. Inicia sesión de nuevo antes de cambiar la contraseña.',
          );
        }
        throw const InvalidCurrentPasswordFailure();
      }
      throw _failure(error);
    } on http.ClientException {
      throw const NetworkFailure();
    }
  }

  @override
  Future<AuthUser> loginWithProvider(SsoProvider provider) => Future.error(
    const UnknownFailure('El acceso social no está habilitado.'),
  );

  @override
  Future<void> deleteAccount() => Future.error(
    const UnknownFailure(
      'La eliminación de cuentas requiere asistencia del administrador.',
    ),
  );

  @override
  Future<void> requestPasswordReset(String email) => Future.error(
    const UnknownFailure(
      'El restablecimiento por correo requiere configurar el servicio SMTP.',
    ),
  );

  @override
  Future<void> verifyResetCode({
    required String email,
    required String code,
  }) => Future.error(
    const UnknownFailure(
      'El restablecimiento por código requiere configurar el servicio SMTP.',
    ),
  );

  @override
  Future<void> resetPassword({
    required String email,
    required String code,
    required String newPassword,
  }) => Future.error(
    const UnknownFailure(
      'El restablecimiento por correo requiere configurar el servicio SMTP.',
    ),
  );

  @override
  Future<void> requestUnlockCode() => Future.error(
    const UnknownFailure(
      'El desbloqueo por correo requiere configurar el servicio SMTP.',
    ),
  );

  @override
  Future<void> unlockAccount(String code) => Future.error(
    const UnknownFailure(
      'El desbloqueo por correo requiere configurar el servicio SMTP.',
    ),
  );

  Future<String> _requireAccessToken() async {
    final token = await _sessionStore.accessToken(_api);
    if (token == null) {
      throw const UnknownFailure('Inicia sesión para continuar.');
    }
    return token;
  }

  AuthUser _mapSession(JsonMap session) {
    final user = session['user'];
    if (user is! Map) {
      throw const FormatException('La API devolvió una cuenta incompleta.');
    }
    return _mapAccount(ApiAccount.fromJson(Map<String, dynamic>.from(user)));
  }

  AuthUser _mapAccount(ApiAccount account) => AuthUser(
    id: account.sub,
    email: account.email ?? '',
    displayName: account.username ?? account.email ?? account.sub,
  );

  AppFailure _failure(LumenApiException error) {
    if (error.statusCode == 409) return const EmailInUseFailure();
    var message = error.message;
    try {
      final response = jsonDecode(message);
      if (response is Map<String, dynamic> && response['detail'] is String) {
        message = response['detail'] as String;
      }
    } on FormatException {
      // Preserve the server response if it is not JSON.
    }
    return UnknownFailure(
      message.isEmpty ? 'Error del API (${error.statusCode}).' : message,
    );
  }
}
