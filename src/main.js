'use strict';

require('dotenv').config();

const { validateEnv } = require('./config/env');
const { todayLima, isValidDate } = require('./utils/date');
const { logger } = require('./utils/logger');
const { runLegalResearch } = require('./services/legalResearch.service');

async function main() {
  validateEnv();

  const args = process.argv.slice(2);
  const dateFlag = args.indexOf('--date');
  const date = dateFlag !== -1 ? args[dateFlag + 1] : todayLima();

  if (!isValidDate(date)) {
    logger.error(`Fecha inválida: ${date}. Use YYYY-MM-DD.`);
    process.exit(1);
  }

  const sourceFlag = args.indexOf('--source');
  const sources = sourceFlag !== -1 && args[sourceFlag + 1] ? [args[sourceFlag + 1].toUpperCase()] : [];

  logger.info(`Iniciando scraper para fecha: ${date}`);

  const result = await runLegalResearch({
    date,
    sources,
  });

  logger.info(`Documentos encontrados: ${result.documents.length}`);
  logger.info(`Coincidencias: ${result.matches.length}`);
  logger.info(`Run ID: ${result.runId}`);

  if (result.matches.length) {
    console.log('\nHallazgos:');
    for (const match of result.matches.slice(0, Number(process.env.MAX_FINDINGS_PRINT) || 20)) {
      console.log([
        `- [${match.source}] ${match.title}`,
        `  fecha: ${match.publicationDate} | pagina: ${match.pageNumber} | keyword: ${match.keyword}`,
        `  snippet: ${match.snippet}`,
        `  pdf: ${match.pdfUrl || match.localPath}`,
      ].join('\n'));
    }
  } else {
    console.log('\nSin hallazgos por palabras clave para la fecha/fuentes indicadas.');
  }

  if (result.errors.length) {
    result.errors.forEach(e => logger.error(e));
  }

}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
