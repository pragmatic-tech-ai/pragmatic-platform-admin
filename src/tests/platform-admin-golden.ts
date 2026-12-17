import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.33 (added the `ledger` component option for the D1 register-tenant link since 0.1.32). */
    public static readonly Digest = 'sha256:e930ba8ecc9bd481b07ea2ea0adf996812ad72ac11024b31a8ee6a1be49df1c8'
}
