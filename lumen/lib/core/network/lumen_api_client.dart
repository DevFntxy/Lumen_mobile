import 'dart:convert';

import 'package:http/http.dart' as http;

import 'lumen_api_models.dart';

class LumenApiException implements Exception {
  const LumenApiException({required this.statusCode, required this.message});

  final int statusCode;
  final String message;

  @override
  String toString() => 'LumenApiException($statusCode): $message';
}

class LumenApiClient {
  LumenApiClient({required String baseUrl, http.Client? httpClient})
    : _baseUri = Uri.parse(baseUrl),
      _httpClient = httpClient ?? http.Client();

  final Uri _baseUri;
  final http.Client _httpClient;

  void close() => _httpClient.close();

  Future<bool> health() async {
    final json = await _request('GET', ['health']);
    return json['status'] == 'ok';
  }

  Future<ApiVersion> getVersion() async =>
      ApiVersion.fromJson(await _request('GET', ['version']));

  Future<JsonMap> login({required String email, required String password}) =>
      _request(
        'POST',
        ['auth', 'login'],
        body: {'email': email, 'password': password},
      );

  Future<JsonMap> register({
    required String username,
    required String email,
    required String password,
  }) => _request(
    'POST',
    ['auth', 'register'],
    body: {'username': username, 'email': email, 'password': password},
  );

  Future<JsonMap> refreshSession({required String refreshToken}) => _request(
    'POST',
    ['auth', 'refresh'],
    body: {'refresh_token': refreshToken},
  );

  Future<void> logout({required String refreshToken}) async {
    await _request(
      'POST',
      ['auth', 'logout'],
      body: {'refresh_token': refreshToken},
      allowEmptyResponse: true,
    );
  }

  Future<ApiAccount> getAuthMe({required String token}) async =>
      ApiAccount.fromJson(await _request('GET', ['auth', 'me'], token: token));

  Future<void> changePassword({
    required String token,
    required String currentPassword,
    required String newPassword,
  }) async {
    await _request(
      'PUT',
      ['auth', 'password'],
      token: token,
      body: {'current_password': currentPassword, 'new_password': newPassword},
    );
  }

  Future<ApiAccount> getMe({required String token}) async =>
      ApiAccount.fromJson(await _request('GET', ['me'], token: token));

  Future<List<ApiItem>> getItems({required String token}) async {
    final json = await _requestList('GET', ['items'], token: token);
    return json.map(ApiItem.fromJson).toList();
  }

  Future<List<SaveSummary>> listSaves({required String token}) async {
    final json = await _requestList('GET', ['me', 'saves'], token: token);
    return json.map(SaveSummary.fromJson).toList();
  }

  Future<GameSave> createSave({required String token}) async =>
      GameSave.fromJson(await _request('POST', ['me', 'saves'], token: token));

  Future<GameSave> getSave({
    required String token,
    required int saveId,
  }) async => GameSave.fromJson(
    await _request('GET', ['me', 'saves', '$saveId'], token: token),
  );

  Future<GameSave> updateSave({
    required String token,
    required int saveId,
    required int version,
    required GameSaveData data,
  }) async => GameSave.fromJson(
    await _request(
      'PUT',
      ['me', 'saves', '$saveId'],
      token: token,
      body: {'version': version, 'data': data.toJson()},
    ),
  );

  Future<void> deleteSave({required String token, required int saveId}) async {
    await _request(
      'DELETE',
      ['me', 'saves', '$saveId'],
      token: token,
      allowEmptyResponse: true,
    );
  }

  Future<JsonMap> getSettings({required String token}) async =>
      await _request('GET', ['me', 'settings'], token: token);

  Future<JsonMap> updateSettings({
    required String token,
    required JsonMap values,
  }) async => await _request(
    'PUT',
    ['me', 'settings'],
    token: token,
    body: {'values': values},
  );

  Future<JsonMap> getAccountProfile({required String token}) =>
      _request('GET', ['auth', 'me'], token: token);

  Future<JsonMap> getMobileFeature({
    required String token,
    required String feature,
  }) async =>
      (await _request('GET', ['me', 'mobile', feature], token: token))['data']
          as JsonMap;

  Future<JsonMap> updateMobileFeature({
    required String token,
    required String feature,
    required JsonMap data,
  }) => _request(
    'PUT',
    ['me', 'mobile', feature],
    token: token,
    body: {'data': data},
  );

  Future<List<JsonMap>> getInventory({required String token}) =>
      _requestList('GET', ['me', 'inventory'], token: token);

  Future<JsonMap> updateInventory({
    required String token,
    required List<InventoryEntry> inventory,
  }) => _request(
    'PUT',
    ['me', 'inventory'],
    token: token,
    body: {'inventory': inventory.map((entry) => entry.toJson()).toList()},
  );

  Future<JsonMap> claimReward({
    required String token,
    required String feature,
    required String entryId,
  }) => _request('POST', [
    'me',
    'mobile',
    feature,
    entryId,
    'claim',
  ], token: token);

  Future<JsonMap> upgradeSkill({
    required String token,
    required String skillId,
  }) => _request(
    'POST',
    ['me', 'mobile', 'skills', 'upgrade'],
    token: token,
    body: {'skill_id': skillId},
  );

  Future<JsonMap> respecSkills({required String token}) =>
      _request('POST', ['me', 'mobile', 'skills', 'respec'], token: token);

  Future<JsonMap> getPlayerProgress({required String token}) =>
      _request('GET', ['me', 'progress'], token: token);

  Future<JsonMap> getLeaderboard({
    required String token,
    required String scope,
  }) => _request('GET', ['leaderboard'], token: token, query: {'scope': scope});

  Future<JsonMap> _request(
    String method,
    List<String> path, {
    String? token,
    JsonMap? body,
    Map<String, String>? query,
    bool allowEmptyResponse = false,
  }) async {
    final response = await _send(
      method,
      path,
      token: token,
      body: body,
      query: query,
    );
    if (response.body.isEmpty && allowEmptyResponse) return {};
    final decoded = jsonDecode(response.body);
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException(
        'La respuesta de la API no es un objeto JSON',
      );
    }
    return decoded;
  }

  Future<List<JsonMap>> _requestList(
    String method,
    List<String> path, {
    required String token,
    Map<String, String>? query,
  }) async {
    final response = await _send(method, path, token: token, query: query);
    final decoded = jsonDecode(response.body);
    if (decoded is! List) {
      throw const FormatException(
        'La respuesta de la API no es una lista JSON',
      );
    }
    return decoded
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
  }

  Future<http.Response> _send(
    String method,
    List<String> path, {
    String? token,
    JsonMap? body,
    Map<String, String>? query,
  }) async {
    final request = http.Request(method, _uriFor(path, query: query));
    request.headers['Accept'] = 'application/json';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    if (token != null) {
      if (token.trim().isEmpty) {
        throw ArgumentError.value(token, 'token', 'No puede estar vacío');
      }
      request.headers['Authorization'] = 'Bearer $token';
    }

    final streamedResponse = await _httpClient.send(request);
    final response = await http.Response.fromStream(streamedResponse);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw LumenApiException(
        statusCode: response.statusCode,
        message: response.body,
      );
    }
    return response;
  }

  Uri _uriFor(List<String> segments, {Map<String, String>? query}) =>
      _baseUri.replace(
        pathSegments: [
          ..._baseUri.pathSegments.where((segment) => segment.isNotEmpty),
          ...segments,
        ],
        queryParameters: query,
      );
}
