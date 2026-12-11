import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router/routes.dart';
import '../../../app/theme/app_colors.dart';
import '../../../app/theme/app_text_styles.dart';
import '../../../core/widgets/pixel_link.dart';
import '../../../core/widgets/pixel_panel.dart';
import '../../../core/widgets/screen_scaffold.dart';

class PasswordRecoveryScreen extends StatelessWidget {
  const PasswordRecoveryScreen({super.key});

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
          title: 'Recuperación de cuenta',
          child: Text(
            'La recuperación por correo todavía no está configurada. Contacta '
            'al administrador de LUMEN para restablecer el acceso.',
            style: AppTextStyles.body.copyWith(color: AppColors.textSecondary),
          ),
        ),
        const SizedBox(height: 24),
        Center(
          child: PixelLink(
            label: 'Volver al inicio de sesión',
            onPressed: () => context.go(AppRoutes.login),
          ),
        ),
      ],
    ),
  );
}
