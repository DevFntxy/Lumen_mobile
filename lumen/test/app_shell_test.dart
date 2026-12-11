import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

// Imports relativos a propósito: funcionan sin conocer el nombre del paquete.
// ignore_for_file: avoid_relative_lib_imports
import '../lib/app/router/routes.dart';
import '../lib/app/shell/app_shell.dart';

void main() {
  testWidgets('la pestaña Logros abre la ruta de logros', (tester) async {
    final router = GoRouter(
      initialLocation: AppRoutes.home,
      routes: [
        ShellRoute(
          builder: (context, state, child) =>
              AppShell(location: state.matchedLocation, child: child),
          routes: [
            GoRoute(
              path: AppRoutes.home,
              builder: (context, state) =>
                  const Scaffold(body: Text('Inicio móvil')),
            ),
            GoRoute(
              path: AppRoutes.achievements,
              builder: (context, state) =>
                  const Scaffold(body: Text('Pantalla de logros')),
            ),
          ],
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(MaterialApp.router(routerConfig: router));
    await tester.pumpAndSettle();

    expect(find.text('Inicio móvil'), findsOneWidget);
    expect(find.text('Logros'), findsOneWidget);
    expect(find.text('Misiones'), findsNothing);

    await tester.tap(find.text('Logros'));
    await tester.pumpAndSettle();

    expect(find.text('Pantalla de logros'), findsOneWidget);
  });
}
