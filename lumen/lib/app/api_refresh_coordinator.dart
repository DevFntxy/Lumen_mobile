import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../features/achievements/providers/achievement_providers.dart';
import '../features/auth/models/auth_state.dart';
import '../features/auth/providers/auth_providers.dart';
import '../features/codex/providers/codex_providers.dart';
import '../features/codex/providers/threat_providers.dart';
import '../features/inventory/providers/inventory_providers.dart';
import '../features/leaderboard/models/leaderboard_entry.dart';
import '../features/leaderboard/providers/leaderboard_providers.dart';
import '../features/memories/providers/memory_providers.dart';
import '../features/missions/providers/quest_providers.dart';
import '../features/player/providers/player_providers.dart';
import '../features/skills/providers/skills_providers.dart';
import 'config/app_config.dart';

class ApiRefreshCoordinator extends ConsumerStatefulWidget {
  const ApiRefreshCoordinator({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<ApiRefreshCoordinator> createState() =>
      _ApiRefreshCoordinatorState();
}

class _ApiRefreshCoordinatorState extends ConsumerState<ApiRefreshCoordinator>
    with WidgetsBindingObserver {
  late final Timer _refreshTimer;
  bool _isForeground = true;
  DateTime? _lastServerUpdate;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refreshTimer = Timer.periodic(
      AppConfig.apiRefreshInterval,
      (_) => _refreshApiData(),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _isForeground = state == AppLifecycleState.resumed;
    if (_isForeground) _refreshApiData();
  }

  void _refreshApiData() {
    if (!_isForeground ||
        ref.read(authControllerProvider).status != AuthStatus.authenticated) {
      return;
    }

    ref.invalidate(playerProgressProvider);
  }

  void _invalidateGameData() {
    ref.invalidate(inventoryProvider);
    ref.invalidate(achievementsProvider);
    ref.invalidate(codexCharactersProvider);
    ref.invalidate(threatsProvider);
    ref.invalidate(memoryFragmentsProvider);
    ref.invalidate(questsProvider);
    ref.invalidate(skillsControllerProvider);
    for (final scope in LeaderboardScope.values) {
      ref.invalidate(leaderboardProvider(scope));
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _refreshTimer.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(playerProgressProvider, (previous, next) {
      final updatedAt = next.asData?.value?.lastSession;
      if (updatedAt == null) return;

      final previousUpdate = _lastServerUpdate;
      _lastServerUpdate = updatedAt;
      if (previousUpdate != null && previousUpdate != updatedAt) {
        _invalidateGameData();
      }
    });
    return widget.child;
  }
}
