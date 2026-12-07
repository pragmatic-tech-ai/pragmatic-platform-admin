import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApprovalNotice, AutomationLinks, CatalogueConsole } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ApprovalMailNotifier, type IMailSender, type MailMessage, type SmtpSettings } from '@pragmatic-tech-ai/pragmatic-mail'
import { ApprovalMailSettingsError, PlatformAdminApprovalMail } from '../platform-admin-approval-mail.js'

/** Records every mail instead of sending it, and the settings the sender was built over. */
class RecordingSender implements IMailSender
{
    public readonly Sent: MailMessage[] = []

    public constructor(public readonly Settings: SmtpSettings)
    {
    }

    public async Send(message: MailMessage): Promise<void>
    {
        this.Sent.push(message)
    }
}

class ApprovalMailFixture
{
    public static readonly Password = 'sm7p-pa55-SENTINEL'
    public static readonly User = 'mailer-user@relay.test'
    public static readonly PublicUrl = 'https://admin.pragmatic.test'
    public static readonly Recipients = 'owner@pragmatic.test, ops@pragmatic.test OWNER@pragmatic.test'

    public Dir = ''
    public Senders: RecordingSender[] = []

    public get PasswordFile(): string
    {
        return join(this.Dir, 'smtp-password')
    }

    public Open(): void
    {
        this.Dir = mkdtempSync(join(tmpdir(), 'approval-mail-'))
        writeFileSync(this.PasswordFile, ApprovalMailFixture.Password + '\n')
    }

    public Close(): void
    {
        rmSync(this.Dir, { recursive: true, force: true })
    }

    /** Every setting of the group, set. */
    public All(): NodeJS.ProcessEnv
    {
        const M = PlatformAdminApprovalMail
        return {
            [M.HostEnvVar]: 'smtp.relay.test',
            [M.PortEnvVar]: '587',
            [M.TlsEnvVar]: 'starttls',
            [M.UserEnvVar]: ApprovalMailFixture.User,
            [M.PasswordFileEnvVar]: this.PasswordFile,
            [M.FromEnvVar]: 'Pragmatic <noreply@pragmatic.test>',
            [M.NotifyToEnvVar]: ApprovalMailFixture.Recipients,
        }
    }

    public Of(env: NodeJS.ProcessEnv): PlatformAdminApprovalMail
    {
        return PlatformAdminApprovalMail.Of(env, settings =>
        {
            const sender = new RecordingSender(settings)
            this.Senders.push(sender)
            return sender
        })
    }

    /** The error a start with `env` refuses with. */
    public static Refusal(env: NodeJS.ProcessEnv, fixture: ApprovalMailFixture): ApprovalMailSettingsError
    {
        try
        {
            fixture.Of(env)
        }
        catch (err)
        {
            assert.ok(err instanceof ApprovalMailSettingsError, 'a configuration error, not ' + String(err))
            return err
        }
        assert.fail('the start was not refused')
    }
}

describe('PlatformAdminApprovalMail (the SMTP settings group)', () =>
{
    const M = PlatformAdminApprovalMail
    const C = ApprovalMailFixture
    let F: ApprovalMailFixture

    beforeEach(() =>
    {
        F = new ApprovalMailFixture()
        F.Open()
    })
    afterEach(() => F.Close())

    it('none set: approval email is off, with exactly the one off line, and no sender is built', () =>
    {
        const mail = F.Of({})
        assert.equal(mail.Notifier, undefined)
        assert.equal(mail.StartupLine, 'approval email: off (no SMTP settings)')
        assert.equal(F.Senders.length, 0)
    })

    it('blank values count as unset', () =>
    {
        const blank: NodeJS.ProcessEnv = {}
        for (const name of M.Settings)
        {
            blank[name] = '  '
        }
        assert.equal(F.Of(blank).Notifier, undefined)
    })

    it('partial (host set, password file missing): refuses the start, naming every missing setting and never a value', () =>
    {
        const env = { [M.HostEnvVar]: 'smtp.relay.test', [M.UserEnvVar]: C.User }
        const err = C.Refusal(env, F)
        for (const missing of [M.PortEnvVar, M.TlsEnvVar, M.PasswordFileEnvVar, M.FromEnvVar, M.NotifyToEnvVar])
        {
            assert.ok(err.message.includes(missing), 'names ' + missing + ': ' + err.message)
        }
        assert.ok(!err.message.includes(M.HostEnvVar + ','), 'does not name a set setting as missing')
        assert.ok(!err.message.includes('smtp.relay.test') && !err.message.includes(C.User), 'no value in the message')
    })

    it('all but the password file: refuses, naming the password file setting only', () =>
    {
        const env = F.All()
        delete env[M.PasswordFileEnvVar]
        const err = C.Refusal(env, F)
        assert.ok(err.message.includes(M.PasswordFileEnvVar))
        for (const set of [M.HostEnvVar, M.PortEnvVar, M.TlsEnvVar, M.UserEnvVar, M.FromEnvVar, M.NotifyToEnvVar])
        {
            assert.ok(!err.message.includes(set), 'does not name ' + set)
        }
    })

    it('only the optional CA file set: still a partial group, refused', () =>
    {
        const err = C.Refusal({ [M.CaFileEnvVar]: join(F.Dir, 'ca.pem') }, F)
        assert.ok(err.message.includes(M.HostEnvVar))
    })

    it('all set: the mail notifier over an SMTP sender of exactly those settings, the password read from its file', () =>
    {
        const mail = F.Of(F.All())
        assert.ok(mail.Notifier instanceof ApprovalMailNotifier)
        assert.equal(F.Senders.length, 1)
        const settings = F.Senders[0].Settings
        assert.equal(settings.Host, 'smtp.relay.test')
        assert.equal(settings.Port, 587)
        assert.equal(settings.Tls, 'starttls')
        assert.equal(settings.User, C.User)
        assert.equal(settings.FromAddress, 'noreply@pragmatic.test')
        assert.equal(settings.RevealPassword(), C.Password)
    })

    it('all set: the startup line says on, names the relay and the recipient count, never the password, user or addresses', () =>
    {
        const line = F.Of(F.All()).StartupLine
        assert.match(line, /^approval email: on /)
        assert.ok(line.includes('smtp.relay.test:587'), line)
        assert.ok(line.includes('2 recipients'), line)
        for (const secret of [C.Password, C.User, 'owner@pragmatic.test', 'ops@pragmatic.test'])
        {
            assert.ok(!line.includes(secret), 'the line holds no ' + secret)
        }
    })

    it('all set, a malformed value: a startup configuration error naming that setting, never the password', () =>
    {
        const cases: Array<[string, string]> = [[M.HostEnvVar, 'bad host!'], [M.PortEnvVar, '70000'], [M.TlsEnvVar, 'plain'], [M.UserEnvVar, 'two\nlines'], [M.FromEnvVar, 'not an address']]
        for (const [name, value] of cases)
        {
            const err = C.Refusal({ ...F.All(), [name]: value }, F)
            assert.ok(err.message.startsWith(name + ': '), name + ' -> ' + err.message)
            assert.ok(!err.message.includes(C.Password))
        }
    })

    it('all set, an unreadable password file or CA file: refused naming that setting', () =>
    {
        const password = C.Refusal({ ...F.All(), [M.PasswordFileEnvVar]: join(F.Dir, 'absent') }, F)
        assert.ok(password.message.startsWith(M.PasswordFileEnvVar + ': '), password.message)
        const ca = C.Refusal({ ...F.All(), [M.CaFileEnvVar]: join(F.Dir, 'absent-ca.pem') }, F)
        assert.ok(ca.message.startsWith(M.CaFileEnvVar + ': '), ca.message)
    })

    it('all set, a malformed recipient: refused naming the setting and its position, not the list', () =>
    {
        const env = { ...F.All(), [M.NotifyToEnvVar]: 'owner@pragmatic.test not-an-address' }
        const err = C.Refusal(env, F)
        assert.ok(err.message.startsWith(M.NotifyToEnvVar + ': '), err.message)
        assert.ok(err.message.includes('2'), err.message)
        assert.ok(!err.message.includes('owner@pragmatic.test'), err.message)
    })

    it('the mail names the console as Pragmatic platform admin', async () =>
    {
        const mail = F.Of(F.All())
        const notifier = mail.Notifier as ApprovalMailNotifier
        const gate = mail.GateOptions(C.PublicUrl)
        const link = gate.Links?.For('ap-1')
        const message = notifier.MessageFor(new ApprovalNotice('ap-1', 'platform.releases.refresh', 'coordinator', new Date(0), new Date(1000), link, CatalogueConsole.Platform))
        assert.ok(message.Text.includes(M.ConsoleTitle), message.Text)
        assert.equal(M.ConsoleTitle, 'Pragmatic platform admin')
    })

    it('gate options: the platform console kind, links over the public URL, and the notifier when mail is on', () =>
    {
        const mail = F.Of(F.All())
        const options = mail.GateOptions(C.PublicUrl)
        assert.equal(options.Console, CatalogueConsole.Platform)
        assert.ok(options.Links instanceof AutomationLinks)
        assert.equal(options.Links.For('ap-1'), C.PublicUrl + '/?approval=ap-1')
        assert.equal(options.Notifier, mail.Notifier)
    })

    it('gate options: no public URL (operator sign-in off) gives no links; mail off gives no notifier', () =>
    {
        const options = F.Of({}).GateOptions(undefined)
        assert.equal(options.Console, CatalogueConsole.Platform)
        assert.equal(options.Links, undefined)
        assert.equal(options.Notifier, undefined)
    })
})
