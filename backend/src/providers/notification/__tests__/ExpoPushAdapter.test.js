'use strict';

const { ExpoPushAdapter } = require('../ExpoPushAdapter');

jest.mock('../../../config/providers', () => ({ notification: 'expo' }));
const { setFcmTokenSchema } = require('../../../modules/users/users.validation');
const token = 'ExponentPushToken[local-fixture]';
const payload = { title: 'Visit', body: 'A new request', category: 'PROPOSAL', data: { proposalId: 'fixture' } };

afterEach(() => jest.restoreAllMocks());

test('both Expo token prefixes can register and the stored token can be cleared', () => {
  for (const value of [token, 'ExpoPushToken[local-fixture]', null]) {
    expect(setFcmTokenSchema.validate({ fcmToken: value }).error).toBeUndefined();
  }
});

test('Expo accepts a categorized notification with optional push security', async () => {
  const send = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ data: { status: 'ok', id: 'ticket' } }),
  });
  await expect(new ExpoPushAdapter('fixture').sendPush(token, payload)).resolves.toBe(true);
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('https://exp.host/--/api/v2/push/send');
  expect(options.headers.Authorization).toBe('Bearer fixture');
  expect(JSON.parse(options.body)).toEqual({
    to: token, title: payload.title, body: payload.body, data: payload.data, categoryId: 'PROPOSAL',
  });
});

test('a declined ticket fails delivery and legacy FCM tokens are skipped', async () => {
  const send = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ data: { status: 'error' } }),
  });
  const adapter = new ExpoPushAdapter();
  await expect(adapter.sendPush(token, payload)).rejects.toThrow('Expo declined');
  await expect(adapter.sendPush('direct-fcm-token', payload)).resolves.toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
});
