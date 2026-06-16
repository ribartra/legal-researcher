'use strict';

function todayLima() {
  return new Date()
    .toLocaleDateString('sv-SE', { timeZone: 'America/Lima' }); // YYYY-MM-DD
}

function isValidDate(str) {
  return /^\d{4}-\d{2}-\d{2}$/.test(str) && !isNaN(Date.parse(str));
}

module.exports = { todayLima, isValidDate };
