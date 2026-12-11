import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../network/lumen_api_client.dart';
import '../network/lumen_api_models.dart';

class ApiSessionStore {
  ApiSessionStore({FlutterSecureStorage? storage})
    : _storage = storage ?? const FlutterSecureStorage();

  static const _accessTokenKey = 'lumen_access_token';
  static const _refreshTokenKey = 'lumen_refresh_token';
  static const _expiresAtKey = 'lumen_access_token_expires_at';

  final FlutterSecureStorage _storage;
  Future<String?>? _refreshTask;

  Future<void> save(JsonMap session) async {
    final accessToken = session['access_token'] as String?;
    final refreshToken = session['refresh_token'] as String?;
    final expiresIn = session['expires_in'] as int?;
    if (accessToken == null ||
        refreshToken == null ||
        expiresIn == null ||
        expiresIn <= 0) {
      throw const FormatException('La API devolvió una sesión incompleta.');
    }
    final expiresAt = DateTime.now()
        .add(Duration(seconds: expiresIn))
        .millisecondsSinceEpoch;
    await _storage.write(key: _accessTokenKey, value: accessToken);
    await _storage.write(key: _refreshTokenKey, value: refreshToken);
    await _storage.write(key: _expiresAtKey, value: expiresAt.toString());
  }

  Future<String?> accessToken(LumenApiClient api) async {
    final accessToken = await _storage.read(key: _accessTokenKey);
    final expiresAt = int.tryParse(
      await _storage.read(key: _expiresAtKey) ?? '',
    );
    if (accessToken != null &&
        expiresAt != null &&
        expiresAt > DateTime.now().millisecondsSinceEpoch + 30000) {
      return accessToken;
    }

    final pendingRefresh = _refreshTask;
    if (pendingRefresh != null) return pendingRefresh;
    final task = _refresh(api);
    _refreshTask = task;
    try {
      return await task;
    } finally {
      if (identical(_refreshTask, task)) _refreshTask = null;
    }
  }

  Future<String?> _refresh(LumenApiClient api) async {
    final refreshToken = await _storage.read(key: _refreshTokenKey);
    if (refreshToken == null) return null;
    try {
      final session = await api.refreshSession(refreshToken: refreshToken);
      await save(session);
      return session['access_token'] as String;
    } on LumenApiException catch (error) {
      if (error.statusCode == 401) await clear();
      rethrow;
    }
  }

  Future<String?> refreshToken() => _storage.read(key: _refreshTokenKey);

  Future<void> clear() async {
    await _storage.delete(key: _accessTokenKey);
    await _storage.delete(key: _refreshTokenKey);
    await _storage.delete(key: _expiresAtKey);
  }
}
