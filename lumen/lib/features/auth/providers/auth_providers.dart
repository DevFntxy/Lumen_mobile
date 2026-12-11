import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_repository_providers.dart';
import '../models/auth_state.dart';
import '../models/sso_provider.dart';
import '../repositories/auth_repository.dart';

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => ref.watch(apiAuthRepositoryProvider),
);

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

/// Estado de sesión. Los métodos que pueden fallar relanzan el `AppFailure`
/// para que cada pantalla decida cómo mostrarlo.
class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() => const AuthState.unknown();

  AuthRepository get _repository => ref.read(authRepositoryProvider);

  Future<void> restore() async {
    try {
      final user = await _repository.restoreSession();
      state = user == null
          ? const AuthState.unauthenticated()
          : AuthState.authenticated(user);
    } catch (_) {
      state = const AuthState.unauthenticated();
      rethrow;
    }
  }

  Future<void> login({required String email, required String password}) async {
    final user = await _repository.login(email: email, password: password);
    state = AuthState.authenticated(user);
  }

  Future<void> register({
    required String username,
    required String email,
    required String password,
  }) async {
    final user = await _repository.register(
      username: username,
      email: email,
      password: password,
    );
    state = AuthState.authenticated(user);
  }

  Future<void> loginWithProvider(SsoProvider provider) async {
    final user = await _repository.loginWithProvider(provider);
    state = AuthState.authenticated(user);
  }

  Future<void> logout() async {
    try {
      await _repository.logout();
    } finally {
      state = const AuthState.unauthenticated();
    }
  }

  Future<void> deleteAccount() async {
    await _repository.deleteAccount();
    state = const AuthState.unauthenticated();
  }
}
