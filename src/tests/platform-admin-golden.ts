import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.26 (portal fix: Approvals + Automation read and write the console's real automation shapes; descriptor shape unchanged — version bump only). */
    public static readonly Digest = 'sha256:a313345a14e7a482f4175594073b194d9b4482e718bdb53441afb5327b0eb963'
}
