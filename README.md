# Legal Researcher

Servicio Node.js para revisar diariamente normas legales peruanas de El Peruano
y OSIPTEL, filtrar documentos relevantes por reglas especificas de cada fuente,
descargar PDFs, persistir la ejecucion en SQLite y entregar resultados por API,
correo y webhook.

La especificacion funcional de referencia esta en
[`to-do-agente-researcher-legal.txt`](./to-do-agente-researcher-legal.txt). La
conversion a servicio consumible por webhook toma como referencia
[`recomendaciones-cierre.md`](./recomendaciones-cierre.md), con una decision
operativa explicita: no se implementa cola porque se espera una sola peticion
diaria.

## Stack

- Node.js 20 y CommonJS.
- Express 5 para la API HTTP.
- HTTP/fetch nativo de Node.js para consultar fuentes, enviar webhooks y llamar
  al proveedor Aldeamo.
- better-sqlite3 para ejecuciones, documentos y coincidencias.
- node-cron para ejecucion diaria programada.
- nodemailer para SMTP.
- dotenv para configuracion local.
- node:test para pruebas automatizadas.
- Docker y Docker Compose para despliegue con volumen persistente.

El repositorio tambien conserva modulos auxiliares de Puppeteer, extraccion de
texto y recorte de PDFs. Actualmente no forman parte del flujo principal: la
seleccion se hace antes de descargar, usando los subtitulos publicados por cada
fuente.

## Flujo Principal

1. Se normaliza la solicitud: fecha `YYYY-MM-DD`, fuentes y destinatarios.
2. Se bloquea una ejecucion duplicada activa para la misma fecha y fuentes.
3. Si `DATABASE_URL` existe, se crea un run en SQLite con estado `queued`.
4. La API responde inmediatamente `202 Accepted`.
5. El scraping corre en background dentro del mismo proceso, sin cola externa.
6. El motor crea carpetas por fecha y fuente aunque no haya coincidencias.
7. Cada adaptador consulta su fuente, filtra por subtitulo y devuelve solo los
   documentos candidatos.
8. Los PDFs seleccionados se descargan y se calcula SHA-256. Si hay
   `DATABASE_URL`, tambien se registran en SQLite.
9. Se generan reportes HTML separados por fuente.
10. Si existen credenciales de correo, se envia correo. Si existen
    `WEBHOOK_URL` y `WEBHOOK_SECRET`, se envia webhook.
11. El run termina como `ok` o `error` y puede consultarse por API.

## Reglas por Fuente

### El Peruano

Fuente por defecto: `https://diariooficial.elperuano.pe/Normas`

Implementacion: [`src/sources/elPeruano.adapter.js`](./src/sources/elPeruano.adapter.js)

- Consulta las normas del dia.
- Evalua el subtitulo o sumilla.
- Descarga solo la "descarga individual" de la resolucion.
- No descarga el cuadernillo completo.
- Terminos activos:

```text
telefonia movil
simcard
chip
telecomunicaciones
proteccion de datos personales
prepago
proteccion al consumidor
```

### OSIPTEL

Fuente por defecto: `https://www.gob.pe/institucion/osiptel/normas-legales`

Implementacion: [`src/sources/osiptel.adapter.js`](./src/sources/osiptel.adapter.js)

- Recorre el listado de normas legales.
- Abre el detalle de cada item.
- Filtra por fecha de publicacion textual.
- Evalua el subtitulo publicado en el detalle.
- Si el item coincide, descarga todos los PDFs asociados a ese item.
- Terminos activos:

```text
proyecto normativo
proyecto de norma
proyecto de modificacion
modificacion normativa
modificacion de norma
mandato de acceso
resolucion que aprueba la norma
```

Los terminos se centralizan en
[`src/config/sourceKeywords.js`](./src/config/sourceKeywords.js). La comparacion
ignora mayusculas y tildes.

## Salida en Disco

Los PDFs se descargan temporalmente para calcular hash, enviar reportes y emitir
eventos. Al terminar el run, el servicio los elimina por defecto para no llenar
el filesystem del contenedor/PaaS.

Directorio temporal por defecto:

```text
data/downloads/
└── YYYY-MM-DD/
    ├── EL_PERUANO/
    └── OSIPTEL/
```

Ejemplo historico de una ejecucion previa para `2026-06-01`:

```text
data/downloads/2026-06-01/
├── EL_PERUANO/
└── OSIPTEL/
    ├── 8201456-formatos-n-16-y-n-28.pdf
    ├── 8201456-informe-n-068-2026-dfi.pdf
    └── 8201456-n-153-2026-gg-osiptel.pdf
```

En ejecuciones actuales, esos archivos no deben permanecer despues del cierre
normal del run.

## Persistencia

La persistencia es opcional y no tiene modo adicional. Si `DATABASE_URL` existe,
se usa SQLite. Si `DATABASE_URL` esta vacio o no existe, el scraping corre sin
registrar runs/documentos en BD.

Archivo SQLite usado cuando la persistencia esta activa:

```text
data/legal-scraper.sqlite
```

Esquema: [`src/storage/schema.sql`](./src/storage/schema.sql)

- `runs`: fecha, estado, fuentes solicitadas, webhook, correo, totales y error.
- `documents`: fuente, fecha, titulo, URLs, ruta local temporal, hash SHA-256 y
  estado.
- `matches`: termino encontrado, categoria y snippet usado como evidencia.

La restriccion unica de documentos es:

```text
(run_id, source, publication_date, title, sha256)
```

Sin persistencia, `POST /v1/runs` sigue iniciando el scraping y devuelve un
`runId` transitorio, pero los endpoints de consulta historica y descarga
autenticada responden `503 PERSISTENCE_DISABLED`. Con persistencia activa, los
metadatos quedan guardados, pero los PDFs locales tambien se eliminan al final
del run; para descarga durable posterior haria falta storage externo o desactivar
esta politica en una ampliacion futura.

## API HTTP

Servidor: [`src/server.js`](./src/server.js)

Crear app Express: [`src/http/app.js`](./src/http/app.js)

Autenticacion: todas las rutas `/v1` requieren Bearer token:

```http
Authorization: Bearer <API_TOKEN>
```

Endpoints:

```text
GET  /health
POST /v1/runs
GET  /v1/runs/:runId
GET  /v1/runs/:runId/documents
GET  /v1/runs/:runId/documents/:documentId/content
```

Ejemplo:

```bash
curl -X POST http://localhost:3000/v1/runs \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "date": "2026-06-01",
    "sources": ["EL_PERUANO", "OSIPTEL"],
    "delivery": {
      "webhookUrl": "https://cliente.example/webhooks/legal-researcher"
    }
  }'
```

Respuesta esperada: `202 Accepted` con estado inicial `queued`. Si ya existe un
run `queued` o `running` para la misma fecha y fuentes, responde `409
RUN_ALREADY_ACTIVE`.

Los PDFs se descargan por endpoint autenticado. La API no expone rutas absolutas
del filesystem en la respuesta publica. Estos endpoints de consulta y descarga
requieren persistencia activa.

## Webhooks

Implementacion: [`src/webhook/client.js`](./src/webhook/client.js)

No hay variable de modo. Los webhooks se usan solo cuando existen `WEBHOOK_URL`
y `WEBHOOK_SECRET`, o cuando el request envia `delivery.webhookUrl` y existe
`WEBHOOK_SECRET`.

Eventos emitidos cuando el webhook esta configurado:

```text
RUN_STARTED
DOCUMENT_READY
EMAIL_SENT
EMAIL_FAILED
```

Evento final:

```text
RUN_COMPLETED
RUN_FAILED
```

Cada request incluye el token interno compartido:

```http
X-Legal-Researcher-Signature: <WEBHOOK_SECRET>
```

La URL del webhook debe usar HTTPS. Los reintentos se controlan con
`WEBHOOK_MAX_RETRIES` y `WEBHOOK_RETRY_DELAY_MS`.

El evento `DOCUMENT_READY` incluye datos para trazabilidad y KPI por documento:

```json
{
  "event": "DOCUMENT_READY",
  "runId": "...",
  "timestamp": "...",
  "source": "EL_PERUANO",
  "document": {
    "fileName": "2526235-1.pdf",
    "sha256": "...",
    "source": "EL_PERUANO",
    "title": "...",
    "detailUrl": "...",
    "pdfUrl": "...",
    "matchedKeywords": ["telecomunicaciones"],
    "reviewedCharacters": 180,
    "estimatedReviewedWords": 45
  }
}
```

El evento final `RUN_COMPLETED` incluye `metrics` para dashboards en n8n:

```json
{
  "event": "RUN_COMPLETED",
  "runId": "...",
  "date": "2026-06-17",
  "metrics": {
    "startedAt": "...",
    "finishedAt": "...",
    "durationMs": 2500,
    "totalDocuments": 2,
    "totalMatches": 2,
    "totalReviewedCharacters": 360,
    "estimatedReviewedWords": 90,
    "estimatedWordDivisor": 4,
    "sources": {
      "EL_PERUANO": {
        "documents": 2,
        "matches": 2,
        "reviewedCharacters": 360,
        "estimatedReviewedWords": 90,
        "matchedKeywords": ["telecomunicaciones"],
        "emailSent": true,
        "emailProvider": "aldeamo",
        "emailError": null
      },
      "OSIPTEL": {
        "documents": 0,
        "matches": 0,
        "reviewedCharacters": 0,
        "estimatedReviewedWords": 0,
        "matchedKeywords": [],
        "emailSent": true,
        "emailProvider": "aldeamo",
        "emailError": null
      }
    }
  },
  "cleanup": {
    "deleted": 2,
    "failed": 0
  }
}
```

`reviewedCharacters` mide el texto usado por las reglas de matching
(subtitulo/sumilla/resumen publicado por la fuente), no el texto completo del
PDF. `estimatedReviewedWords` se calcula como `reviewedCharacters / 4`
redondeado al entero mas cercano.

## Correo

Implementacion: [`src/email/mailer.js`](./src/email/mailer.js)

El flujo genera un correo separado por fuente:

```text
[Buscador diario de normas] DD/MM/YYYY - EL_PERUANO
[Buscador diario de normas] DD/MM/YYYY - OSIPTEL
```

El proveedor activo se selecciona por credenciales:

1. Aldeamo, si existe `ALDEAMO_API_TOKEN`.
2. SMTP, si existe `SMTP_HOST`.

Notas operativas:

- Aldeamo envia HTML con enlaces de descarga y omite adjuntos binarios.
- SMTP envia HTML y adjuntos.
- Si el envio falla, se reintenta con backoff exponencial: 3 intentos por
  defecto, primer reintento despues de 5 segundos.
- Si no hay proveedor configurado, el scraping y la persistencia continuan; el
  envio queda omitido.
- Para enviar correo debe existir `MAIL_FROM` y `MAIL_TO` en el entorno. El
  destinatario no se toma del payload de la API.

## Configuracion

Crear `.env` desde el template:

```bash
cp env.example .env
```

Tambien se mantiene `.env.example` con el mismo contenido por compatibilidad.

Variables principales:

| Variable | Default / uso | Descripcion |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP. |
| `API_BASE_URL` | `http://localhost:3000` | Base usada para links publicos en eventos. |
| `API_TOKEN` | requerido para `/v1` | Token Bearer de la API. |
| `ENABLE_SCHEDULER` | `true` | Activa scheduler interno en `src/server.js`. |
| `RUN_AT_CRON` | `0 8 * * *` | Ejecucion diaria a las 08:00 America/Lima. |
| `SOURCE_EL_PERUANO_URL` | URL oficial | Fuente de El Peruano. |
| `SOURCE_OSIPTEL_URL` | URL oficial | Fuente de OSIPTEL. |
| `DOWNLOAD_DIR` | `./data/downloads` | Directorio temporal de PDFs durante el run. |
| `DATABASE_URL` | opcional | Archivo SQLite. Si esta vacio, no hay persistencia. |
| `WEBHOOK_URL` | opcional | Receptor por defecto. Debe ser HTTPS. |
| `WEBHOOK_SECRET` | requerido si hay webhook | Token interno enviado en `X-Legal-Researcher-Signature`. |
| `ALDEAMO_API_TOKEN` | opcional | Activa Aldeamo. |
| `ALDEAMO_API_URL` | `https://api.ckpnd.com:5001/v1/email` | Endpoint Aldeamo. |
| `SMTP_HOST` | opcional | Activa SMTP como fallback. |
| `SMTP_PORT` | `587` | Puerto SMTP. |
| `SMTP_SECURE` | `false` | TLS directo. |
| `SMTP_USER` / `SMTP_PASS` | opcional | Credenciales SMTP. |
| `MAIL_FROM` | requerido para correo | Remitente. |
| `MAIL_TO` | opcional | Destinatario por defecto. |
| `MAIL_REPLY_TO` | opcional | Reply-To para Aldeamo. |
| `MAIL_MAX_ATTEMPTS` | `3` | Intentos maximos de envio de correo. |
| `MAIL_RETRY_INITIAL_DELAY_MS` | `5000` | Espera inicial antes del primer reintento; luego se duplica. |
| `MAX_ATTACHMENT_MB` | `20` | Limite total de adjuntos por correo. |

## Ejecucion Local

Instalar dependencias:

```bash
npm install
```

Ejecutar ambas fuentes para hoy:

```bash
npm run scrape:today
```

Ejecutar fecha especifica:

```bash
npm run scrape -- --date 2026-06-01
```

Ejecutar una sola fuente:

```bash
npm run scrape -- --date 2026-06-01 --source EL_PERUANO
npm run scrape -- --date 2026-06-01 --source OSIPTEL
```

Iniciar API con scheduler interno:

```bash
npm run server
```

Iniciar solo scheduler:

```bash
npm run scheduler
```

## Docker

Levantar servicio:

```bash
docker compose up --build -d
```

El compose monta `./data:/app/data` para conservar SQLite y PDFs. Si un
scheduler externo invoca `POST /v1/runs`, configurar:

```env
ENABLE_SCHEDULER=false
```

La imagen incluye healthcheck contra `/health`.

## Pruebas y Estado Verificado

Comando:

```bash
npm test
```

Estado verificado el `2026-06-16`:

- `npm test`: 13 pruebas, 13 OK.
- Cobertura funcional en pruebas: adaptadores de El Peruano y OSIPTEL,
  normalizacion y matching, API HTTP, autenticacion Bearer, servicio de runs,
  correo, proveedores de correo, webhooks, reportes y persistencia opcional.
- `npm audit --omit=dev --audit-level=moderate`: 2 vulnerabilidades moderadas
  actuales.
  - `js-yaml <=4.1.1`: DoS por merge keys con aliases repetidos.
  - `nodemailer <=8.0.8`: advisories moderados relacionados con headers,
    jsonTransport y validacion TLS en OAuth2.

La correccion sugerida por npm es `npm audit fix`. No se aplico en esta revision
del README para evitar cambiar dependencias sin una solicitud explicita.

## Estado de Implementacion

Implementado:

- Consulta diaria de El Peruano y OSIPTEL.
- Reglas diferenciadas por fuente.
- Filtrado por subtitulo antes de descargar PDFs.
- Descarga individual para El Peruano.
- Descarga completa de adjuntos para OSIPTEL cuando el item coincide.
- Carpetas separadas por fecha y fuente.
- Limpieza automatica de PDFs descargados al finalizar cada run.
- Persistencia SQLite opcional con SHA-256.
- Reportes HTML separados por fuente.
- Correo condicional con Aldeamo o SMTP.
- API HTTP protegida por Bearer token.
- Ejecucion background directa sin cola.
- Bloqueo anti-duplicados activos.
- Consulta de runs y documentos por API cuando la persistencia esta activa.
- Descarga autenticada de PDFs cuando la persistencia esta activa.
- Webhooks con token interno y reintentos.
- Scheduler diario configurable.
- Dockerfile y Docker Compose con volumen persistente.
- Tests automatizados.

Pendiente operativo:

- Crear `.env` real desde `env.example`.
- Configurar `API_TOKEN` largo y secreto.
- Configurar `WEBHOOK_SECRET` y una `WEBHOOK_URL` HTTPS real si se usara webhook.
- Configurar Aldeamo o SMTP real para envio de correo.
- Verificar remitente/dominio y entrega real con el proveedor elegido.
- Aplicar o evaluar `npm audit fix` por las vulnerabilidades moderadas actuales.
- Ejecutar en produccion bajo Docker, systemd, PM2 u otro supervisor.
- Agregar monitoreo/alertas para cambios de HTML en fuentes externas y fallos de
  scraping.

Componentes auxiliares no conectados al flujo principal actual:

- `src/browser/puppeteerClient.js`
- `src/pdf/textExtractor.js`
- `src/pdf/pdfSlicer.js`
- `src/report/templates/dailyReport.hbs`
