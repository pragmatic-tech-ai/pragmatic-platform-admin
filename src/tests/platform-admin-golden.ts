import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.34 (the register-ledger operator reconcile action since 0.1.33; descriptor changes only in its version,
     *  the catalogue is not part of the signed descriptor). */
    public static readonly Digest = 'sha256:d18bcafbebc6efdc84dcc56af4e033908f4f14d2465d8c1329d0103a5ea604a3'
}
