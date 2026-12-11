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
import '../providers/auth_providers.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _usernameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  bool _busy = false;
  bool _statusIsError = false;
  String _status = 'Crea una cuenta para jugar y sincronizar tu progreso.';

  @override
  void dispose() {
    _usernameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _register() {
    if (!(_formKey.currentState?.validate() ?? false)) {
      return Future<void>.value();
    }
    return _run(
      () => ref
          .read(authControllerProvider.notifier)
          .register(
            username: _usernameController.text.trim(),
            email: _emailController.text.trim(),
            password: _passwordController.text,
          ),
    );
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _status = 'Creando tu cuenta LUMEN...';
      _statusIsError = false;
    });
    try {
      await action();
    } on AppFailure catch (failure) {
      _showStatus(failure.message, error: true);
    } catch (_) {
      _showStatus('No se pudo crear la cuenta.', error: true);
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
                  'La cuenta se comparte entre el juego, la PWA y la app mobile.',
                  style: AppTextStyles.body.copyWith(
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Nombre de operador',
                  controller: _usernameController,
                  enabled: !_busy,
                  textInputAction: TextInputAction.next,
                  validator: (value) => value == null || value.trim().length < 2
                      ? 'Escribe al menos 2 caracteres.'
                      : null,
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Correo electrónico',
                  controller: _emailController,
                  enabled: !_busy,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.next,
                  validator: Validators.email,
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Contraseña',
                  controller: _passwordController,
                  enabled: !_busy,
                  obscure: true,
                  textInputAction: TextInputAction.next,
                  validator: Validators.password,
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Confirmar contraseña',
                  controller: _confirmPasswordController,
                  enabled: !_busy,
                  obscure: true,
                  textInputAction: TextInputAction.done,
                  validator: (value) => Validators.confirmPassword(
                    value,
                    _passwordController.text,
                  ),
                  onFieldSubmitted: (_) => _register(),
                ),
                const SizedBox(height: 16),
                PixelButton(
                  label: 'Crear cuenta',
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
        StatusConsole(message: _status, isError: _statusIsError),
      ],
    ),
  );
}
