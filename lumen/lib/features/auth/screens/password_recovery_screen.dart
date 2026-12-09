import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router/routes.dart';
import '../../../app/theme/app_colors.dart';
import '../../../app/theme/app_text_styles.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/pixel_button.dart';
import '../../../core/widgets/pixel_link.dart';
import '../../../core/widgets/pixel_panel.dart';
import '../../../core/widgets/pixel_text_field.dart';
import '../../../core/widgets/screen_scaffold.dart';
import '../../../core/widgets/status_console.dart';
import '../../../core/utils/async_form_mixin.dart';
import '../providers/auth_providers.dart';

class PasswordRecoveryScreen extends ConsumerStatefulWidget {
  const PasswordRecoveryScreen({super.key});

  @override
  ConsumerState<PasswordRecoveryScreen> createState() =>
      _PasswordRecoveryScreenState();
}

class _PasswordRecoveryScreenState extends ConsumerState<PasswordRecoveryScreen>
    with AsyncFormMixin<PasswordRecoveryScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();

  @override
  void initState() {
    super.initState();
    status =
        'La recuperación se realiza en Keycloak. Debe estar habilitada en el '
        'realm junto con el correo saliente (SMTP).';
  }

  @override
  void dispose() {
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _continueInKeycloak() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final success = await runGuarded(
      () => ref
          .read(authControllerProvider.notifier)
          .login(email: _emailController.text.trim(), password: ''),
      progress: 'Abriendo la página segura de Keycloak...',
    );
    if (success && mounted) context.go(AppRoutes.loading);
  }

  @override
  Widget build(BuildContext context) => ScreenScaffold(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Recuperar contraseña',
          textAlign: TextAlign.center,
          style: AppTextStyles.title,
        ),
        const SizedBox(height: 24),
        PixelPanel(
          title: 'Recuperación segura',
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'En la pantalla de Keycloak selecciona “¿Olvidaste tu '
                  'contraseña?” y sigue el enlace enviado a tu correo.',
                  style: AppTextStyles.body.copyWith(
                    color: AppColors.textSecondary,
                  ),
                ),
                const SizedBox(height: 16),
                PixelTextField(
                  label: 'Correo electrónico',
                  controller: _emailController,
                  enabled: !busy,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.done,
                  validator: Validators.email,
                  onFieldSubmitted: (_) => _continueInKeycloak(),
                ),
                const SizedBox(height: 16),
                PixelButton(
                  label: 'Continuar con Keycloak',
                  isLoading: busy,
                  onPressed: busy ? null : _continueInKeycloak,
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 24),
        StatusConsole(message: status, isError: statusIsError),
        const SizedBox(height: 8),
        Center(
          child: PixelLink(
            label: 'Volver al inicio de sesión',
            onPressed: busy ? null : () => context.go(AppRoutes.login),
          ),
        ),
      ],
    ),
  );
}
