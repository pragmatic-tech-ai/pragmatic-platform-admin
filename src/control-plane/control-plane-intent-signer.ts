import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto'
import type { ControlPlaneUpgradeCore } from './control-plane-upgrade-intent.js'

/** What signing a core yields: the canonical wire text, its digest, and the detached signature under the key. */
export type ControlPlaneSignature =
{
    signed: string
    digest: string
    signature: string
    signatureAlg: string
    keyRef: string
}

/**
 * Signs a control-plane self-upgrade intent's core under the platform signing key — the same Ed25519 key that is the
 * default trust root of every hive — so the frontdoor host executor can verify authenticity before acting. The core is
 * serialized canonically (keys sorted recursively) so the bytes are stable across processes, hashed for a content
 * digest, and signed with a detached Ed25519 signature. Verification re-derives nothing: it checks the signature over
 * the exact `signed` text the record carries.
 */
export class ControlPlaneIntentSigner
{
    /** The signature algorithm recorded on each intent (Ed25519 signs with a null digest algorithm). */
    public static readonly Algorithm = 'ed25519'
    private static readonly DigestAlgorithm = 'sha256'
    private static readonly DigestPrefix = 'sha256:'
    private static readonly HexEncoding = 'hex'
    private static readonly Base64Encoding = 'base64'
    private static readonly Utf8Encoding = 'utf8'

    public constructor(private readonly privateKey: KeyObject, public readonly KeyRef: string)
    {
    }

    /** Builds a signer from the platform signing key's private PEM (as the key store serves it). */
    public static FromPrivatePem(privatePem: string, keyRef: string): ControlPlaneIntentSigner
    {
        return new ControlPlaneIntentSigner(createPrivateKey(privatePem), keyRef)
    }

    /** Signs `core`, returning the canonical text, its digest and the detached signature. */
    public Sign(core: ControlPlaneUpgradeCore): ControlPlaneSignature
    {
        const C = ControlPlaneIntentSigner
        const signed = C.Canonical(core)
        const bytes = Buffer.from(signed, C.Utf8Encoding)
        const signature = sign(null, bytes, this.privateKey).toString(C.Base64Encoding)
        const digest = C.DigestPrefix + createHash(C.DigestAlgorithm).update(bytes).digest(C.HexEncoding)
        return { signed, digest, signature, signatureAlg: C.Algorithm, keyRef: this.KeyRef }
    }

    /** The public half of the signing key — the trust root an executor (or a test) verifies against. */
    public PublicKey(): KeyObject
    {
        return createPublicKey(this.privateKey)
    }

    /** Checks a detached signature over the exact `signed` text under `publicKey`. */
    public static Verify(signed: string, signature: string, publicKey: KeyObject): boolean
    {
        const C = ControlPlaneIntentSigner
        return verify(null, Buffer.from(signed, C.Utf8Encoding), publicKey, Buffer.from(signature, C.Base64Encoding))
    }

    /** A deterministic JSON serialization of `value`: object keys sorted recursively, so the bytes never drift. */
    public static Canonical(value: unknown): string
    {
        return JSON.stringify(ControlPlaneIntentSigner.Ordered(value))
    }

    private static Ordered(value: unknown): unknown
    {
        if (Array.isArray(value))
        {
            return value.map(item => ControlPlaneIntentSigner.Ordered(item))
        }
        if (value !== null && typeof value === 'object')
        {
            const source = value as Record<string, unknown>
            const ordered: Record<string, unknown> = {}
            for (const key of Object.keys(source).sort())
            {
                ordered[key] = ControlPlaneIntentSigner.Ordered(source[key])
            }
            return ordered
        }
        return value
    }
}
