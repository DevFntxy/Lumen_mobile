import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

// ignore_for_file: avoid_relative_lib_imports
import '../lib/core/network/lumen_api_client.dart';
import '../lib/core/network/lumen_api_models.dart';

void main() {
  test(
    'createSave sends the DEV bearer token and parses the save response',
    () async {
      late http.Request received;
      final client = LumenApiClient(
        baseUrl: 'https://api.example.test/v1/',
        httpClient: MockClient((request) async {
          received = request;
          return http.Response(
            jsonEncode({
              'id': 42,
              'version': 1,
              'updated_at': '2026-01-01T00:00:00+00:00',
              'data': {
                'scene': 'Interior_Fabrica',
                'checkpoint_id': 'Spawn_Inicial',
                'chapter': 'acto1_inicio',
              },
            }),
            201,
          );
        }),
      );
      addTearDown(client.close);

      final save = await client.createSave(token: 'player-1');

      expect(received.url.path, '/v1/me/saves');
      expect(received.headers['Authorization'], 'Bearer player-1');
      expect(save.id, 42);
      expect(save.data.scene, 'Interior_Fabrica');
      expect(save.data.level, 1);
      expect(save.data.inventory, isEmpty);
    },
  );

  test(
    'updateSave sends the optimistic version and game save fields',
    () async {
      late Map<String, dynamic> body;
      final client = LumenApiClient(
        baseUrl: 'https://api.example.test',
        httpClient: MockClient((request) async {
          body = jsonDecode(request.body) as Map<String, dynamic>;
          return http.Response(
            jsonEncode({
              'id': 7,
              'version': 4,
              'updated_at': '2026-01-01T00:00:00+00:00',
              'data': body['data'],
            }),
            200,
          );
        }),
      );
      addTearDown(client.close);

      final saveData = GameSaveData(
        scene: 'Fabrica_Interior',
        checkpointId: 'checkpoint-2',
        chapter: 'acto1',
        inventory: const [InventoryEntry(itemId: 'bateria', qty: 2, slot: 1)],
        minigames: const [MinigameState(id: 'terminal', locked: true)],
      );

      final updated = await client.updateSave(
        token: 'player-1',
        saveId: 7,
        version: 3,
        data: saveData,
      );

      expect(body['version'], 3);
      expect(body['data']['checkpoint_id'], 'checkpoint-2');
      expect(body['data']['inventory'], [
        {'item_id': 'bateria', 'qty': 2, 'slot': 1},
      ]);
      expect(body['data']['minigames'], [
        {'id': 'terminal', 'locked': true},
      ]);
      expect(updated.version, 4);
    },
  );

  test('HTTP errors preserve the server status and response body', () async {
    final client = LumenApiClient(
      baseUrl: 'https://api.example.test',
      httpClient: MockClient(
        (_) async => http.Response('conflicto de versión', 409),
      ),
    );
    addTearDown(client.close);

    await expectLater(
      client.getSave(token: 'player-1', saveId: 5),
      throwsA(
        isA<LumenApiException>()
            .having((error) => error.statusCode, 'statusCode', 409)
            .having(
              (error) => error.message,
              'message',
              'conflicto de versión',
            ),
      ),
    );
  });

  test(
    'mobile feature and leaderboard use their API response contracts',
    () async {
      final requests = <http.Request>[];
      final client = LumenApiClient(
        baseUrl: 'https://api.example.test',
        httpClient: MockClient((request) async {
          requests.add(request);
          if (request.url.path == '/me/mobile/quests') {
            return http.Response(
              jsonEncode({
                'version': 3,
                'data': {
                  'entries': [
                    {'id': 'quest-1', 'progress': 2},
                  ],
                },
                'updated_at': '2026-01-01T00:00:00+00:00',
              }),
              200,
            );
          }
          return http.Response(
            jsonEncode({'entries': [], 'player_rank': 1, 'player_score': 125}),
            200,
          );
        }),
      );
      addTearDown(client.close);

      final quests = await client.getMobileFeature(
        token: 'access-token',
        feature: 'quests',
      );
      final leaderboard = await client.getLeaderboard(
        token: 'access-token',
        scope: 'weekly',
      );

      expect(quests['entries'].single['progress'], 2);
      expect(requests[0].headers['Authorization'], 'Bearer access-token');
      expect(requests[1].url.path, '/leaderboard');
      expect(requests[1].url.queryParameters, {'scope': 'weekly'});
      expect(leaderboard['player_score'], 125);
    },
  );
}
