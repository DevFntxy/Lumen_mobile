# LUMEN PWA

Aplicación web progresiva de LUMEN con las pantallas del companion mobile y acceso al API de pruebas.

## Ejecutar

Desde esta carpeta:

```powershell
python -m http.server 5000
```

Abrir `http://localhost:5000`.

Para probar Service Worker, caché y notificaciones usa localhost o HTTPS. El alojamiento estático no requiere configuración adicional; para conectar un API desplegado, configura sus URLs, CORS y redirect URI como se describe abajo.

## Conectar con lumen-api-test

La PWA consume `extended_api:app` en `http://172.26.62.55:8000` y usa Keycloak
(`http://172.26.62.55:8080/realms/lumen`) con Authorization Code + PKCE. Inicia
el API desde `lumen-api-test`:

```powershell
uvicorn extended_api:app --reload --host 0.0.0.0 --port 8000
```

En Keycloak, configura el cliente público `lumen-mobile` con el origen de la
PWA (`http://172.26.62.55:5000`) y el redirect URI
`http://172.26.62.55:5000/redirect.html`. Habilita User registration y configura
los Identity Providers con alias `google`, `apple` y `github` si quieres
mostrar esos accesos. La API debe permitir el origen en `LUMEN_CORS_ORIGINS`.
Abre `http://localhost:5000`; la PWA muestra el inicio de sesión directamente.
Registro y recuperación se completan en Keycloak. El API y el issuer están al
principio de `app.js`; para otro entorno, actualiza ambos y registra el redirect
URI correspondiente.

La PWA cubre las 22 pantallas del catálogo mobile: autenticación, inicio,
perfil, progreso, mapa, misiones, inventario, códex, amenazas, memorias,
logros, habilidades, ránking, ajustes y acerca de. Los datos autenticados vienen
del API; algunas operaciones de cuenta (desbloqueo y eliminación) no existen en
el API de pruebas y muestran la vía de soporte/Keycloak.

## Características incluidas

- Diseño responsivo con la identidad visual de la app móvil.
- Inicio de sesión, registro y recuperación de contraseña con Keycloak PKCE.
- Las 22 pantallas del catálogo de la app mobile con navegación.
- Manifest válido con iconos 192, 512 y maskable.
- App Shell separada de las vistas.
- Service Worker con precaché y respaldo offline.
- IndexedDB y LocalStorage para persistencia local.
- Cola offline y sincronización mediante Background Sync cuando el navegador la admite.
- Notificaciones Web API y Geolocation API.
- Instalabilidad y actualización automática del Service Worker.
