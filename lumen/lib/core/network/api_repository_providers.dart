import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/achievements/repositories/achievement_repository.dart';
import '../../features/codex/repositories/codex_repository.dart';
import '../../features/codex/repositories/threat_repository.dart';
import '../../features/inventory/repositories/inventory_repository.dart';
import '../../features/leaderboard/repositories/leaderboard_repository.dart';
import '../../features/memories/repositories/memory_repository.dart';
import '../../features/missions/repositories/quest_repository.dart';
import '../../features/player/repositories/player_repository.dart';
import '../../features/settings/repositories/settings_repository.dart';
import '../../features/skills/repositories/skills_repository.dart';
import '../../features/auth/repositories/api_auth_repository.dart';
import '../../features/auth/repositories/auth_repository.dart';
import '../auth/api_session_store.dart';
import 'api_game_repository.dart';
import 'lumen_api_provider.dart';

final apiSessionStoreProvider = Provider<ApiSessionStore>(
  (ref) => ApiSessionStore(),
);

final apiAuthRepositoryProvider = Provider<AuthRepository>(
  (ref) => ApiAuthRepository(
    ref.watch(lumenApiClientProvider),
    ref.watch(apiSessionStoreProvider),
  ),
);

final apiGameRepositoryProvider = Provider<ApiGameRepository>((ref) {
  return ApiGameRepository(
    ref.watch(lumenApiClientProvider),
    ref.watch(apiSessionStoreProvider),
  );
});

final apiAchievementRepositoryProvider = Provider<AchievementRepository>(
  (ref) => ApiAchievementRepository(ref.watch(apiGameRepositoryProvider)),
);
final apiCodexRepositoryProvider = Provider<CodexRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiThreatRepositoryProvider = Provider<ThreatRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiInventoryRepositoryProvider = Provider<InventoryRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiLeaderboardRepositoryProvider = Provider<LeaderboardRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiMemoryRepositoryProvider = Provider<MemoryRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiQuestRepositoryProvider = Provider<QuestRepository>(
  (ref) => ApiQuestRepository(ref.watch(apiGameRepositoryProvider)),
);
final apiPlayerRepositoryProvider = Provider<PlayerRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiSettingsRepositoryProvider = Provider<SettingsRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
final apiSkillsRepositoryProvider = Provider<SkillsRepository>(
  (ref) => ref.watch(apiGameRepositoryProvider),
);
