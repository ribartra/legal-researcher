'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { selectProvider, isMailConfigured } = require('../src/email/mailer');
const aldeamo = require('../src/email/providers/aldeamo');

const KEYS = [
  'MAIL_FROM',
  'MAIL_TO',
  'MAIL_REPLY_TO',
  'ALDEAMO_API_TOKEN',
  'ALDEAMO_API_URL',
  'SMTP_HOST',
];

function withEnv(env, fn) {
  const original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, env);
  try {
    fn();
  } finally {
    for (const key of KEYS) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
}

test('Aldeamo es el proveedor por defecto cuando hay token', () => {
  withEnv({ ALDEAMO_API_TOKEN: 'tok', SMTP_HOST: 'smtp.test' }, () => {
    assert.equal(selectProvider().name, 'aldeamo');
  });
});

test('hace fallback a SMTP cuando no hay credenciales de Aldeamo', () => {
  withEnv({ SMTP_HOST: 'smtp.test' }, () => {
    assert.equal(selectProvider().name, 'smtp');
  });
});

test('sin credenciales no hay proveedor (se omite el envío)', () => {
  withEnv({}, () => {
    assert.equal(selectProvider(), null);
    assert.equal(isMailConfigured(), false);
  });
});

test('isMailConfigured exige proveedor, remitente y destinatario', () => {
  withEnv({ ALDEAMO_API_TOKEN: 'tok', MAIL_FROM: 'bot@example.test' }, () => {
    assert.equal(isMailConfigured(), false);
    process.env.MAIL_TO = 'dest@example.test';
    assert.equal(isMailConfigured(), true);
  });
});

test('Aldeamo envía el payload del contrato oficial (ckpnd)', async () => {
  const originalFetch = global.fetch;
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 200, text: async () => '' };
  };

  await withEnvAsync({
    ALDEAMO_API_TOKEN: 'fc757516.tok',
    ALDEAMO_API_URL: 'https://api.ckpnd.com:5001/v1/email',
    MAIL_REPLY_TO: 'Soporte <ayuda@cuy.pe>',
  }, async () => {
    await aldeamo.send({
      subject: 'Asunto',
      html: '<p>hola</p>',
      attachments: ['/tmp/no-importa.pdf'],
      from: 'Cuy Movil <hola@cuy.pe>',
      to: 'a@cuy.pe, b@cuy.pe',
    });
  });

  global.fetch = originalFetch;

  assert.equal(captured.url, 'https://api.ckpnd.com:5001/v1/email');
  assert.equal(captured.options.headers.authorization, 'Bearer fc757516.tok');
  assert.deepEqual(captured.body.to, [{ email: 'a@cuy.pe' }, { email: 'b@cuy.pe' }]);
  assert.deepEqual(captured.body.from, { email: 'hola@cuy.pe', name: 'Cuy Movil' });
  assert.deepEqual(captured.body.replyTo, { email: 'ayuda@cuy.pe', name: 'Soporte' });
  assert.equal(captured.body.subject, 'Asunto');
  assert.equal(captured.body.body, '<p>hola</p>');
});

test('Aldeamo usa MAIL_FROM como replyTo si MAIL_REPLY_TO no existe', async () => {
  const originalFetch = global.fetch;
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 200, text: async () => '' };
  };

  await withEnvAsync({
    ALDEAMO_API_TOKEN: 'tok',
  }, async () => {
    await aldeamo.send({
      subject: 'Asunto',
      html: '<p>hola</p>',
      from: 'Cuy Movil <hola@cuy.pe>',
      to: 'a@cuy.pe',
    });
  });

  global.fetch = originalFetch;

  assert.deepEqual(captured.body.replyTo, { email: 'hola@cuy.pe', name: 'Cuy Movil' });
});

test('Aldeamo agrega nombre por defecto si el remitente no lo tiene', async () => {
  const originalFetch = global.fetch;
  let captured;
  global.fetch = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return { ok: true, status: 200, text: async () => '' };
  };

  await withEnvAsync({
    ALDEAMO_API_TOKEN: 'tok',
  }, async () => {
    await aldeamo.send({
      subject: 'Asunto',
      html: '<p>hola</p>',
      from: 'hola@cuy.pe',
      to: 'a@cuy.pe',
    });
  });

  global.fetch = originalFetch;

  assert.deepEqual(captured.body.from, { email: 'hola@cuy.pe', name: 'Legal Researcher' });
  assert.deepEqual(captured.body.replyTo, { email: 'hola@cuy.pe', name: 'Legal Researcher' });
});

async function withEnvAsync(env, fn) {
  const original = Object.fromEntries(KEYS.map(key => [key, process.env[key]]));
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, env);
  try {
    await fn();
  } finally {
    for (const key of KEYS) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
}
