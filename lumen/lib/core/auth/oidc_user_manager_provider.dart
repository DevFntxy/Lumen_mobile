import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:oidc/oidc.dart';
import 'package:oidc_default_store/oidc_default_store.dart';

import '../../app/config/app_config.dart';
import '../errors/app_failure.dart';

final oidcUserManagerProvider = Provider<OidcUserManager>((ref) {
  final issuer = Uri.parse(AppConfig.oidcIssuer);
  final redirectUri = kIsWeb
      ? AppConfig.oidcWebRedirectUri.isEmpty
            ? Uri.base.resolve('redirect.html')
            : Uri.parse(AppConfig.oidcWebRedirectUri)
      : Uri.parse(AppConfig.oidcRedirectUri);
  final manager = OidcUserManager.lazy(
    discoveryDocumentUri: OidcUtils.getOpenIdConfigWellKnownUri(issuer),
    clientCredentials: OidcClientAuthentication.none(
      clientId: AppConfig.oidcClientId,
    ),
    store: OidcDefaultStore(),
    settings: OidcUserManagerSettings(
      redirectUri: redirectUri,
      postLogoutRedirectUri: redirectUri,
      expectedIssuer: issuer,
      scope: const ['openid', 'profile', 'email'],
    ),
  );
  ref.onDispose(() => unawaited(manager.dispose()));
  return manager;
});

Future<void> initializeOidcManager(OidcUserManager manager) => manager.init();

String requireOidcAccessToken(OidcUserManager manager) {
  final token = manager.currentUser?.token.accessToken;
  if (token == null || token.isEmpty) {
    throw const UnknownFailure(
      'La sesión de Keycloak no contiene un token de acceso válido.',
    );
  }
  return token;
}
