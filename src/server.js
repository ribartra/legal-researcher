'use strict';

require('dotenv').config();

const cron = require('node-cron');
const { createApp } = require('./http/app');
const { submitLegalResearch } = require('./services/legalResearch.service');
const { logger } = require('./utils/logger');

const port = Number(process.env.PORT) || 3000;
const cronExpr = process.env.RUN_AT_CRON || '0 8 * * *';
const app = createApp();

app.listen(port, () => {
  logger.info(`API activa en puerto ${port}`);
});

if (process.env.ENABLE_SCHEDULER !== 'false') {
  logger.info(`Scheduler interno activo. Expresión cron: ${cronExpr} (America/Lima)`);
  cron.schedule(cronExpr, () => {
    try {
      const run = submitLegalResearch();
      logger.info(`Ejecución programada enviada: ${run.id}`);
    } catch (err) {
      logger.error(`No se pudo iniciar la ejecución programada: ${err.message}`);
    }
  }, { timezone: 'America/Lima' });
}
