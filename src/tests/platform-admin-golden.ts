import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.14 (option hiveDns since C5.2: the hive zone DNS and the ACME DNS-01 answers). */
    public static readonly Digest = 'sha256:23703d81bb252f9d5ab039c76a7869b6ee60216b4a162460887cbc9a9d9e02ff'
}
