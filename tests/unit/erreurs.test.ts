import { expect, it } from 'vitest';
import { translate } from '../../src/backend/supabase';

// « Confirm email » resté actif : Supabase répond 429 ou 400 en tentant d'écrire au pseudo.
it.each([
  [{ code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded' }],
  [{ code: 'email_address_invalid', status: 400, message: 'Email address is invalid' }],
  [{ code: 'email_not_confirmed', status: 400 }],
])('%o désigne le réglage Confirm email', (raw) => {
  expect(translate(raw).message).toMatch(/Confirm email/);
});

it('une vraie limite de connexions garde son message', () => {
  expect(translate({ code: 'over_request_rate_limit', status: 429 }).message).toMatch(/Trop de demandes/);
});
