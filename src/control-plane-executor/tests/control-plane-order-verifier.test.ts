import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { ProtocolVerificationError, SystemProtocolClock, VerificationFailure, type IProtocolClock, type SignedEnvelopeJson } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { ControlPlaneIntentSigner } from '../../control-plane/control-plane-intent-signer.js'
import { ControlPlaneOrderVerifier } from '../control-plane-order-verifier.js'

class Cases
{
    public static readonly HostId = 'frontdoor-host'
    public static readonly Component = 'platform-admin'
    public static readonly TargetDigest = 'sha256:' + 'a'.repeat(64)
    public static readonly TargetVersion = '0.1.43'
    private static readonly KeyType = 'ed25519'
    private static readonly PemFormat = 'pem'

    public static Build(): { Signer: ControlPlaneIntentSigner; Clock: IProtocolClock }
    {
        const pair = generateKeyPairSync(Cases.KeyType, { publicKeyEncoding: { type: 'spki', format: Cases.PemFormat }, privateKeyEncoding: { type: 'pkcs8', format: Cases.PemFormat } })
        const clock = new SystemProtocolClock()
        return { Signer: ControlPlaneIntentSigner.FromPrivatePem(pair.privateKey, Cases.HostId, clock), Clock: clock }
    }

    public static Order(signer: ControlPlaneIntentSigner): SignedEnvelopeJson
    {
        return signer.Sign({ Component: Cases.Component, TargetDigest: Cases.TargetDigest, TargetVersion: Cases.TargetVersion, DumpBeforeRoll: true }).ToJson()
    }
}

describe('ControlPlaneOrderVerifier', () =>
{
    it('verifies a platform-signed order addressed to this host and decodes the body', async () =>
    {
        const { Signer, Clock } = Cases.Build()
        const verifier = new ControlPlaneOrderVerifier(Signer.PublicKey, Cases.HostId, Clock)
        const verified = await verifier.Verify(Cases.Order(Signer))
        assert.equal(verified.Body.Component, Cases.Component)
        assert.equal(verified.Body.TargetDigest, Cases.TargetDigest)
        assert.equal(verified.Body.TargetVersion, Cases.TargetVersion)
        assert.equal(verified.Body.DumpBeforeRoll, true)
    })

    it('builds an equivalent verifier from the platform public key PEM', async () =>
    {
        const { Signer, Clock } = Cases.Build()
        const verifier = ControlPlaneOrderVerifier.FromPublicPem(Signer.PublicKey.ToPem(), Cases.HostId, Clock)
        const verified = await verifier.Verify(Cases.Order(Signer))
        assert.equal(verified.Body.TargetDigest, Cases.TargetDigest)
    })

    it('rejects a tampered body', async () =>
    {
        const { Signer, Clock } = Cases.Build()
        const verifier = new ControlPlaneOrderVerifier(Signer.PublicKey, Cases.HostId, Clock)
        const tampered = JSON.parse(JSON.stringify(Cases.Order(Signer))) as SignedEnvelopeJson
        tampered.Body = { ...(tampered.Body as Record<string, unknown>), TargetDigest: 'sha256:' + 'b'.repeat(64) }
        await assert.rejects(verifier.Verify(tampered), (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.BadSignature)
    })

    it('rejects an order addressed to another host (the audience binds it)', async () =>
    {
        const { Signer, Clock } = Cases.Build()
        const verifier = new ControlPlaneOrderVerifier(Signer.PublicKey, 'other-host', Clock)
        await assert.rejects(verifier.Verify(Cases.Order(Signer)), (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.WrongAudience)
    })

    it('rejects a replay: the same order verifies at most once', async () =>
    {
        const { Signer, Clock } = Cases.Build()
        const verifier = new ControlPlaneOrderVerifier(Signer.PublicKey, Cases.HostId, Clock)
        const order = Cases.Order(Signer)
        await verifier.Verify(order)
        await assert.rejects(verifier.Verify(order), (err: unknown) => err instanceof ProtocolVerificationError && err.Failure === VerificationFailure.Replayed)
    })
})
