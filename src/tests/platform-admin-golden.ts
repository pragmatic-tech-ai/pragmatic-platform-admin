import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.32 (only the version field changed since 0.1.31). */
    public static readonly Digest = 'sha256:f6f92d22f09b8e75ea10423e979c6b3710ceedc9b0644f981ad0afe41bc1bc82'
}
