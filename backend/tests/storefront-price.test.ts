import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storefrontOffer } from '../src/research/storefront-price.js';

const url = 'https://www.monrow.in/products/vegan-flat';
const signal = new AbortController().signal;

test('checks the publisher and returns only scoped, currency-labelled product offers', async () => {
  const transport: typeof fetch = async (input, options) => {
    assert.equal(options?.redirect, 'error');
    if (String(input).endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow: /cart.js');
    assert.equal(String(input), url);
    return new Response(`<script type="application/ld+json">${JSON.stringify({
      '@type': 'Product', name: 'Vegan Flat', brand: { name: 'Monrow' }, offers: [
        { priceCurrency: 'INR', price: 1664, url: '/products/vegan-flat?variant=1' },
        { priceCurrency: 'INR', price: 1799, url: '/products/vegan-flat?variant=2' },
        { priceCurrency: 'INR', price: 99, url: '/products/unrelated' },
        { priceCurrency: 'USD', price: 10 },
      ],
    })}</script>`);
  };
  assert.deepEqual(await storefrontOffer(url, true, signal, transport), {
    title: 'Vegan Flat', brand: 'Monrow', amount: 1664, from: true, url,
  });
});

test('never fetches an unapproved storefront or a robots-excluded product', async () => {
  let calls = 0;
  const transport: typeof fetch = async () => { calls++; return new Response('User-agent: *\nDisallow: /products/'); };
  assert.equal(await storefrontOffer('https://unapproved.example.com/products/shoes', false, signal, transport), null);
  assert.equal(await storefrontOffer(url, false, signal, transport), null);
  assert.equal(calls, 1);
});
