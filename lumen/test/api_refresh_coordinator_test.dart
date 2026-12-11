import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

// Imports relativos a propósito: funcionan sin conocer el nombre del paquete.
// ignore_for_file: avoid_relative_lib_imports
import '../lib/app/api_refresh_coordinator.dart';
import '../lib/app/config/app_config.dart';
import '../lib/features/auth/models/auth_state.dart';
import '../lib/features/auth/models/auth_user.dart';
import '../lib/features/auth/providers/auth_providers.dart';
import '../lib/features/inventory/models/inventory_item.dart';
import '../lib/features/inventory/providers/inventory_providers.dart';
import '../lib/features/player/models/player_progress.dart';
import '../lib/features/player/providers/player_providers.dart';

void main() {
  testWidgets('refresca inventario periódicamente y al volver a primer plano', (
    tester,
  ) async {
    var inventoryFetches = 0;
    var progressFetches = 0;
    final updateTimes = [
      DateTime.utc(2026, 12, 10, 12),
      DateTime.utc(2026, 12, 10, 12, 1),
      DateTime.utc(2026, 12, 10, 12, 2),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(_AuthenticatedAuthController.new),
          inventoryProvider.overrideWith((ref) async {
            inventoryFetches++;
            return const <InventoryItem>[];
          }),
          playerProgressProvider.overrideWith((ref) async {
            final index = progressFetches++;
            return _progressAt(updateTimes[index]);
          }),
        ],
        child: const MaterialApp(
          home: ApiRefreshCoordinator(child: _InventoryWatcher()),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(inventoryFetches, 1);
    expect(progressFetches, 1);

    await tester.pump(AppConfig.apiRefreshInterval);
    await tester.pumpAndSettle();
    expect(inventoryFetches, 2);
    expect(progressFetches, 2);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    await tester.pump(AppConfig.apiRefreshInterval * 2);
    expect(inventoryFetches, 2);
    expect(progressFetches, 2);

    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(inventoryFetches, 3);
    expect(progressFetches, 3);
  });
}

class _AuthenticatedAuthController extends AuthController {
  @override
  AuthState build() => const AuthState.authenticated(
    AuthUser(id: 'player-1', email: 'player@lumen.dev', displayName: 'Player'),
  );
}

class _InventoryWatcher extends ConsumerWidget {
  const _InventoryWatcher();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(inventoryProvider);
    return const SizedBox.shrink();
  }
}

PlayerProgress _progressAt(DateTime timestamp) => PlayerProgress(
  actName: 'Acto I',
  actProgress: 0,
  overallCompletion: 0,
  lastSession: timestamp,
  zonesUnlocked: 0,
  zonesTotal: 5,
  activeQuests: 0,
  codexUnlocked: 0,
  codexTotal: 12,
  achievementsUnlocked: 0,
  achievementsTotal: 24,
);
