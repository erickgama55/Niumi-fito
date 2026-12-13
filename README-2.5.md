# NIÚMI 2.5 · Familia + Fito

Esta entrega parte de NIÚMI 2.4 verificable 3 y conserva sus módulos, almacenamiento IndexedDB y módulos de bóveda.

## Qué se integró

- Selector familiar al abrir la app.
- Perfil administrador inicial, PIN maestro y PIN individual de seis dígitos por integrante.
- Hash de PIN mediante Web Crypto PBKDF2-SHA-256 (210,000 iteraciones y salt aleatorio de 16 bytes); no se guardan PIN en texto claro.
- Hasta 12 perfiles, avatar, alta, desactivación/reactivación y restablecimiento de PIN desde Grupo familiar.
- El PIN maestro permite entrar al perfil seleccionado y administrar los demás perfiles.
- Separación local de registros (`profileId`) y preferencias (`profile:<id>:<key>`). Los registros antiguos sin `profileId` permanecen visibles en el perfil administrador `owner`.
- Fito ahora intenta usar un endpoint configurable de Cloudflare Worker y conserva su motor local como respaldo cuando no hay endpoint o la IA no responde.
- Se incluye un Worker separado para Workers AI, documentación de despliegue y pruebas estáticas de humo.
- Actualización de versión y caché del Service Worker.

## Límites que debes conocer antes de usar datos reales

1. **Perfiles locales, no cuentas independientes:** todos comparten una sola identidad Firebase. Los PIN son una barrera de interfaz, no autorización de servidor. Alguien con control técnico de esa cuenta o del dispositivo puede acceder a los datos.
2. **Sincronización familiar desactivada:** al activar perfiles, NIÚMI deja los registros y preferencias familiares en el dispositivo y pausa la sincronización de Firestore para evitar mezclar perfiles. Estos datos no se replican automáticamente a otro teléfono. Para sincronización familiar segura se necesita una capa backend con autorización por perfil, reglas y pruebas; no se debe simular con reglas Firestore basadas solo en el mismo UID.
3. **Fito IA no queda desplegado automáticamente:** el código de la app incluye la conexión y el Worker está en `fito-worker/worker.js`, pero debes desplegar ese Worker separado y agregar el binding Workers AI `AI`. Después pega su URL HTTPS en Fito. Si no haces esto, Fito continúa en modo local.
4. **Privacidad de Fito:** al conectar el Worker, el mensaje y hasta 80 registros del perfil activo se envían al Worker y al modelo de Cloudflare. Sin URL configurada no se envían a un modelo externo. El Worker de ejemplo responde públicamente; configura controles de acceso y límites de tasa en Cloudflare antes de compartir la URL ampliamente.
5. **Costos:** el ejemplo usa Workers AI, que puede tener asignación gratuita limitada sujeta a disponibilidad y cambios. No es uso ilimitado ni promesa de gratuidad permanente. Si Cloudflare exige activar facturación o un plan de pago, no continúes y deja Fito en modo local.
6. **Bóveda existente:** se conserva el código de bóveda anterior. Si una bóveda ya está configurada y bloqueada, el selector familiar no se activa hasta que la ruta de bóveda pueda desbloquearse; no se ha migrado ni borrado ningún dato heredado.

## Instalación de la app

1. Descomprime este ZIP.
2. Sube el contenido de la carpeta raíz al repositorio de prueba de NIÚMI, conservando los módulos `.mjs`, `assets/` y `fito-worker/`.
3. Despliega en el Worker de prueba de la aplicación, no sobre producción.
4. Abre la app. En la primera ejecución solicita nombre de administrador y PIN maestro de seis dígitos; después crea los perfiles desde **Grupo familiar**.
5. No olvides exportar un respaldo antes de probar con información importante.

## Desplegar Fito IA (opcional)

Sigue `fito-worker/README.md`. Es un Worker independiente: no reemplaza el Worker que sirve la app. Al terminar, copia la URL HTTPS a **Fito → Conectar Fito IA**.

## Verificaciones ejecutadas en esta entrega

- `node --check app.js` — correcto.
- `node --check fito-worker/worker.js` — correcto.
- `node tests/smoke-family-fito.mjs` — correcto.
- ZIP inspeccionado después de generarse.

Estas son verificaciones estáticas. No prueban un login Firebase real, el despliegue de Workers AI, la interfaz en Safari iOS ni la sincronización multi-dispositivo. No se afirma que esas pruebas hayan sido ejecutadas.

## Ajuste 2.5.1 · salir y eliminar perfiles

- El botón **Bloquear perfil** queda disponible en la barra superior de la aplicación. También aparece dentro de Grupo familiar como **Bloquear perfil actual**. Bloquea el espacio familiar y regresa al selector de perfiles; no cierra la cuenta Firebase.
- Para cerrar la cuenta Firebase, abre el botón redondo de cuenta en la esquina superior y selecciona **Cerrar sesión**. Esto termina la sesión de sincronización y no borra los datos locales.
- En **Grupo familiar**, cada integrante no administrador tiene los controles **Desactivar/Activar** y **Eliminar**.
- Eliminar requiere confirmación y el PIN maestro. Borra de IndexedDB los registros asignados a ese perfil y sus preferencias `profile:<id>:`; no elimina el perfil administrador ni los datos de otros integrantes. La eliminación es irreversible; exporta respaldo antes.


## Versión 2.5.2 — corrección de Fito
- Se corrigió la ruta de renderizado de Fito: ahora abre su chat, conexión de Worker y alcance/seguridad en lugar de la pantalla genérica de módulos.
- Se incrementó el nombre de caché del Service Worker para forzar la descarga de los archivos actualizados.
- No se modificaron perfiles, registros, autenticación, reglas de Firebase ni el Worker de IA.
