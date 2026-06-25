# Despliegue en GCP

Guia para ejecutar `legal-researcher` en Google Cloud como servicio PaaS usando
Cloud Run, e invocarlo una vez al dia con Cloud Scheduler o con una Cloud
Function.

## Arquitectura Recomendada

```text
Cloud Scheduler
  -> POST /v1/runs
  -> Cloud Run: legal-researcher
  -> Fuentes externas: El Peruano / OSIPTEL
  -> Aldeamo: correo
  -> n8n: webhook opcional
```

Cloud Run es el componente recomendado para alojar este proyecto porque ya existe
un `Dockerfile`, el servicio expone HTTP y no necesita mantener estado local.

El filesystem del contenedor debe tratarse como temporal. El servicio descarga
PDFs durante el run y los elimina al terminar, por lo que no deberia llenar el
disco efimero del PaaS.

## Estado Actual del Servicio

- Endpoint principal: `POST /v1/runs`.
- Autenticacion de entrada: `Authorization: Bearer <API_TOKEN>`.
- Scheduler interno recomendado en GCP: desactivado con `ENABLE_SCHEDULER=false`.
- Persistencia SQLite: omitida si no se configura `DATABASE_URL`.
- PDFs: temporales; se borran al finalizar cada run.
- Correo: usa Aldeamo si existe `ALDEAMO_API_TOKEN`.
- Webhook: usa `WEBHOOK_URL` y `WEBHOOK_SECRET` si ambos existen.
- Header webhook enviado: `X-Legal-Researcher-Signature: <WEBHOOK_SECRET>`.

## Variables de Entorno

Minimas para Cloud Run:

```env
APP_ENV=production
TZ=America/Lima
API_BASE_URL=https://<cloud-run-url>
API_TOKEN=<token-largo>
ENABLE_SCHEDULER=false
DOWNLOAD_DIR=/tmp/legal-researcher-downloads

MAIL_FROM=Buscador Legal <notificaciones@example.com>
MAIL_TO=destinatario@example.com
ALDEAMO_API_TOKEN=<token-aldeamo>
ALDEAMO_API_URL=https://api.ckpnd.com:5001/v1/email
MAIL_MAX_ATTEMPTS=3
MAIL_RETRY_INITIAL_DELAY_MS=5000

WEBHOOK_URL=https://n8n.example/webhook/legal-researcher
WEBHOOK_SECRET=<token-interno-n8n>
WEBHOOK_MAX_RETRIES=3
WEBHOOK_RETRY_DELAY_MS=1000
```

No configurar `DATABASE_URL` si no se necesita historial. Si se configura SQLite
en Cloud Run sin volumen persistente, el archivo sera efimero y no es una
persistencia confiable.

## Secret Manager

Crear secretos:

```bash
gcloud secrets create legal-researcher-api-token --data-file=-
gcloud secrets create legal-researcher-aldeamo-token --data-file=-
gcloud secrets create legal-researcher-webhook-secret --data-file=-
```

En cada comando, pegar el valor del secreto por stdin y cerrar con `Ctrl+D`.

## Artifact Registry

Variables locales:

```bash
PROJECT_ID=<tu-project-id>
REGION=us-central1
REPOSITORY=legal-researcher
IMAGE=legal-researcher
```

Crear repositorio Docker:

```bash
gcloud artifacts repositories create "$REPOSITORY" \
  --repository-format=docker \
  --location="$REGION"
```

Construir y publicar imagen:

```bash
gcloud builds submit \
  --tag "$REGION-docker.pkg.dev/$PROJECT_ID/$REPOSITORY/$IMAGE:latest"
```

## Cloud Run

Desplegar:

```bash
gcloud run deploy legal-researcher \
  --image "$REGION-docker.pkg.dev/$PROJECT_ID/$REPOSITORY/$IMAGE:latest" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --timeout 900 \
  --memory 1Gi \
  --cpu 1 \
  --max-instances 1 \
  --set-env-vars "APP_ENV=production,TZ=America/Lima,ENABLE_SCHEDULER=false,DOWNLOAD_DIR=/tmp/legal-researcher-downloads,ALDEAMO_API_URL=https://api.ckpnd.com:5001/v1/email,MAIL_MAX_ATTEMPTS=3,MAIL_RETRY_INITIAL_DELAY_MS=5000,WEBHOOK_MAX_RETRIES=3,WEBHOOK_RETRY_DELAY_MS=1000" \
  --set-secrets "API_TOKEN=legal-researcher-api-token:latest,ALDEAMO_API_TOKEN=legal-researcher-aldeamo-token:latest,WEBHOOK_SECRET=legal-researcher-webhook-secret:latest"
```

Configurar variables que dependen de URLs:

```bash
CLOUD_RUN_URL=$(gcloud run services describe legal-researcher \
  --region "$REGION" \
  --format 'value(status.url)')

gcloud run services update legal-researcher \
  --region "$REGION" \
  --set-env-vars "API_BASE_URL=$CLOUD_RUN_URL,WEBHOOK_URL=https://n8n.example/webhook/legal-researcher,MAIL_FROM=Buscador Legal <notificaciones@example.com>,MAIL_TO=destinatario@example.com"
```

Validar health:

```bash
curl -i "$CLOUD_RUN_URL/health"
```

Validar API protegida:

```bash
API_TOKEN=$(gcloud secrets versions access latest --secret legal-researcher-api-token)

curl -i -X POST "$CLOUD_RUN_URL/v1/runs" \
  -H "Authorization: Bearer $API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sources":["EL_PERUANO","OSIPTEL"]}'
```

## Invocacion con Cloud Scheduler

Crear un job diario a las 08:00 America/Lima:

```bash
API_TOKEN=$(gcloud secrets versions access latest --secret legal-researcher-api-token)

gcloud scheduler jobs create http legal-researcher-daily \
  --location "$REGION" \
  --schedule "0 8 * * *" \
  --time-zone "America/Lima" \
  --uri "$CLOUD_RUN_URL/v1/runs" \
  --http-method POST \
  --headers "Authorization=Bearer $API_TOKEN,Content-Type=application/json" \
  --message-body '{"sources":["EL_PERUANO","OSIPTEL"]}'
```

Ejecutar manualmente:

```bash
gcloud scheduler jobs run legal-researcher-daily --location "$REGION"
```

Nota: este enfoque deja el token en la configuracion del Scheduler. Es simple y
suficiente si el proyecto GCP esta restringido. Si se quiere endurecer, usar una
Cloud Function intermedia que lea Secret Manager en runtime.

## Invocacion con Cloud Function

Alternativa: Cloud Scheduler llama a una Cloud Function, y la funcion lee
`API_TOKEN` desde Secret Manager para invocar Cloud Run.

Ejemplo `index.js`:

```js
const { SecretManagerServiceClient } = require('@google-cloud/secret-manager');

const secrets = new SecretManagerServiceClient();

exports.invokeLegalResearcher = async (_req, res) => {
  const projectId = process.env.GCP_PROJECT;
  const serviceUrl = process.env.LEGAL_RESEARCHER_URL;
  const [version] = await secrets.accessSecretVersion({
    name: `projects/${projectId}/secrets/legal-researcher-api-token/versions/latest`,
  });
  const token = version.payload.data.toString('utf8');

  const response = await fetch(`${serviceUrl}/v1/runs`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ sources: ['EL_PERUANO', 'OSIPTEL'] }),
  });

  const body = await response.text();
  res.status(response.status).send(body);
};
```

`package.json` minimo de la funcion:

```json
{
  "dependencies": {
    "@google-cloud/secret-manager": "^5.6.0"
  }
}
```

Desplegar Cloud Function HTTP:

```bash
gcloud functions deploy invokeLegalResearcher \
  --gen2 \
  --runtime nodejs20 \
  --region "$REGION" \
  --source ./gcp-function \
  --entry-point invokeLegalResearcher \
  --trigger-http \
  --set-env-vars "LEGAL_RESEARCHER_URL=$CLOUD_RUN_URL"
```

Luego Cloud Scheduler debe llamar la URL de la funcion, no Cloud Run
directamente.

## Operacion

Logs de Cloud Run:

```bash
gcloud run services logs read legal-researcher --region "$REGION" --limit 100
```

Senales esperadas en un run correcto:

```text
Recolectando fuente EL_PERUANO
Fuente EL_PERUANO: <n> documentos candidatos
Recolectando fuente OSIPTEL
Fuente OSIPTEL: <n> documentos candidatos
Limpieza de PDFs temporales: <n> eliminado(s), 0 fallido(s).
```

Si Aldeamo esta activo, puede aparecer:

```text
Aldeamo: <n> adjunto(s) omitido(s); el cuerpo conserva los enlaces de descarga.
```

Eso es esperado: Aldeamo envia HTML con enlaces y no adjuntos binarios.

## Recomendacion Final

Para este caso, la opcion mas simple es:

1. Cloud Run aloja el contenedor.
2. Cloud Scheduler invoca `POST /v1/runs` una vez al dia.
3. Secret Manager guarda `API_TOKEN`, `ALDEAMO_API_TOKEN` y `WEBHOOK_SECRET`.
4. No configurar `DATABASE_URL` inicialmente.
5. Mantener `DOWNLOAD_DIR=/tmp/legal-researcher-downloads`.
