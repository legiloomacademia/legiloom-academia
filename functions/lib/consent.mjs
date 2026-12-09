// What a booking or research submission records about consent: terms and privacy versions, age, and the guardian when under 18.
import { TERMS_VERSION, PRIVACY_VERSION } from '../../public/config.mjs';
import { txt } from '../../public/validate.mjs';

// validateForm has already checked body.adult and body.guardian.
export function consentOf(body, at) {
  const out = { adult: body.adult === true, consent: { terms: TERMS_VERSION, privacy: PRIVACY_VERSION, at } };
  if (!out.adult) out.guardian = { name: txt(body.guardian.name).replace(/\s+/g, ' ').slice(0, 80), email: txt(body.guardian.email).toLowerCase().slice(0, 120), agree: true };
  return out;
}
