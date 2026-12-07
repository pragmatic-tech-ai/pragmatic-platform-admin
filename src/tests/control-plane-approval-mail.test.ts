import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ControlPlaneServer } from '../server.js'
import { ApprovalMailSettingsError, PlatformAdminApprovalMail } from '../platform-admin-approval-mail.js'

/** The approval email option as the console's start reads it (ControlPlaneServer.ApprovalMailOf, called by Main before
 *  the database is opened): one startup line, or a refused start. */
class StartFixture
{
    public static readonly Password = 'start-smtp-pa55-SENTINEL'

    public readonly Logged: string[] = []
    private readonly dir = mkdtempSync(join(tmpdir(), 'cp-approval-mail-'))

    public get Log(): (line: string) => void
    {
        return line => { this.Logged.push(line) }
    }

    public All(): NodeJS.ProcessEnv
    {
        const M = PlatformAdminApprovalMail
        const passwordFile = join(this.dir, 'smtp-password')
        writeFileSync(passwordFile, StartFixture.Password + '\n')
        return {
            [M.HostEnvVar]: 'smtp.relay.test', [M.PortEnvVar]: '465', [M.TlsEnvVar]: 'implicit', [M.UserEnvVar]: 'mailer',
            [M.PasswordFileEnvVar]: passwordFile, [M.FromEnvVar]: 'noreply@pragmatic.test', [M.NotifyToEnvVar]: 'owner@pragmatic.test',
        }
    }

    public Close(): void
    {
        rmSync(this.dir, { recursive: true, force: true })
    }
}

describe('ControlPlaneServer.ApprovalMailOf (the start)', () =>
{
    it('none set: logs exactly the one off line and turns email off', () =>
    {
        const f = new StartFixture()
        try
        {
            const mail = ControlPlaneServer.ApprovalMailOf({}, f.Log)
            assert.equal(mail.Notifier, undefined)
            assert.deepEqual(f.Logged, ['approval email: off (no SMTP settings)'])
        }
        finally
        {
            f.Close()
        }
    })

    it('all set: logs exactly one on line, without the password', () =>
    {
        const f = new StartFixture()
        try
        {
            const mail = ControlPlaneServer.ApprovalMailOf(f.All(), f.Log)
            assert.ok(mail.Notifier !== undefined)
            assert.equal(f.Logged.length, 1)
            assert.match(f.Logged[0], /^approval email: on /)
            assert.ok(!f.Logged[0].includes(StartFixture.Password))
        }
        finally
        {
            f.Close()
        }
    })

    it('partial (host set, password file missing): refuses the start naming the missing settings, logging nothing', () =>
    {
        const f = new StartFixture()
        try
        {
            const env = f.All()
            delete env[PlatformAdminApprovalMail.PasswordFileEnvVar]
            assert.throws(() => ControlPlaneServer.ApprovalMailOf(env, f.Log), (err: unknown) =>
                err instanceof ApprovalMailSettingsError && err.message.includes(PlatformAdminApprovalMail.PasswordFileEnvVar))
            assert.deepEqual(f.Logged, [])
        }
        finally
        {
            f.Close()
        }
    })
})
