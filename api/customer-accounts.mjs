import { pushVapidKeys } from '../server/notification-config.mjs';

export function createCustomerAccountsHandler({ env = process.env } = {}) {
  return function customerAccounts(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET');
      return res.end(JSON.stringify({ code: 'METHOD_NOT_ALLOWED' }));
    }
    const enabled = env.CUSTOMER_ACCOUNTS_ENABLED === 'true';
    const google = env.CUSTOMER_GOOGLE_AUTH_ENABLED !== 'false';
    const emailPassword = env.CUSTOMER_EMAIL_AUTH_ENABLED === 'true';
    const pushEnabled = Boolean(pushVapidKeys(env));
    res.statusCode = 200;
    return res.end(JSON.stringify({ enabled, google, emailPassword, pushEnabled }));
  };
}

export default createCustomerAccountsHandler();
