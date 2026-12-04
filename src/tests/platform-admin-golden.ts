import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.23 (re-pinned for the portal DataGrid tables; descriptor shape unchanged — version bump only). */
    public static readonly Digest = 'sha256:da783d8b96a89f037bb4cfc90c1e4f4cde6cc14c8961e8dab2a5cb900388bc48'
}
