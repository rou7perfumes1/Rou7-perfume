export default function customerAccounts(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    return res.end(JSON.stringify({ code: 'METHOD_NOT_ALLOWED' }));
  }
  res.statusCode = 200;
  return res.end(JSON.stringify({ enabled: process.env.CUSTOMER_ACCOUNTS_ENABLED === 'true' }));
}
