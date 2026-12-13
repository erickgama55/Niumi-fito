# Conectar Fito IA (opcional)

1. En Cloudflare crea un Worker separado llamado `niumi-fito` (no reemplaces `niumi-app`).
2. Copia `worker.js` como código del Worker.
3. En **Settings → Bindings**, agrega **Workers AI** con el nombre de variable `AI`.
4. Guarda y despliega. Abre la URL del Worker; debe responder JSON con `status: ready`.
5. En NIÚMI abre **Fito → Conectar Fito IA**, pega esa URL HTTPS, guarda y prueba.

No requiere API key ni billing key en el código. Workers AI tiene cuotas gratuitas sujetas a disponibilidad, límites y cambios de Cloudflare; no se garantiza uso ilimitado ni gratuidad permanente. No actives un plan de pago para completar esta integración. Si Cloudflare solicita activar facturación o un plan de pago, cancela y deja Fito en modo local.

**Privacidad:** cuando el endpoint se configura, el mensaje y hasta 80 registros recientes del perfil activo se envían a tu Worker y al proveedor/modelo de Cloudflare para generar la respuesta. No conectes Fito IA si no aceptas ese tratamiento. Sin endpoint, Fito solo usa reglas locales.

**Límite de seguridad:** los perfiles comparten la cuenta Firebase. Esta integración manda únicamente los registros filtrados del perfil activo por la aplicación, pero no constituye aislamiento de servidor frente a una persona que controle la cuenta o modifique el cliente.
