/**
 * The site operator's details, shown in the Impressum and the privacy policy
 * (`/legal`). A website offered in Germany must name its operator with a postal
 * address and an email address (§ 5 DDG), and the privacy policy must name the
 * controller (Art. 13 GDPR).
 *
 * `null` fields are not yet supplied; the page then shows a visible
 * placeholder, and `legalDetailsComplete()` is false.
 */
export const LEGAL = {
  name: 'Kailash Budhathoki' as string | null,
  /** Street and number, postcode and town, country: one line each. */
  address: ['Aixerstr. 7', '72072 Tübingen', 'Deutschland'] as readonly string[] | null,
  email: 'kailash.buki@gmail.com',
  donate: 'https://paypal.me/kailashbuki',
  /** When the privacy policy below was last changed. */
  updated: '2026-12-17',
};

export function legalDetailsComplete(): boolean {
  return LEGAL.name !== null && LEGAL.address !== null && LEGAL.address.length > 0;
}
