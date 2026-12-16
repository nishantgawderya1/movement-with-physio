// Both sockets and HTTP requests use this one session. Invalidate outstanding
// token reads when Clerk switches accounts, even without an intervening logout.
let fetchToken = null;
let mongoId = null;
export const tokenProvider = {
  setTokenFetcher(fn) { fetchToken = fn; },
  setMyUserId(id) { mongoId = id; },
  getMyUserId() { return mongoId; },
  async getToken() {
    const current = fetchToken;
    if (!current) return null;
    try {
      const token = await current();
      return current === fetchToken ? token : null;
    } catch {
      return null;
    }
  },
};
