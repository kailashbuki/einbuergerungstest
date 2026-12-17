// The Impressum and privacy policy, in German (binding) and English. Kept as
// code rather than in the UI string files: legal text is reviewed as a whole,
// not translated key by key, and only these two languages are maintained.
//
// Every processing the app actually does is listed; if a feature that sends
// data anywhere is added or removed, this text changes with it.

import type { ReactNode } from 'react';
import { LEGAL } from '@/config/legal';

const MISSING = '[noch einzutragen / to be supplied]';

function Operator(): ReactNode {
  return (
    <p data-testid="legal-operator">
      {LEGAL.name ?? MISSING}
      <br />
      {(LEGAL.address ?? [MISSING]).map((line) => (
        <span key={line}>
          {line}
          <br />
        </span>
      ))}
      E-Mail: <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>
    </p>
  );
}

const ext = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {label}
  </a>
);

export function LegalDe(): ReactNode {
  return (
    <>
      <h2 id="impressum">Impressum</h2>
      <p>Angaben gemäß § 5 DDG</p>
      <Operator />
      <p>
        einbt.de ist eine private, unabhängige Lernhilfe und kein Angebot des Bundesamts für Migration und Flüchtlinge
        (BAMF) oder einer anderen Behörde. Verbindlich sind allein der amtliche Fragenkatalog und die zuständige
        Behörde.
      </p>

      <h2 id="datenschutz">Datenschutzerklärung</h2>
      <p>Stand: {LEGAL.updated}</p>

      <h3>Verantwortlicher</h3>
      <Operator />

      <h3>Grundsatz</h3>
      <p>
        Die App funktioniert ohne Konto. Lernfortschritt, Einstellungen und Notizen werden nur auf dem eigenen Gerät
        gespeichert (im Browser-Speicher IndexedDB) und verlassen es nicht, solange die Synchronisierung nicht genutzt
        wird. Es werden keine Cookies gesetzt und keine Werbung angezeigt.
      </p>

      <h3>Hosting</h3>
      <p>
        Die Website wird von GitHub Pages bereitgestellt (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA
        94107, USA). Beim Aufruf verarbeitet GitHub technisch notwendige Daten wie IP-Adresse, Zeitpunkt, aufgerufene
        Datei und Browserkennung, um die Seite auszuliefern und vor Missbrauch zu schützen. Rechtsgrundlage ist Art. 6
        Abs. 1 lit. f DSGVO (berechtigtes Interesse an einer sicheren Bereitstellung). GitHub ist nach dem EU-US Data
        Privacy Framework zertifiziert.{' '}
        {ext(
          'https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement',
          'Datenschutzerklärung von GitHub',
        )}
      </p>

      <h3>Nutzungsstatistik (GoatCounter)</h3>
      <p>
        Besuche werden anonym mit GoatCounter (goatcounter.com) gezählt. Übermittelt werden die aufgerufene Seite (ohne
        persönliche Kennungen), die verweisende Website und die Bildschirmgröße; GoatCounter leitet daraus Land und
        Browser ab. Es werden keine Cookies verwendet und keine Profile gebildet; Besucher werden nur über einen täglich
        wechselnden, nicht umkehrbaren Hash unterschieden. Browser mit aktiviertem „Do Not Track“ oder „Global Privacy
        Control“ werden nicht gezählt. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an der
        Verbesserung des Angebots).{' '}
        {ext('https://www.goatcounter.com/help/privacy', 'Datenschutzhinweise von GoatCounter')}
      </p>

      <h3>Anmeldung und Synchronisierung (Google Firebase)</h3>
      <p>
        Wer sich freiwillig mit Google anmeldet, um den Fortschritt zwischen Geräten abzugleichen, dessen
        Google-Konto-ID, E-Mail-Adresse und Name sowie Lernfortschritt, Einstellungen und Notizen werden bei Google
        Firebase (Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland, und Google LLC, USA)
        gespeichert. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO (Bereitstellung der gewünschten Funktion). Google
        ist nach dem EU-US Data Privacy Framework zertifiziert. Das Konto und alle gespeicherten Daten lassen sich
        jederzeit unter Einstellungen → Konto löschen entfernen.{' '}
        {ext('https://firebase.google.com/support/privacy', 'Datenschutz bei Firebase')}
      </p>

      <h3>Feedback (Web3Forms)</h3>
      <p>
        Nachrichten über „Feedback senden“ oder „Frage melden“ werden über den Dienst Web3Forms (web3forms.com) per
        E-Mail an den Verantwortlichen zugestellt: der eingegebene Text, die freiwillig angegebene E-Mail-Adresse, die
        betroffene Frage sowie App-Version, Sprachen, Bundesland, Bildschirmgröße und Browserkennung. Rechtsgrundlage
        ist Art. 6 Abs. 1 lit. f DSGVO (Bearbeitung der Anfrage). Die Nachrichten werden gelöscht, sobald sie erledigt
        sind. {ext('https://web3forms.com/privacy', 'Datenschutzerklärung von Web3Forms')}
      </p>

      <h3>Vorlesen</h3>
      <p>
        Die Vorlesefunktion nutzt die Sprachausgabe des Browsers. Manche Browser verwenden dafür Online-Stimmen ihres
        Herstellers und übermitteln den vorzulesenden Text an diesen.
      </p>

      <h3>Spenden (PayPal)</h3>
      <p>
        Der Spenden-Link führt zu PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., 22-24 Boulevard Royal, L-2449
        Luxemburg). Daten werden erst dort und nur bei einer Spende verarbeitet; es gilt die Datenschutzerklärung von
        PayPal.
      </p>

      <h3>Ihre Rechte</h3>
      <p>
        Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit
        und Widerspruch (Art. 15–21 DSGVO). Wenden Sie sich dazu an die oben genannte E-Mail-Adresse. Außerdem können
        Sie sich bei einer Datenschutz-Aufsichtsbehörde beschweren, etwa der Ihres Bundeslandes.
      </p>
    </>
  );
}

export function LegalEn(): ReactNode {
  return (
    <>
      <p>
        <em>This is a translation. The German version is binding.</em>
      </p>
      <h2 id="impressum">Legal notice (Impressum)</h2>
      <p>Information pursuant to § 5 DDG</p>
      <Operator />
      <p>
        einbt.de is a private, independent study aid and not a service of the Federal Office for Migration and Refugees
        (BAMF) or any other authority. Only the official question catalogue and the responsible authority are binding.
      </p>

      <h2 id="datenschutz">Privacy policy</h2>
      <p>Last updated: {LEGAL.updated}</p>

      <h3>Controller</h3>
      <Operator />

      <h3>In short</h3>
      <p>
        The app works without an account. Learning progress, settings and notes are stored only on the device (in the
        browser's IndexedDB storage) and do not leave it unless sync is used. No cookies are set and no ads are shown.
      </p>

      <h3>Hosting</h3>
      <p>
        The website is served by GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107,
        USA). When the site is opened, GitHub processes technically necessary data such as IP address, time, requested
        file and browser identifier, to deliver the site and protect it from abuse. Legal basis: Art. 6(1)(f) GDPR
        (legitimate interest in secure delivery). GitHub is certified under the EU-US Data Privacy Framework.{' '}
        {ext(
          'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
          'GitHub privacy statement',
        )}
      </p>

      <h3>Usage statistics (GoatCounter)</h3>
      <p>
        Visits are counted anonymously with GoatCounter (goatcounter.com). Sent are the page viewed (without personal
        identifiers), the referring website and the screen size; GoatCounter derives country and browser from them. No
        cookies are used and no profiles are built; visitors are told apart only by a daily changing, irreversible hash.
        Browsers with “Do Not Track” or “Global Privacy Control” enabled are not counted. Legal basis: Art. 6(1)(f) GDPR
        (legitimate interest in improving the service).{' '}
        {ext('https://www.goatcounter.com/help/privacy', 'GoatCounter privacy notes')}
      </p>

      <h3>Sign-in and sync (Google Firebase)</h3>
      <p>
        For anyone who chooses to sign in with Google to sync progress between devices, the Google account ID, email
        address and name, as well as learning progress, settings and notes, are stored with Google Firebase (Google
        Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland, and Google LLC, USA). Legal basis: Art. 6(1)(b)
        GDPR (providing the requested feature). Google is certified under the EU-US Data Privacy Framework. The account
        and all stored data can be removed at any time under Settings → Delete your account.{' '}
        {ext('https://firebase.google.com/support/privacy', 'Privacy and Firebase')}
      </p>

      <h3>Feedback (Web3Forms)</h3>
      <p>
        Messages sent with “Send feedback” or “Report this question” are delivered by email to the controller through
        the Web3Forms service (web3forms.com): the text entered, the email address if given, the question concerned, and
        the app version, languages, Bundesland, screen size and browser identifier. Legal basis: Art. 6(1)(f) GDPR
        (handling the request). Messages are deleted once dealt with.{' '}
        {ext('https://web3forms.com/privacy', 'Web3Forms privacy policy')}
      </p>

      <h3>Read aloud</h3>
      <p>
        Reading aloud uses the browser's speech function. Some browsers use online voices from their vendor and send the
        text to be read to that vendor.
      </p>

      <h3>Donations (PayPal)</h3>
      <p>
        The donation link leads to PayPal (PayPal (Europe) S.à r.l. et Cie, S.C.A., 22-24 Boulevard Royal, L-2449
        Luxembourg). Data is processed only there and only for a donation; PayPal's privacy policy applies.
      </p>

      <h3>Your rights</h3>
      <p>
        You have the right of access, rectification, erasure, restriction of processing, data portability and objection
        (Art. 15–21 GDPR). Write to the email address above. You may also lodge a complaint with a data protection
        supervisory authority, for example that of your Bundesland.
      </p>
    </>
  );
}
