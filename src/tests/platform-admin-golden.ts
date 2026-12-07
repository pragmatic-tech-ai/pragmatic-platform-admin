import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.27 (Lane F2: the approvalEmail option, the SMTP settings group and the approval recipients). */
    public static readonly Digest = 'sha256:944cbfeb679812a8ce637e57d3080ab5aaec5301f9a60670efc9f31ac21e22a6'
}
