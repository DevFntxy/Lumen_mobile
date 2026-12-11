import 'package:http/http.dart' as http;

import '../../features/achievements/models/achievement_collection.dart';
import '../../features/achievements/repositories/achievement_repository.dart';
import '../../features/codex/models/codex_entry.dart';
import '../../features/codex/models/threat_entry.dart';
import '../../features/codex/repositories/codex_repository.dart';
import '../../features/codex/repositories/threat_repository.dart';
import '../../features/inventory/models/inventory_item.dart';
import '../../features/inventory/repositories/inventory_repository.dart';
import '../../features/leaderboard/models/leaderboard_entry.dart';
import '../../features/leaderboard/repositories/leaderboard_repository.dart';
import '../../features/memories/models/memory_fragment.dart';
import '../../features/memories/repositories/memory_repository.dart';
import '../../features/missions/models/quest.dart';
import '../../features/missions/repositories/quest_repository.dart';
import '../../features/player/models/player_profile.dart';
import '../../features/player/models/player_progress.dart';
import '../../features/player/repositories/player_repository.dart';
import '../../features/settings/models/app_settings.dart';
import '../../features/settings/repositories/settings_repository.dart';
import '../../features/skills/models/skill_tree.dart';
import '../../features/skills/repositories/skills_repository.dart';
import '../auth/api_session_store.dart';
import '../errors/app_failure.dart';
import 'lumen_api_client.dart';
import 'lumen_api_models.dart';

class ApiGameRepository
    implements
        CodexRepository,
        ThreatRepository,
        InventoryRepository,
        LeaderboardRepository,
        MemoryRepository,
        PlayerRepository,
        SettingsRepository,
        SkillsRepository {
  ApiGameRepository(this._api, this._sessionStore);

  final LumenApiClient _api;
  final ApiSessionStore _sessionStore;

  Future<String> get _token async =>
      await _sessionStore.accessToken(_api) ??
      (throw const UnknownFailure('Inicia sesión para consultar tus datos.'));

  Future<JsonMap> _feature(String feature) async => _apiRequest(
    (token) => _api.getMobileFeature(token: token, feature: feature),
  );

  Future<T> _apiRequest<T>(Future<T> Function(String token) request) async {
    try {
      return await request(await _token);
    } on LumenApiException catch (error) {
      final detail = error.message.trim();
      final message = error.statusCode == 401
          ? 'La sesión ya no es válida. Inicia sesión de nuevo.'
          : 'Error del API (${error.statusCode})'
                '${detail.isEmpty ? '.' : ': $detail'}';
      throw UnknownFailure(message);
    } on http.ClientException {
      throw const NetworkFailure();
    }
  }

  static List<JsonMap> _entries(JsonMap data) =>
      (data['entries'] as List? ?? const [])
          .map((entry) => Map<String, dynamic>.from(entry as Map))
          .toList();

  static int _int(Object? value, [int fallback = 0]) =>
      value is num ? value.toInt() : fallback;

  Future<AchievementCollection> fetchAchievements({
    required String userId,
  }) async => _achievementCollection(await _feature('achievements'));

  Future<AchievementCollection> claimAchievementReward({
    required String userId,
    required String achievementId,
  }) async {
    final result = await _apiRequest(
      (token) => _api.claimReward(
        token: token,
        feature: 'achievements',
        entryId: achievementId,
      ),
    );
    return _achievementCollection(
      Map<String, dynamic>.from(result['data'] as Map),
    );
  }

  AchievementCollection _achievementCollection(JsonMap data) {
    final entries = _entries(data)
        .map(
          (entry) => AchievementEntry(
            id: entry['id'] as String,
            name: entry['name'] as String,
            description: entry['description'] as String? ?? '',
            progress: _int(entry['progress']),
            target: _int(entry['target']),
            reward: entry['reward'] as String? ?? '',
            completedAt: entry['completed_at'] == null
                ? null
                : DateTime.parse(entry['completed_at'] as String),
            rewardClaimed: entry['reward_claimed'] as bool? ?? false,
          ),
        )
        .toList();
    return AchievementCollection(
      unlockedTotal: entries.where((entry) => entry.isComplete).length,
      total: _int(data['total'], entries.length),
      entries: entries,
    );
  }

  @override
  Future<List<CodexEntry>> fetchCharacters({required String userId}) async =>
      _entries(await _feature('codex'))
          .map(
            (entry) => CodexEntry(
              id: entry['id'] as String,
              name: entry['name'] as String,
              description: entry['description'] as String? ?? '',
              isUnlocked: entry['is_unlocked'] as bool? ?? false,
              avatarId: entry['avatar_id'] as String?,
            ),
          )
          .toList();

  @override
  Future<List<ThreatEntry>> fetchThreats({required String userId}) async =>
      _entries(await _feature('threats'))
          .map(
            (entry) => ThreatEntry(
              id: entry['id'] as String,
              name: entry['name'] as String,
              description: entry['description'] as String? ?? '',
              kind: entry['kind'] == 'boss'
                  ? ThreatKind.boss
                  : ThreatKind.enemy,
              avatarId: entry['avatar_id'] as String? ?? 'm4',
              isIdentified: entry['is_identified'] as bool? ?? false,
              weakness: entry['weakness'] as String?,
            ),
          )
          .toList();

  @override
  Future<List<InventoryItem>> fetchItems({required String userId}) async =>
      (await _apiRequest((token) => _api.getInventory(token: token)))
          .map(
            (item) => InventoryItem(
              id: item['id'] as String,
              name: item['name'] as String,
              type: ItemType.values.firstWhere(
                (type) => type.name == item['type'],
                orElse: () => ItemType.component,
              ),
              description: item['description'] as String? ?? '',
              quantity: _int(item['quantity']),
              capacity: item['capacity'] as int?,
              stats: (item['stats'] as List? ?? const [])
                  .map(
                    (stat) => ItemStat(
                      (stat as Map)['label'] as String,
                      stat['value'] as String,
                    ),
                  )
                  .toList(),
            ),
          )
          .toList();

  @override
  Future<LeaderboardSnapshot> fetchLeaderboard({
    required String userId,
    required LeaderboardScope scope,
  }) async {
    final response = await _apiRequest(
      (token) => _api.getLeaderboard(token: token, scope: scope.name),
    );
    final entries = (response['entries'] as List? ?? const [])
        .map((entry) => Map<String, dynamic>.from(entry as Map))
        .map(
          (entry) => LeaderboardEntry(
            rank: _int(entry['rank']),
            name: entry['name'] as String,
            score: _int(entry['score']),
            avatarId: entry['avatar_id'] as String? ?? 'm4',
          ),
        )
        .toList();
    return LeaderboardSnapshot(
      entries: entries,
      playerRank: _int(response['player_rank']),
      playerScore: _int(response['player_score']),
    );
  }

  @override
  Future<List<MemoryFragment>> fetchFragments({required String userId}) async =>
      _entries(await _feature('memories'))
          .map(
            (entry) => MemoryFragment(
              id: entry['id'] as String,
              title: entry['title'] as String,
              sector: MemorySector.values.firstWhere(
                (sector) => sector.name == entry['sector'],
                orElse: () => MemorySector.foundry,
              ),
              summary: entry['summary'] as String? ?? '',
              transcript: entry['transcript'] as String? ?? '',
              isUnlocked: entry['is_unlocked'] as bool? ?? false,
            ),
          )
          .toList();

  Future<List<Quest>> fetchQuests({required String userId}) async =>
      _entries(await _feature('quests'))
          .map(
            (entry) => Quest(
              id: entry['id'] as String,
              title: entry['title'] as String,
              progress: _int(entry['progress']),
              target: _int(entry['target']),
              location: entry['location'] as String? ?? '',
              reward: entry['reward'] as String? ?? '',
              rewardClaimed: entry['reward_claimed'] as bool? ?? false,
            ),
          )
          .toList();

  Future<void> claimQuestReward({
    required String userId,
    required String questId,
  }) async {
    await _apiRequest(
      (token) =>
          _api.claimReward(token: token, feature: 'quests', entryId: questId),
    );
  }

  @override
  Future<PlayerProgress?> fetchProgress({required String userId}) async {
    final json = await _apiRequest(
      (token) => _api.getPlayerProgress(token: token),
    );
    return PlayerProgress(
      actName: json['act_name'] as String,
      actProgress: (json['act_progress'] as num).toDouble(),
      overallCompletion: (json['overall_completion'] as num).toDouble(),
      lastSession: DateTime.parse(json['last_session'] as String),
      zonesUnlocked: _int(json['zones_unlocked']),
      zonesTotal: _int(json['zones_total']),
      activeQuests: _int(json['active_quests']),
      codexUnlocked: _int(json['codex_unlocked']),
      codexTotal: _int(json['codex_total']),
      achievementsUnlocked: _int(json['achievements_unlocked']),
      achievementsTotal: _int(json['achievements_total']),
      currentScene: json['current_scene'] as String? ?? '',
      checkpointId: json['checkpoint_id'] as String? ?? '',
      level: _int(json['level'], 1),
      experience: _int(json['exp']),
      playtimeSeconds: _int(json['playtime_seconds']),
    );
  }

  @override
  Future<PlayerProfile> fetchProfile({required String userId}) async =>
      _playerProfile(
        await _apiRequest((token) => _api.getAccountProfile(token: token)),
      );

  @override
  Future<PlayerProfile> updateAvatar({
    required String userId,
    required String avatarId,
  }) async {
    return _apiRequest((token) async {
      final profile = await _api.getMobileFeature(
        token: token,
        feature: 'profile',
      );
      await _api.updateMobileFeature(
        token: token,
        feature: 'profile',
        data: {...profile, 'avatar_id': avatarId},
      );
      return _playerProfile(await _api.getAccountProfile(token: token));
    });
  }

  PlayerProfile _playerProfile(JsonMap json) => PlayerProfile(
    avatarId: json['avatar_id'] as String? ?? 'm4',
    accountCreated: DateTime.parse(json['created_at'] as String),
    linkedProviders: const [],
  );

  @override
  Future<AppSettings> load() async {
    final response = await _apiRequest(
      (token) => _api.getSettings(token: token),
    );
    final values = Map<String, dynamic>.from(response['values'] as Map);
    final defaults = AppSettings.defaults();
    return AppSettings(
      languageCode:
          values['language'] as String? ??
          values['language_code'] as String? ??
          defaults.languageCode,
      notificationsEnabled:
          values['notifications_enabled'] as bool? ??
          defaults.notificationsEnabled,
      crtEnabled: values['crt_enabled'] as bool? ?? defaults.crtEnabled,
      soundVolume:
          (values['sound_volume'] as num?)?.toDouble() ?? defaults.soundVolume,
    );
  }

  @override
  Future<void> save(AppSettings settings) async {
    await _apiRequest(
      (token) => _api.updateSettings(
        token: token,
        values: {
          'language': settings.languageCode,
          'language_code': settings.languageCode,
          'notifications_enabled': settings.notificationsEnabled,
          'crt_enabled': settings.crtEnabled,
          'sound_volume': settings.soundVolume,
        },
      ),
    );
  }

  @override
  Future<SkillTree> fetchTree({required String userId}) async =>
      _skillTree(await _feature('skills'));

  @override
  Future<SkillTree> upgrade({
    required String userId,
    required String skillId,
  }) async => _skillTree(
    await _apiRequest(
      (token) => _api.upgradeSkill(token: token, skillId: skillId),
    ),
  );

  @override
  Future<SkillTree> respec({required String userId}) async =>
      _skillTree(await _apiRequest((token) => _api.respecSkills(token: token)));

  SkillTree _skillTree(JsonMap data) => SkillTree(
    points: _int(data['points']),
    skills: SkillTree.definitions,
    levels: Map<String, int>.from(
      (data['levels'] as Map? ?? const {}).map(
        (key, value) => MapEntry(key as String, _int(value)),
      ),
    ),
  );
}

class ApiAchievementRepository implements AchievementRepository {
  ApiAchievementRepository(this._repository);

  final ApiGameRepository _repository;

  @override
  Future<AchievementCollection> fetchAchievements({required String userId}) =>
      _repository.fetchAchievements(userId: userId);

  @override
  Future<AchievementCollection> claimReward({
    required String userId,
    required String achievementId,
  }) => _repository.claimAchievementReward(
    userId: userId,
    achievementId: achievementId,
  );
}

class ApiQuestRepository implements QuestRepository {
  ApiQuestRepository(this._repository);

  final ApiGameRepository _repository;

  @override
  Future<List<Quest>> fetchQuests({required String userId}) =>
      _repository.fetchQuests(userId: userId);

  @override
  Future<void> claimReward({required String userId, required String questId}) =>
      _repository.claimQuestReward(userId: userId, questId: questId);
}
