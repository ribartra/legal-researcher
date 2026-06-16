'use strict';

require('dotenv').config();

const cron = require('node-cron');
const { logger } = require('./utils/logger');
const { submitLegalResearch } = require('./services/legalResearch.service');

const CRON_EXPR = process.env.RUN_AT_CRON || '0 8 * * *';

logger.info(`Scheduler activo. Expresión cron: ${CRON_EXPR} (America/Lima)`);

cron.schedule(CRON_EXPR, async () => {
  try {
    const run = submitLegalResearch();
    logger.info(`Ejecución programada enviada: ${run.id}`);
  } catch (err) {
    logger.error(`No se pudo iniciar la ejecución programada: ${err.message}`);
  }
}, { timezone: 'America/Lima' });
