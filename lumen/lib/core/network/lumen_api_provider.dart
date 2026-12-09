import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import '../../app/config/app_config.dart';
import 'lumen_api_client.dart';

final lumenApiClientProvider = Provider<LumenApiClient>((ref) {
  final client = LumenApiClient(
    baseUrl: AppConfig.apiBaseUrl,
    httpClient: http.Client(),
  );
  ref.onDispose(client.close);
  return client;
});
