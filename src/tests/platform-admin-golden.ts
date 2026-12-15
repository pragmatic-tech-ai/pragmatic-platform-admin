import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.30 (only the version field changed since 0.1.29). */
    public static readonly Digest = 'sha256:9139e3f2918ee0c678397c8e47b7b86ca19bed7228d30ba03dd0c0a370075d73'
}
