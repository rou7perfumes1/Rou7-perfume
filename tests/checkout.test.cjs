const assert = require('node:assert/strict');
const test = require('node:test');
const { validateCheckoutInput, reconcileCartStock, callSupaRpc } = require('../order-security.js');

const contact = {
  name: 'Checkout Test',
  phone: '٠١٠٠٠٠٠٠٠٠٠',
  cart: [{ id: 'rose', qty: 1 }],
};

test('checkout sends the governorate, district and street as the stored delivery address', () => {
  const order = validateCheckoutInput({
    ...contact, governorate: 'الغربية', district: '  طنطا  ', address: '  ٣٧ شارع المثال، الدور ٢  ',
  });
  assert.equal(order.address, 'الغربية، طنطا، ٣٧ شارع المثال، الدور ٢');
  assert.equal(order.phone, '01000000000');
});

test('the checkout validates each address field independently and preserves legacy addresses', () => {
  const address = '37 Example Street';
  assert.throws(() => validateCheckoutInput({ ...contact, governorate: '', district: 'Tanta', address }), { code: 'INVALID_GOVERNORATE' });
  assert.throws(() => validateCheckoutInput({ ...contact, governorate: 'Gharbia', district: '  ', address }), { code: 'INVALID_DISTRICT' });
  assert.throws(() => validateCheckoutInput({ ...contact, governorate: 'Gharbia', district: 'Tanta', address: '37' }), { code: 'INVALID_ADDRESS' });
  assert.equal(validateCheckoutInput({ ...contact, address }).address, address);
});

test('a refreshed catalog removes unavailable products and caps the total across sizes', () => {
  const cart = [
    { id: 'sold-out', qty: 1 },
    { id: 'missing', qty: 1 },
    { id: 'rose', qty: 1, selectedSize: '50 ml' },
    { id: 'rose', qty: 2, selectedSize: '100 ml' },
    { id: 'untracked', qty: 2 },
  ];
  const catalog = [
    { id: 'sold-out', in_stock: false, stock_quantity: 0 },
    { id: 'rose', in_stock: true, stock_quantity: '2' },
    { id: 'untracked', in_stock: true, stock_quantity: '' },
  ];
  assert.deepEqual(reconcileCartStock(cart, catalog), [cart[2], { ...cart[3], qty: 1 }, cart[4]]);
  assert.equal(cart[3].qty, 2);
});

test('an item rejected by the server as sold out is classified as a stock conflict', async () => {
  await assert.rejects(callSupaRpc('https://store.example.test', 'public-key', 'create_public_order', {}, {
    fetchImpl: async () => new Response(JSON.stringify({ code: 'P0001', message: 'NOT_IN_STOCK' }), { status: 400 }),
  }), { code: 'INSUFFICIENT_STOCK' });
});
