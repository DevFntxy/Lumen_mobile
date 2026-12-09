import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_repository_providers.dart';
import '../../auth/providers/auth_providers.dart';
import '../models/app_settings.dart';
import '../repositories/settings_repository.dart';

final settingsRepositoryProvider = Provider<SettingsRepository>(
  (ref) => ref.watch(apiSettingsRepositoryProvider),
);

final settingsControllerProvider =
    NotifierProvider<SettingsController, AppSettings>(SettingsController.new);

class SettingsController extends Notifier<AppSettings> {
  AppSettings _saved = AppSettings.defaults();
  bool _loaded = false;
  Future<void>? _loadFuture;

  SettingsRepository get _repository => ref.read(settingsRepositoryProvider);

  @override
  AppSettings build() {
    ref.watch(authControllerProvider.select((state) => state.user?.id));
    _saved = AppSettings.defaults();
    _loaded = false;
    _loadFuture = null;
    return _saved;
  }

  Future<void> load() {
    if (_loaded) return Future<void>.value();
    return _loadFuture ??= _loadFromApi();
  }

  Future<void> _loadFromApi() async {
    try {
      final settings = await _repository.load();
      state = settings;
      _saved = settings;
      _loaded = true;
    } finally {
      _loadFuture = null;
    }
  }

  Future<void> updateAndSave(AppSettings Function(AppSettings) update) async {
    await load();
    final previous = state;
    state = update(previous);
    try {
      await _repository.save(state);
      _saved = state;
    } catch (_) {
      state = previous;
      rethrow;
    }
  }

  void previewVolume(double volume) {
    state = state.copyWith(soundVolume: volume);
  }

  Future<void> saveVolume() async {
    await load();
    final previous = _saved;
    try {
      await _repository.save(state);
      _saved = state;
    } catch (_) {
      state = previous;
      rethrow;
    }
  }
}
