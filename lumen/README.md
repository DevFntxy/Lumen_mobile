# lumen

A new Flutter project.

## Getting Started

This project is a starting point for a Flutter application.

A few resources to get you started if this is your first Flutter project:

- [Learn Flutter](https://docs.flutter.dev/get-started/learn-flutter)
- [Write your first Flutter app](https://docs.flutter.dev/get-started/codelab)
- [Flutter learning resources](https://docs.flutter.dev/reference/learning-resources)

For help getting started with Flutter development, view the
[online documentation](https://docs.flutter.dev/), which offers tutorials,
samples, guidance on mobile development, and a full API reference.

## API synchronization

When signed in, Flutter checks the shared game save every five seconds while
the app is in the foreground and immediately when it returns to the foreground.
When the server save changes, inventory and other game-backed data are refreshed.
Configure the API host with `--dart-define=LUMEN_API_BASE_URL=http://<host>:8000`.

### Run locally on an Android phone over USB

From PowerShell at the repository root, run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\lumen\run_local_android.ps1
```

The script checks the local API, starts it with Docker Compose if needed,
builds and installs the debug app without clearing its data, and forwards
phone port 8000 to the computer. It keeps checking the USB tunnel and restores
it after the phone reconnects; it also restarts the Compose services if the
API stops responding. Keep the PowerShell window open while using the app and
press `Ctrl+C` to stop supervision. The phone must be USB-authorized, Docker
Desktop and Flutter must be available, and `lumen-api-test\.env` must be
configured if the backend needs to start.
