'use strict';

require('dotenv').config();

const required = [];

const defaults = {
  SOURCE_EL_PERUANO_URL: 'https://diariooficial.elperuano.pe/Normas',
  SOURCE_OSIPTEL_URL: 'https://www.gob.pe/institucion/osiptel/normas-legales',
  DOWNLOAD_DIR: './data/downloads',
};

function validateEnv() {
  for (const [key, value] of Object.entries(defaults)) {
    if (!process.env[key]) process.env[key] = value;
  }

  const missing = required.filter(k => !process.env[k]);
  if (missing.length) {
    throw new Error(`Variables de entorno faltantes: ${missing.join(', ')}`);
  }
}

module.exports = { validateEnv };
