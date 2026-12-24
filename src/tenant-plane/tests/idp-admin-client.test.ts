import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as https from 'node:https';
import * as tls from 'node:tls';
import { IdpAdminClient } from '../idp-admin-client.js';

/** The IdpAdminClient keeps its https.Agent private; the agent stores the options it was built with. */
interface WithAgent
{
    agent: { options: https.AgentOptions };
}

function trustBundleFor(ca: string | Buffer): ReadonlyArray<string | Buffer>
{
    const client = new IdpAdminClient({ baseUrl: 'https://label-idp.hives.example', adminToken: 't', ca });
    const bundle = (client as unknown as WithAgent).agent.options.ca;
    return Array.isArray(bundle) ? (bundle as ReadonlyArray<string | Buffer>) : [bundle as string | Buffer];
}

describe('IdpAdminClient TLS trust', () =>
{
    it('trusts the public roots plus the supplied private CA, so a Let\'s Encrypt-fronted hosted-hive admin URL validates while an internal engine-CA host still does', () =>
    {
        const ca = '-----BEGIN CERTIFICATE-----\nENGINE-CA\n-----END CERTIFICATE-----';
        const bundle = trustBundleFor(ca);
        assert.equal(bundle.length, tls.rootCertificates.length + 1);
        assert.ok(bundle.includes(ca), 'the supplied private CA is still trusted (internal engine-CA host)');
        assert.ok(bundle.includes(tls.rootCertificates[0]!), 'the public roots are trusted (Let\'s Encrypt-fronted public host)');
    });

    it('trusts the public roots when no CA is supplied', () =>
    {
        const bundle = trustBundleFor('');
        assert.equal(bundle.length, tls.rootCertificates.length);
        assert.ok(bundle.includes(tls.rootCertificates[0]!));
    });
});
