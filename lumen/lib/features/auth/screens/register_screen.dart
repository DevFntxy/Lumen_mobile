import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router/routes.dart';
import '../../../app/theme/app_colors.dart';
import '../../../app/theme/app_text_styles.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/lumen_logo.dart';
import '../../../core/widgets/pixel_button.dart';
import '../../../core/widgets/pixel_link.dart';
import '../../../core/widgets/pixel_panel.dart';
import '../../../core/widgets/pixel_text_field.dart';
import '../../../core/widgets/screen_scaffold.dart';
import '../../../core/widgets/status_console.dart';
import '../models/sso_provider.dart';
import '../providers/auth_providers.dart';
import '../widgets/sso_buttons.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();

  bool _busy = false;
  bool _statusIsError = false;
  String _status =
      'La cuenta se crea en Keycloak; activa “User registration” en el realm.';

  @override
  void dispose() {
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _register() => _run(
    () => ref
        .read(authControllerProvider.notifier)
        .register(
          username: '',
          email: _emailController.text.trim(),
          password: '',
        ),
  );

  Future<void> _registerWith(SsoProvider provider) => _run(
    () => ref.read(authControllerProvider.notifier).loginWithProvider(provider),
  );

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _status = 'Abriendo el registro seguro de Keycloak...';
      _statusIsError = false;
    });
    try {
      await action();
    } on AppFailure catch (failure) {
      _showStatus(failure.message, error: true);
    } catch (_) {
      _showStatus(
        'No se pudo completar el registro con Keycloak.',
        error: true,
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _showStatus(String message, {bool error = false}) {
    if (!mounted) return;
    setState(() {
      _status = message;
      _statusIsError = error;
    });
  }

  @override
  Widget build(BuildContext context) => ScreenScaffold(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Center(child: LumenLogo(fontSize: 52)),
        const SizedBox(height: 6),
        Text(
          'Crear cuenta',
          textAlign: TextAlign.center,
          style: AppTextStyles.heading.copyWith(color: AppColors.textSecondary),
        ),
        const SizedBox(height: 28),
        PixelPanel(
          title: 'Registro seguro',
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Continúa en Keycloak y selecciona “Registrarse”. '
                  'Ahí crearás tu contraseña; la app nunca la recibe.',
                  style: AppTextStyles.body.copyWith(
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Correo electrónico (opcional)',
                  controller: _emailController,
                  enabled: !_busy,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.done,
                  validator: (value) => value == null || value.trim().isEmpty
                      ? null
                      : Validators.email(value),
                  onFieldSubmitted: (_) => _register(),
                ),
                const SizedBox(height: 16),
                PixelButton(
                  label: 'Continuar con Keycloak',
                  isLoading: _busy,
                  onPressed: _busy ? null : _register,
                ),
                const SizedBox(height: 8),
                Center(
                  child: PixelLink(
                    label: '¿Ya tienes cuenta? Inicia sesión',
                    onPressed: _busy ? null : () => context.go(AppRoutes.login),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 24),
        SsoButtons(
          label: 'O regístrate con',
          onSelected: _busy ? null : _registerWith,
        ),
        const SizedBox(height: 24),
        StatusConsole(message: _status, isError: _statusIsError),
      ],
    ),
  );
}
