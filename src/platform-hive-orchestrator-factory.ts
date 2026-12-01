import { join } from 'node:path'
import { HiveOrchestratorFactory, type IHiveOrchestrator, type HiveRecord } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { type IImageDigest, CryptoImageVerifier, type IImageVerifier, FileKeyStore, type ISignatureStore } from '@pragmatic-tech-ai/pragmatic-release-toolkit'
import { RegistryRefImageDigest } from './image-digest.js'
import { FileSignatureStore } from './signature-store.js'
import { HiveReach } from './hive-reach.js'

/**
 * The platform's orchestrator factory: everything HiveOrchestratorFactory drives, with a kubectl-driven hive's images
 * verified against the given image digests (registry references by default) and the data root's signature and key stores.
 * The platform provisions no cluster of its own.
 */
export class PlatformHiveOrchestratorFactory extends HiveOrchestratorFactory
{
    /** The data-root file of image signatures (written by the platform signer, read by every verifier). */
    public static readonly SignaturesFileName = 'signatures.json'
    /** The data-root directory of the key store (trust-root public keys, the platform signing pair). */
    public static readonly KeysDirName = 'keys'

    /** The control plane's image verifier: the given digests, signature store (the data root's file when none is given:
     *  development tools) and the data root's key store. */
    public static VerifierFor(dataRoot: string, digests: IImageDigest = new RegistryRefImageDigest(), signatures?: ISignatureStore): CryptoImageVerifier
    {
        return new CryptoImageVerifier(
            digests,
            signatures ?? new FileSignatureStore(join(dataRoot, PlatformHiveOrchestratorFactory.SignaturesFileName)),
            new FileKeyStore(join(dataRoot, PlatformHiveOrchestratorFactory.KeysDirName)))
    }

    /** `signatures`: the platform's signature store (the console's Postgres store); omitted, the data root's file. */
    public constructor(localContext?: string, dataRoot?: string, private readonly digests: IImageDigest = new RegistryRefImageDigest(), private readonly signatures?: ISignatureStore)
    {
        super(localContext, dataRoot)
    }

    /** Every push to a hive goes through an orchestrator: none for a hive managed by pulled intents (C3.4, hive-not-pushable). */
    public override For(hive: HiveRecord): IHiveOrchestrator
    {
        HiveReach.Require(hive)
        return super.For(hive)
    }

    protected override Verifier(): IImageVerifier
    {
        return PlatformHiveOrchestratorFactory.VerifierFor(this.dataRoot, this.digests, this.signatures)
    }
}
