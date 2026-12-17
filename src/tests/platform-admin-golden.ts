import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.35 (the legacy pre-Scope entitlement-statement upgrade at sink open; descriptor changes only in its
     *  version, the catalogue is not part of the signed descriptor). */
    public static readonly Digest = 'sha256:5719f88e1883e80191fa8c3f65a76a7a3305fca2df251c51b2ed214b60d2b626'
}
