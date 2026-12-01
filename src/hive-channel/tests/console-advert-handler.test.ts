import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { AgentExchangeRefusal, ConsoleAdvert, ConsoleAdvertAccepted, ConsoleDomainVerified, ConsoleDomainVerify, MessageKind, ParticipantRole, type VerifiedMessage } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { DomainNotClaimedError, DomainVerifyThrottledError, type DomainVerificationAnswer } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { ConsoleNotEnabledError, InvalidConsoleAdvertError, type ConsoleAdvertOutcome, type ConsoleAdvertReceiver } from '../../console-advert-receiver.js'
import type { PlatformHiveRecord } from '../../platform-records.js'
import { ConsoleAdvertHandler, ConsoleDomainVerifyHandler } from '../console-advert-handler.js'
import { AgentExchangeRefusedError } from '../platform-agent-exchange.js'

class AdvertCases
{
    public static readonly HiveId = 'hvabc'
    public static readonly BodyHiveId = 'hvevil'
    public static readonly ConsoleUrl = 'https://console.hvabc.example'
    public static readonly Ok = 'ok.example'
    public static readonly Bad = 'bad.example'
    public static readonly ResetAt = '2026-12-01T00:00:00.000Z'
    public static readonly Token = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ-_'
    public static readonly CheckedAt = '2026-12-01T01:00:00.000Z'
    public static readonly LeftAt = '2026-11-30T00:00:00.000Z'

    public static Hives(known: boolean, leftAt?: string): { GetHive(id: string): PlatformHiveRecord | undefined, Asked: string[] }
    {
        const asked: string[] = []
        return {
            Asked: asked,
            GetHive: (id: string) =>
            {
                asked.push(id)
                return known ? ({ id: AdvertCases.HiveId, tenantId: 't1', leftAt } as PlatformHiveRecord) : undefined
            },
        }
    }

    public static Answer(): DomainVerificationAnswer
    {
        return { domain: AdvertCases.Ok, token: AdvertCases.Token, verified: true, state: 'verified' as DomainVerificationAnswer['state'], lastCheckedAt: AdvertCases.CheckedAt }
    }

    public static Receiver(outcome: Partial<ConsoleAdvertOutcome>): { Receiver: ConsoleAdvertReceiver, Received: unknown[][], Verified: unknown[][] }
    {
        const received: unknown[][] = []
        const verified: unknown[][] = []
        const receiver = {
            Receive: async (hiveId: string, body: unknown) =>
            {
                received.push([hiveId, body])
                return { record: {}, refusedEmailDomains: [AdvertCases.Bad], ...outcome }
            },
            VerifyDomain: async (hiveId: string, body: unknown) =>
            {
                verified.push([hiveId, body])
                return AdvertCases.Answer()
            },
        } as unknown as ConsoleAdvertReceiver
        return { Receiver: receiver, Received: received, Verified: verified }
    }

    /** A receiver whose Receive and VerifyDomain both throw `error`, for the refusal-translation cases. */
    public static Throwing(error: Error): ConsoleAdvertReceiver
    {
        return {
            Receive: async () => { throw error },
            VerifyDomain: async () => { throw error },
        } as unknown as ConsoleAdvertReceiver
    }

    public static Message<T>(body: T, issuerId: string = AdvertCases.HiveId): VerifiedMessage<T>
    {
        return { Issuer: { Id: issuerId, Role: ParticipantRole.Hive }, Body: body } as unknown as VerifiedMessage<T>
    }

    public static Advert(): ConsoleAdvert
    {
        return ConsoleAdvert.Parse({ ConsoleUrl: AdvertCases.ConsoleUrl, Fingerprints: [], EmailDomains: [AdvertCases.Ok, AdvertCases.Bad] })
    }
}

describe('ConsoleAdvertHandler', () =>
{
    it('applies the advert under the verified signed identity, not the body', async () =>
    {
        const hives = AdvertCases.Hives(true)
        const spy = AdvertCases.Receiver({ ownerResetAt: AdvertCases.ResetAt, domainVerifications: [AdvertCases.Answer()] })
        const answer = await new ConsoleAdvertHandler(hives, spy.Receiver).Handle(AdvertCases.Message(AdvertCases.Advert(), AdvertCases.HiveId))
        assert.deepEqual(hives.Asked, [AdvertCases.HiveId])
        assert.deepEqual(spy.Received, [[AdvertCases.HiveId, { consoleUrl: AdvertCases.ConsoleUrl, fingerprints: [], emailDomains: [AdvertCases.Ok, AdvertCases.Bad] }]])
        assert.equal(answer?.Kind, MessageKind.ConsoleAdvertAccepted)
        const accepted = answer?.Body as ConsoleAdvertAccepted
        assert.deepEqual(accepted.RefusedEmailDomains, [AdvertCases.Bad])
        assert.equal(accepted.OwnerResetAt, AdvertCases.ResetAt)
        assert.equal(accepted.DomainVerifications?.[0]?.Domain, AdvertCases.Ok)
    })

    it('answers absent optionals as null on the wire', async () =>
    {
        const spy = AdvertCases.Receiver({})
        const answer = await new ConsoleAdvertHandler(AdvertCases.Hives(true), spy.Receiver).Handle(AdvertCases.Message(AdvertCases.Advert()))
        const json = (answer?.Body as ConsoleAdvertAccepted).ToJson()
        assert.equal(json.OwnerResetAt, null)
        assert.equal(json.DomainVerifications, null)
    })

    it('refuses when the signed sender is not a known hive', async () =>
    {
        const spy = AdvertCases.Receiver({})
        await assert.rejects(
            new ConsoleAdvertHandler(AdvertCases.Hives(false), spy.Receiver).Handle(AdvertCases.Message(AdvertCases.Advert(), AdvertCases.BodyHiveId)),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.HiveGone)
        assert.equal(spy.Received.length, 0)
    })

    it('refuses a hive that has left and applies nothing', async () =>
    {
        const spy = AdvertCases.Receiver({})
        await assert.rejects(
            new ConsoleAdvertHandler(AdvertCases.Hives(true, AdvertCases.LeftAt), spy.Receiver).Handle(AdvertCases.Message(AdvertCases.Advert())),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.HiveGone)
        assert.equal(spy.Received.length, 0)
    })

    it('translates a disabled console to the ConsoleDisabled refusal', async () =>
    {
        await assert.rejects(
            new ConsoleAdvertHandler(AdvertCases.Hives(true), AdvertCases.Throwing(new ConsoleNotEnabledError())).Handle(AdvertCases.Message(AdvertCases.Advert())),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.ConsoleDisabled)
    })

    it('translates an invalid advert to the Malformed refusal', async () =>
    {
        await assert.rejects(
            new ConsoleAdvertHandler(AdvertCases.Hives(true), AdvertCases.Throwing(new InvalidConsoleAdvertError('bad'))).Handle(AdvertCases.Message(AdvertCases.Advert())),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.Malformed)
    })
})

describe('ConsoleDomainVerifyHandler', () =>
{
    it('returns the verification from VerifyDomain under the verified identity', async () =>
    {
        const hives = AdvertCases.Hives(true)
        const spy = AdvertCases.Receiver({})
        const answer = await new ConsoleDomainVerifyHandler(hives, spy.Receiver).Handle(AdvertCases.Message(ConsoleDomainVerify.Parse({ Domain: AdvertCases.Ok })))
        assert.deepEqual(spy.Verified, [[AdvertCases.HiveId, { domain: AdvertCases.Ok }]])
        assert.equal(answer?.Kind, MessageKind.ConsoleDomainVerified)
        assert.equal((answer?.Body as ConsoleDomainVerified).Verification.Token, AdvertCases.Token)
    })

    it('refuses an unknown hive', async () =>
    {
        const spy = AdvertCases.Receiver({})
        await assert.rejects(
            new ConsoleDomainVerifyHandler(AdvertCases.Hives(false), spy.Receiver).Handle(AdvertCases.Message(ConsoleDomainVerify.Parse({ Domain: AdvertCases.Ok }))),
            AgentExchangeRefusedError)
    })

    it('translates a not-claimed domain to the DomainNotClaimed refusal', async () =>
    {
        await assert.rejects(
            new ConsoleDomainVerifyHandler(AdvertCases.Hives(true), AdvertCases.Throwing(new DomainNotClaimedError('nope'))).Handle(AdvertCases.Message(ConsoleDomainVerify.Parse({ Domain: AdvertCases.Ok }))),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.DomainNotClaimed)
    })

    it('translates verify throttling to the Throttled refusal', async () =>
    {
        await assert.rejects(
            new ConsoleDomainVerifyHandler(AdvertCases.Hives(true), AdvertCases.Throwing(new DomainVerifyThrottledError('slow down'))).Handle(AdvertCases.Message(ConsoleDomainVerify.Parse({ Domain: AdvertCases.Ok }))),
            (error: unknown) => error instanceof AgentExchangeRefusedError && error.Code === AgentExchangeRefusal.Throttled)
    })
})
