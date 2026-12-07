import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.26 plus the approvalEmail option (Lane F2: the SMTP settings group and the approval recipients). */
    public static readonly Digest = 'sha256:36c27b8ea4df2ff864084714c7f988441f1a6d886b217a115cae31f1cc6ed2ed'
}
