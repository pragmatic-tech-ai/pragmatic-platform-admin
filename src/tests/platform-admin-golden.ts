import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.24 (C5.2 follow-ups A+B: ingress-address handler, relayed enrol; shared 0.37 wave + re-render; descriptor shape unchanged — version bump only). */
    public static readonly Digest = 'sha256:2b259158601a545e9b7e19d15e9bdb361df49180fa4ddeeab1ce2682dad77922'
}
