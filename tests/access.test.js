import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { getAccessIdentity } from '../src/lib/server/access.js';

async function withEnvironment(values, operation) {
  const names = Object.keys(values);
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  try {
    return await operation();
  } finally {
    for (const name of names) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test('Cloudflare Access fails closed when issuer or audience is not configured', async () => {
  await withEnvironment({ CLOUDFLARE_ACCESS_ISSUER: undefined, CLOUDFLARE_ACCESS_AUD: undefined }, async () => {
    const identity = await getAccessIdentity(new Request('https://catalog.example.invalid/'));
    assert.equal(identity.configured, false);
    assert.equal(identity.authenticated, false);
    assert.equal(identity.role, null);
  });
});

test('Cloudflare Access requires a JWT even when verifier settings are present', async () => {
  await withEnvironment({
    CLOUDFLARE_ACCESS_ISSUER: 'https://team.cloudflareaccess.com',
    CLOUDFLARE_ACCESS_AUD: 'example-audience'
  }, async () => {
    const identity = await getAccessIdentity(new Request('https://catalog.example.invalid/'));
    assert.equal(identity.configured, true);
    assert.equal(identity.authenticated, false);
    assert.equal(identity.role, null);
  });
});

test('Cloudflare JWT signatures, issuer, audience, and role allowlists are enforced', async () => {
  const issuer = 'https://team.cloudflareaccess.com';
  const audience = 'soundvault-audience';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'soundvault-test-key';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  const jwks = createLocalJWKSet({ keys: [publicJwk] });

  async function tokenFor(email, aud = audience) {
    return new SignJWT({ email })
      .setProtectedHeader({ alg: 'RS256', kid: publicJwk.kid })
      .setIssuer(issuer)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
  }

  await withEnvironment({
    CLOUDFLARE_ACCESS_ISSUER: issuer,
    CLOUDFLARE_ACCESS_AUD: audience,
    SOUNDVAULT_ADMIN_EMAILS: 'admin@example.invalid',
    SOUNDVAULT_USER_EMAILS: 'member@example.invalid'
  }, async () => {
    const identityFor = async (token) => getAccessIdentity(new Request('https://catalog.example.invalid/', {
      headers: { 'Cf-Access-Jwt-Assertion': token }
    }), { jwks });

    assert.equal((await identityFor(await tokenFor('ADMIN@example.invalid'))).role, 'admin');
    assert.equal((await identityFor(await tokenFor('member@example.invalid'))).role, 'user');
    const unknown = await identityFor(await tokenFor('other@example.invalid'));
    assert.equal(unknown.authenticated, true);
    assert.equal(unknown.role, null);
    assert.equal((await identityFor(await tokenFor('admin@example.invalid', 'wrong-audience'))).authenticated, false);
  });
});
