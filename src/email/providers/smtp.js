'use strict';

const nodemailer = require('nodemailer');

const name = 'smtp';

/** Configurado cuando hay un host SMTP (la autenticación es opcional según el relay). */
function isConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

function _createTransport() {
  const auth = process.env.SMTP_USER
    ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    : undefined;

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth,
  });
}

async function send({ subject, html, attachments = [], from, to }) {
  const transporter = _createTransport();

  await transporter.sendMail({
    from,
    to,
    subject,
    html,
    attachments: attachments.map(p => ({ path: p })),
  });
}

module.exports = { name, isConfigured, send };
