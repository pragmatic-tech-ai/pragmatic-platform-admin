import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.22 (re-pinned for the CI_TOKEN/toolkit 0.31.0 re-render; descriptor shape unchanged from the 0.1.20 slim image). */
    public static readonly Digest = 'sha256:95f2640940dfbb19eddc7aea6326f3c18eecf82ad7dd2105354f5bc6a09de39f'
}
