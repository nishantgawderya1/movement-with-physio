'use strict';

const { Resend } = require('resend');
const EmailProvider = require('../interfaces/EmailProvider');
const ApiError = require('../../core/utils/ApiError');
const logger = require('../../core/utils/logger');
const EMAIL_TEMPLATES = require('./emailTemplates');

class ResendAdapter extends EmailProvider {
  constructor({ apiKey, from, fromName }) {
    super();
    this.client = new Resend(apiKey);
    this.from = from;
    this.fromName = fromName;
  }

  /**
   * Send a single transactional email.
   * @param {string} to
   * @param {{ subject: string, templateId: string, variables: object }} options
   */
  async sendTransactional(to, { subject, templateId, variables }) {
    try {
      const content = this._renderTemplate(templateId, variables);
      // Derive the signature and the From header together. Never trust a
      // display name or contact address supplied in message variables.
      const { from, fromName } = this;
      if (!fromName?.trim() || /[\r\n<>,"]/.test(fromName + from)) {
        throw new ApiError(500, 'Configure the verified sender name and email before delivery');
      }
      const signature = [fromName, from].map((line) => line.replaceAll('&', '&amp;')).join('<br>');
      const html = content + '<p>Regards,<br>' + signature + '</p>';
      const result = await this.client.emails.send({
        from: fromName + ' <' + from + '>',
        to,
        subject,
        html,
      });
      if (result?.error) throw new Error('Email provider declined delivery');
      logger.info({ event: 'EMAIL_SENT', templateId });
    } catch (err) {
      logger.error({ event: 'EMAIL_FAILED', templateId });
      throw err;
    }
  }

  /**
   * Send bulk email to multiple recipients.
   * @param {string[]} recipients
   * @param {{ subject: string, templateId: string, variables: object }} options
   */
  async sendBulk(recipients, { subject, templateId, variables }) {
    await Promise.allSettled(
      recipients.map((to) => this.sendTransactional(to, { subject, templateId, variables }))
    );
  }

  /**
   * Render a templated email body. Throws on unknown templateId rather than
   * falling back to raw HTML — the previous fallback JSON-stringified
   * variables into `<p>${JSON.stringify(v)}</p>`, an XSS-in-email surface
   * the moment templateId became attacker-controllable. See S-followup-12.
   * @param {string} templateId
   * @param {object} variables
   * @returns {string} HTML string
   */
  _renderTemplate(templateId, variables) {
    const renderer = EMAIL_TEMPLATES[templateId];
    if (!Object.hasOwn(EMAIL_TEMPLATES, templateId) || typeof renderer !== 'function') {
      throw new ApiError(500, `Unknown email templateId: ${templateId}`, {
        code: 'INVALID_TEMPLATE_ID',
        details: { templateId },
      });
    }
    return renderer(variables || {});
  }
}

module.exports = ResendAdapter;
