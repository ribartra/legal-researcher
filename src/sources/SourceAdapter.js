'use strict';

/**
 * Interfaz base que cada adaptador de fuente debe respetar.
 * Extender esta clase e implementar collectDailyDocuments.
 *
 * SourceDocument shape:
 * {
 *   source: 'EL_PERUANO' | 'OSIPTEL',
 *   publicationDate: string,  // YYYY-MM-DD
 *   entity?: string,
 *   section?: string,
 *   title: string,
 *   detailUrl?: string,
 *   pdfUrl?: string,
 *   bookletUrl?: string,
 *   rawMetadata?: object,
 * }
 */
class SourceAdapter {
  get name() {
    throw new Error('name getter not implemented');
  }

  /**
   * @param {string} _date - YYYY-MM-DD
   * @returns {Promise<object[]>}
   */
  async collectDailyDocuments(_date) {
    throw new Error('collectDailyDocuments not implemented');
  }
}

module.exports = { SourceAdapter };
