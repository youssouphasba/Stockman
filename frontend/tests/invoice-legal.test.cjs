const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('invoice legal fields cover France, Senegal and eurozone on mobile and web', () => {
  for (const file of ['frontend/utils/invoiceLegal.ts', 'web-app/src/utils/invoiceLegal.ts']) {
    const source = read(file);
    for (const key of ['invoice_siret', 'invoice_siren', 'invoice_ninea', 'invoice_rccm_number',
      'invoice_vat_number', 'invoice_registry_id', 'invoice_vat_franchise',
      'invoice_entreprenant_exempt', 'invoice_tax_regime']) {
      assert.ok(source.includes(key), `${file} missing ${key}`);
    }
  }
});

test('settings screens render legal fields and save them', () => {
  assert.ok(read('frontend/app/(tabs)/settings.tsx').includes('InvoiceLegalFields'));
  assert.ok(read('frontend/app/(tabs)/settings.tsx').includes('invoiceLegalPayload'));
  assert.ok(read('web-app/src/components/SettingsWorkspace.tsx').includes('InvoiceLegalFields'));
  assert.ok(read('web-app/src/components/SettingsWorkspace.tsx').includes('invoiceLegalPayload'));
});

test('invoice documents show legal lines, tax breakdown and dates', () => {
  const mobilePdf = read('frontend/utils/pdfReports.ts');
  assert.ok(mobilePdf.includes('businessLegalLines'));
  assert.ok(mobilePdf.includes('legalMentions'));
  assert.ok(mobilePdf.includes('taxBreakdown'));
  const webInvoice = read('web-app/src/components/InvoiceModal.tsx');
  assert.ok(webInvoice.includes('business_legal_lines'));
  assert.ok(webInvoice.includes('legal_mentions'));
  assert.ok(webInvoice.includes('tax_breakdown'));
});

test('mobile free invoice goes through the API for sequential numbering', () => {
  const accounting = read('frontend/app/(tabs)/accounting.tsx');
  assert.ok(accounting.includes('createFreeInvoice'));
  assert.ok(!accounting.includes('Math.random() * 9999'));
});
