'use strict';

const NotificationProvider = require('../interfaces/NotificationProvider');

const expoPushToken = /^(?:Expo|Exponent)PushToken\[[\w-]{1,480}\]$/;

class ExpoPushAdapter extends NotificationProvider {
  constructor(accessToken) {
    super();
    this.accessToken = accessToken;
  }

  async sendPush(token, { title, body, data, category }) {
    if (!expoPushToken.test(token)) return false;
    const headers = { 'Content-Type': 'application/json' };
    if (this.accessToken) headers.Authorization = 'Bearer ' + this.accessToken;
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ to: token, title, body, data, categoryId: category }),
    });
    if (!response.ok) throw new Error('Expo push request failed (' + response.status + ')');
    const { data: ticket } = await response.json();
    if (ticket?.status !== 'ok' || !ticket.id) throw new Error('Expo declined the notification');
    return true;
  }
}

module.exports = { ExpoPushAdapter, expoPushToken };
