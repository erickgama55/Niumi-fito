# NIÚMI Fito Worker 3.2.5 — perfil explícito y acceso restringido

Este directorio contiene exclusivamente el Worker de Fito. El servicio conserva el nombre **niumi-fito** y no reemplaza el Worker de la aplicación **niumi-app**.

## Configuración

- Worker: `niumi-fito`
- Entry point: `worker.js`
- Binding Workers AI: `AI`
- Proyecto Firebase: `niumioax`
- Origen autorizado: `https://niumi-app.erickgm55.workers.dev`

El archivo `wrangler.toml` declara el nombre, el binding y las variables de entorno públicas requeridas. No se incluyen claves API ni secretos en el repositorio.

## Despliegue desde Cloudflare

El proyecto de Cloudflare debe apuntar al repositorio `erickgama55/Niumi-fito`, rama `main`, directorio raíz `/fito-worker`, con comando `npx wrangler deploy`. El archivo `wrangler.toml` debe permanecer en ese directorio. Antes de desplegar, comprueba que Cloudflare identifica el servicio como `niumi-fito`, no como `niumi-fito3`.

Conserva el binding Workers AI con el nombre `AI`. No reemplaces ni modifiques el Worker `niumi-app`.

## Comprobación

Abre `https://niumi-fito.erickgm55.workers.dev`. GET debe devolver JSON con `status: ready`, el modelo y el requisito de autenticación. La prueba GET no envía datos personales.

En NIÚMI, la conexión remota usa el endpoint de Fito, envía el ID token de Firebase como Bearer y especifica `profileId`. El Worker valida la firma del token, correo verificado, membresía activa, consentimiento de Fito IA y perfil explícito antes de consultar datos privados.

## Aislamiento de perfiles

- La identidad Firebase autentica la cuenta; no se usa como sustituto del perfil personal.
- Esta versión remota solo admite `profileId: owner`. Los perfiles familiares locales reciben HTTP 409 y no se consultan ni se mezclan.
- Firestore filtra los registros directamente por `profileId == owner` y los ordena por `createdAt` descendente. Requiere el índice compuesto `records: profileId ASC + createdAt DESC`.
- Los registros históricos sin `profileId` se conservan, pero se excluyen del contexto remoto.
- El Worker consulta membresía en `groups/niumioax-main/members/{uid}` y consentimiento en `users/{uid}/consents/fitoIA`. Las reglas de Firestore deben permitir al usuario leer su propio documento de membresía y consentimiento.
- La URL permitida por CORS se limita al origen exacto de la aplicación; no uses `*`.

## Pruebas automatizadas

El repositorio ejecuta pruebas de contrato del Worker con Node.js 22 en GitHub Actions. Para ejecutarlas localmente desde la raíz del repositorio:

```bash
node --test fito-worker/tests/security-contract.test.mjs
```

Las pruebas cubren respuesta GET, CORS, rechazo de solicitudes sin autenticación y rechazo de perfiles familiares antes de consultar sus datos o ejecutar Workers AI. No sustituyen una prueba de integración con Firebase/Cloudflare reales.

## Límites y gratuidad

El modelo es `@cf/google/gemma-4-26b-a4b-it`. Workers AI Free tiene cuotas sujetas a las condiciones de Cloudflare. Si se agota la cuota, deja Fito en modo local; no actives Workers Paid ni facturación para completar esta integración.
