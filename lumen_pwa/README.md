# LUMEN PWA

Aplicación web progresiva de LUMEN. Comparte las cuentas y el progreso de
partida con Unity y Flutter mediante la API LUMEN y PostgreSQL.

## Iniciar el entorno

Desde `lumen-api-test`, crea `.env` a partir de `.env.example`. Define una
contraseña PostgreSQL y un secreto JWT aleatorios (el secreto debe tener al
menos 32 caracteres). Puedes generar valores URL-safe con:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Configura `LUMEN_CORS_ORIGINS` en `.env` para incluir el origen desde el que
servirás la PWA y levanta PostgreSQL junto con la API:

```powershell
docker compose up --build -d --wait
```

Desde esta carpeta, sirve los archivos estáticos:

```powershell
python -m http.server 5000 --bind 0.0.0.0
```

Abre `http://localhost:5000` en esta PC o `http://<IP-de-la-PC>:5000` desde
otro dispositivo de la red. En `config.js`, ajusta `apiBaseUrl` a la IP y
puerto de la API accesibles desde ese dispositivo. `localhost` permite probar
Service Workers en desarrollo; cámara, geolocalización y una instalación
pública requieren HTTPS.

## Cuentas y datos

El registro y el inicio de sesión se realizan contra `/auth/register` y
`/auth/login`. La API guarda el hash de contraseña, las sesiones renovables,
las cuentas y el progreso en PostgreSQL. No se usa Keycloak. El reset de
contraseña por correo todavía requiere configurar un servicio SMTP.

Unity, Flutter y la PWA deben apuntar a la misma API para compartir una cuenta
y partida. La PWA lee el progreso y el inventario guardados por el juego al
abrirse, al volver a primer plano y consulta el sello del guardado cada cinco
segundos mientras está visible. Solo vuelve a descargar inventario y logros
cuando detecta un guardado nuevo.
Cuando detecta una cantidad nueva de un objeto o una zona recién desbloqueada,
muestra un aviso personalizado si las notificaciones están habilitadas.

## Características

- App Shell estático y renderizado CSR: el cliente companion es privado y
  requiere sesión, por lo que SSR/ISR no aporta contenido público indexable.
- Diseño responsivo e instalable con manifest completo, iconos adaptables y
  Service Worker.
- Registro e inicio de sesión con cuenta local LUMEN.
- Renovación de sesión con refresh tokens rotatorios.
- Progreso de partida y datos de companion sincronizados con la API.
- Pantallas de logros, inventario, códex, habilidades, ránking y ajustes.
- Logros sincronizados por hablar con un NPC, obtener un objeto, abrir un cofre y descubrir una zona.
- Avisos personalizados de objetos, zonas y logros al sincronizar; funcionan mientras la PWA está abierta.
- Caché offline de App Shell y recursos estáticos; IndexedDB guarda la última
  copia de los datos por cuenta. Los tokens no se guardan en IndexedDB y al
  cerrar sesión se borran la copia local y la cola de esa cuenta.
- Cola offline en IndexedDB para preferencias y avatar. Se sincroniza al
  recuperar conexión mediante Background Sync cuando el navegador lo soporta,
  con reintento al evento `online` como alternativa; si la sesión expiró,
  requiere iniciar sesión de nuevo con la misma cuenta.
- Push real al sincronizar una partida, si se configuran claves VAPID y el
  usuario concede permiso. Ubicación y cámara solo se solicitan al pulsar sus
  botones; la PWA no transmite esos datos.

## Publicar la PWA en Netlify

El repositorio incluye `netlify.toml` y un build estático sin dependencias de
npm. En Netlify, conecta el repositorio y define estas variables de build:

- `LUMEN_API_BASE_URL`: URL HTTPS pública del API, sin credenciales.
- `LUMEN_PUSH_VAPID_PUBLIC_KEY`: clave pública VAPID.

El build (`node scripts/build.mjs`) genera `dist/` y rechaza una URL API que no
use HTTPS. Configura la URL pública final de Netlify como único origen en
`LUMEN_CORS_ORIGINS` del API y vuelve a desplegar ambos servicios después de
cambiar la configuración.

## Publicar API y PostgreSQL en Render

Netlify solo aloja la PWA. En Render crea una base PostgreSQL y un Web Service
conectado al repositorio, selecciona **Docker**, establece `lumen-api-test` como
directorio raíz y `/health` como health check. Docker usa el puerto `PORT` que
Render proporciona.

Configura en Render, sin guardarlos en el repositorio:

- `DATABASE_URL`: URL interna de PostgreSQL de Render.
- `LUMEN_JWT_SECRET`: secreto aleatorio de al menos 32 caracteres.
- `LUMEN_CORS_ORIGINS`: origen HTTPS exacto de la PWA, por ejemplo
  `https://tu-sitio.netlify.app`.
- `LUMEN_VAPID_PRIVATE_KEY`: clave privada en DER codificada en base64, tal
  como la imprime el generador.
- `LUMEN_VAPID_SUBJECT`: correo o URL HTTPS de contacto del administrador.

Para generar un par VAPID localmente instala las dependencias de
`lumen-api-test` y ejecuta `python generate_vapid_keys.py`. Guarda la clave
privada solo en Render y la clave pública solo en `LUMEN_PUSH_VAPID_PUBLIC_KEY`
de Netlify. Nunca las pegues en el código ni en el chat. Las instancias gratuitas
de servicios administrados pueden suspenderse o tener retención limitada; elige
el plan después de revisar los costos y la política de persistencia del proveedor.

## Verificación

Desde esta carpeta:

```powershell
node --test tests/build.test.mjs
node --check app.js
node --check offline-store.js
node --check sw.js
```

Antes de entregar, instala la PWA desde una URL HTTPS, comprueba el modo avión,
la sincronización de preferencias al reconectar, el permiso de Push, cámara y
geolocalización; después ejecuta Lighthouse en Chrome sobre la URL publicada.
La rúbrica solicita más de 90 puntos en Rendimiento y Accesibilidad; no se deben
reportar esos puntajes hasta medirlos en el despliegue final.
