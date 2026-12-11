import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/widgets/scanline_overlay.dart';
import 'config/app_config.dart';
import 'api_refresh_coordinator.dart';
import '../features/settings/providers/settings_providers.dart';
import 'router/app_router.dart';
import 'theme/app_theme.dart';

class LumenApp extends ConsumerWidget {
  const LumenApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    final crtEnabled = ref.watch(
      settingsControllerProvider.select((settings) => settings.crtEnabled),
    );
    return MaterialApp.router(
      title: AppConfig.appName,
      debugShowCheckedModeBanner: false,
      theme: AppTheme.dark,
      routerConfig: router,
      builder: (context, child) => ApiRefreshCoordinator(
        child: ScanlineOverlay(
          enabled: crtEnabled,
          child: child ?? const SizedBox.shrink(),
        ),
      ),
    );
  }
}
