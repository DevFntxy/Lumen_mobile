# LUMEN API

## PostgreSQL local

El API persiste las cuentas, partidas, ajustes e inventario en PostgreSQL.
`extended_api:app` es el entrypoint que valida los tokens OIDC de Keycloak.
`main:app` conserva el endpoint de desarrollo con Bearer de texto plano. El
driver `pg8000` es Python puro y no necesita cargar la DLL de libpq.

Requiere Docker Compose y Python. En PowerShell, desde `lumen-api-test`:

```powershell
$env:POSTGRES_DB = "lumen"
$env:POSTGRES_USER = "postgres"
$env:POSTGRES_PORT = "5433"
$env:POSTGRES_PASSWORD = Read-Host "Contraseña PostgreSQL local (guárdala para reutilizarla)"
docker compose up -d --wait postgres
$env:DATABASE_URL = "postgresql://{0}:{1}@127.0.0.1:{2}/{3}" -f $env:POSTGRES_USER, $env:POSTGRES_PASSWORD, $env:POSTGRES_PORT, $env:POSTGRES_DB
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn extended_api:app --reload --host 0.0.0.0 --port 8000
```

La base conserva sus datos en el volumen `lumen-postgres-data`. Configura
`POSTGRES_PASSWORD` y `DATABASE_URL` en cada terminal donde inicies el API,
reutilizando la misma contraseña y usando solo caracteres URL-safe. No se
incluyen credenciales en el repositorio. La base SQLite `lumen.db`, si existe,
no se modifica ni se importa automáticamente.

Las pruebas unitarias usan una base SQLite temporal explícita y no requieren
PostgreSQL:

```powershell
python -m unittest -v test_extended_api.py
```

El archivo `items.json` se genera en Unity. Colócalo junto a `main.py` para
sincronizar el catálogo de objetos con la base de datos.

### Datos demo

La API crea la cuenta automáticamente al recibir un access token válido. Para
cargar una partida de muestra para esa identidad, usa el claim `sub` del token:

```powershell
python seed_demo.py --sub "<sub-de-keycloak>" --username Diego
```

El seeder agrega perfil y progreso de muestra solo si esa identidad no tiene
partida; no crea usuarios en Keycloak ni reemplaza partidas existentes. Un
`401 Unauthorized` indica que el token falta o no es válido y debe corregirse
antes de consultar `/me`.

## Contrato REST para clientes

La app móvil y la PWA deben iniciar `extended_api:app`. Este entrypoint valida
los access tokens de Keycloak y agrega las rutas para las pantallas del juego.
Ambos entrypoints comparten la persistencia PostgreSQL; `main:app` conserva el
modo DEV original y no debe usarse con los tokens OIDC de la app.

| Método | Ruta | Auth | Uso |
| --- | --- | --- | --- |
| GET | `/health` | No | Estado del servicio |
| GET | `/version` | No | Versiones del API y cliente mínimo |
| GET | `/me` | Bearer | Cuenta asociada al usuario |
| GET | `/items` | Bearer | Catálogo de objetos |
| GET, POST | `/me/saves` | Bearer | Listar partidas / crear una partida |
| GET, PUT, DELETE | `/me/saves/{id}` | Bearer | Leer, actualizar o borrar una partida |
| GET, PUT | `/me/settings` | Bearer | Leer o guardar preferencias |
| GET | `/me/oidc` | Bearer | Perfil asociado al sujeto de Keycloak |
| GET, PUT | `/me/mobile/{feature}` | Bearer | Leer/guardar datos de perfil, logros, codex, amenazas, memorias, misiones y habilidades |
| GET, PUT | `/me/inventory` | Bearer | Leer/guardar inventario del jugador |
| POST | `/me/mobile/{feature}/{entry_id}/claim` | Bearer | Reclamar recompensa de misión o logro |
| POST | `/me/mobile/skills/upgrade` | Bearer | Mejorar habilidad |
| POST | `/me/mobile/skills/respec` | Bearer | Reiniciar habilidades |
| GET | `/me/progress` | Bearer | Resumen del progreso |
| GET | `/leaderboard?scope=global\|friends\|weekly` | Bearer | Clasificación del jugador |

Las rutas protegidas requieren `Authorization: Bearer <access_token>`. El API
valida firma, issuer y el cliente autorizado (`azp`) con las claves públicas de
Keycloak. Se recomienda agregar también el mapper de audiencia `lumen-api` al
cliente; el valor puede cambiarse con `LUMEN_OIDC_AUDIENCE`. Al guardar una
partida, el cliente manda `{ "version": <version_leida>, "data": <estado> }`.
El servidor incrementa la versión y devuelve `409 Conflict` si otra sesión
guardó primero. El inventario solo acepta `item_id` existentes en `/items`.

### Keycloak

Usa el issuer `http://172.26.62.55:8080/realms/lumen` en la red local,
cliente público
`lumen-mobile`, Authorization Code + PKCE (S256), y registra el redirect nativo
`com.example.lumen:/oauth2redirect`. No configures un client secret en Flutter.
El proyecto Unity de escritorio usa OAuth 2.0 Device Authorization Grant;
habilita **OAuth 2.0 Device Authorization Grant** en el cliente `lumen-mobile`
de Keycloak. El juego abre la verificación en el navegador y muestra el código
que se debe aprobar con la misma cuenta.
Para registro habilita **User registration** en el realm; para recuperación,
habilita **Forgot password** y configura SMTP. Los botones Google, Apple y GitHub
requieren Identity Providers con alias `google`, `apple` y `github`.

El HTTP local sirve solo para pruebas. En una instalación de desarrollo en un
dispositivo físico conectado por USB, crea los túneles antes de abrir la app:

```powershell
adb reverse tcp:8000 tcp:8000
adb reverse tcp:8080 tcp:8080
```

Inicia el servidor desde `lumen-api-test` después de configurar `DATABASE_URL`.
La cuenta y la eliminación administrativa de usuarios no se exponen en la API
móvil; borrar un usuario de Keycloak requiere un servicio de administración
del lado servidor.

### Flutter

La app tiene un cliente compartido en `lumen/lib/core/network`. Sobrescribe la
URL sin cambiar el código:

```powershell
flutter run `
  --dart-define=LUMEN_API_BASE_URL=http://172.26.62.55:8000 `
  --dart-define=LUMEN_OIDC_ISSUER=http://172.26.62.55:8080/realms/lumen `
  --dart-define=LUMEN_OIDC_CLIENT_ID=lumen-mobile `
  --dart-define=LUMEN_OIDC_REDIRECT_URI=com.example.lumen:/oauth2redirect
```

El build debug permite HTTP en la red local; configura las mismas URLs de LAN
en el juego, la PWA y la app mobile. Los builds de release deben usar HTTPS.

El cliente Riverpod está disponible como `lumenApiClientProvider`. Sus métodos
protegidos reciben un token explícito, por ejemplo:

```dart
final api = ref.read(lumenApiClientProvider);
final saves = await api.listSaves(token: accessToken);
final current = await api.getSave(token: accessToken, saveId: saves.first.id);
```

Una PWA también consume este contrato HTTP. Debe registrar su URL
`redirect.html` en Keycloak y configurar `LUMEN_OIDC_WEB_REDIRECT_URI` y
`LUMEN_CORS_ORIGINS` con el origen real de despliegue. Los builds de producción
requieren HTTPS.