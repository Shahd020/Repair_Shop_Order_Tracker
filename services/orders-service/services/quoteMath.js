// Quote calculation (Service 1). Pure function -> unit-tested without a database.
//   total = parts + labour_hours x LABOUR_RATE + VAT
//   LABOUR_RATE = 150 EGP/h and VAT = 14% (project spec), overridable by config (env).
//   Warranty repairs: labour is free (rate 0), parts are still charged.
// Money is calculated in whole PIASTRES (1/100 EGP) so floating-point errors like
// 0.1 + 0.2 = 0.30000000000000004 can never appear in a price.

const LABOUR_RATE = Number(process.env.LABOUR_RATE || 150);
const VAT_RATE = Number(process.env.VAT_RATE || 0.14);

const toCents = (egp) => Math.round(egp * 100);
const toEgp = (cents) => cents / 100;

/**
 * @returns {{ partsCost, labourHours, labourRate, labourCost, subtotal, tax, total, exceedsEstimate }}
 */
function computeQuote({ partsCost, labourHours, isWarranty, initialEstimate }) {
  const labourRate = isWarranty ? 0 : LABOUR_RATE;
  const partsCents = toCents(partsCost);
  const labourCents = Math.round(labourHours * toCents(labourRate));
  const subtotalCents = partsCents + labourCents;
  const taxCents = Math.round(subtotalCents * VAT_RATE);
  const totalCents = subtotalCents + taxCents;

  return {
    partsCost: toEgp(partsCents),
    labourHours,
    labourRate,
    labourCost: toEgp(labourCents),
    subtotal: toEgp(subtotalCents),
    tax: toEgp(taxCents),
    total: toEgp(totalCents),
    exceedsEstimate: totalCents > toCents(initialEstimate),
  };
}

module.exports = { computeQuote, LABOUR_RATE, VAT_RATE };
