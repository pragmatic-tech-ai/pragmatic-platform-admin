import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.25 (agentic identities Lane C2: automation gate, approvals, policy; shared 0.38; descriptor shape unchanged — version bump only). */
    public static readonly Digest = 'sha256:9b6fb14b749137c85712fa055154f8b91ed22516a795f66b21ea60961d292274'
}
