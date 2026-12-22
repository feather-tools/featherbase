// Amounts as a person reads them, for the Admin and the server alike: one home for both (#1707). The UI kit
// re-exports these; its format.ts holds the rest of the web app's formatting.

/**
 * A number at a fixed precision with Indian digit grouping: list cells for Float
 * and Currency columns. The currency symbol is added by the caller.
 */
export function fmtNumber(x: number, precision: number): string {
  return x.toLocaleString('en-IN', { minimumFractionDigits: precision, maximumFractionDigits: precision })
}

// Where each currency's readers live. Rupees are always ₹ with Indian grouping;
// any other currency is written as its own locale writes it (EUR: 1.234.567,50 €).
const CURRENCY_LOCALE: Record<string, string> = { USD: 'en-US', GBP: 'en-GB', EUR: 'de-DE', JPY: 'ja-JP' }

/**
 * An amount with its currency at the precision setting, capped at the currency's
 * ISO 4217 minor unit (JPY 0; INR, USD, EUR 2) as Intl.NumberFormat resolves it:
 * the setting may show fewer decimals, never more (decision 23-Oct-2026, #4332).
 */
export function fmtCurrency(x: number, precision: number, currency: string): string {
  try {
    const minorUnit = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? precision
    const digits = Math.min(precision, minorUnit)
    if (currency === 'INR') {
      // The sign leads the symbol (-₹1,234.00, as fmtExact); round first so -0.001 is ₹0.00.
      const rounded = Number(x.toFixed(digits))
      const grouped = Math.abs(rounded).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
      return `${rounded < 0 ? '-' : ''}₹${grouped}`
    }
    const locale = CURRENCY_LOCALE[currency] ?? 'en-US'
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x)
  } catch {
    // Not an ISO 4217 code: show the amount with the code beside it.
    return `${x.toLocaleString('en-IN', { minimumFractionDigits: precision, maximumFractionDigits: precision })} ${currency}`.trim()
  }
}
