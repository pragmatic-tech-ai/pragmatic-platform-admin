import { createHash, randomBytes } from 'node:crypto'
import { ApprovalStatus } from '@pragmatic-tech-ai/pragmatic-app-host'

/**
 * One frozen action in a group approval: the console it runs on, the catalogue action it resolved to, the exact HTTP
 * method and path (params already filled), the canonical query, the request body bytes (kept for execution) and a
 * secret-free preview (shown to the operator, never the digest). Immutable once built.
 */
export class GroupItem
{
    public constructor(
        public readonly Console: string,
        public readonly ActionId: string,
        public readonly Method: string,
        public readonly Path: string,
        public readonly Query: string,
        public readonly Body: Buffer | undefined,
        public readonly Preview: string)
    {
        Object.freeze(this)
    }
}

/**
 * Binds a group approval to its exact, ordered list of requests: method, path, canonical query and body bytes of every
 * item, in order, under one SHA-256. The same ordered list always produces the same digest, so a redeem that re-sends
 * the list proves it means the frozen group; any reordering, addition, removal or body change is a different digest.
 * Mirrors the single-approval RequestDigest, extended over an ordered sequence.
 */
export class GroupRequestDigest
{
    private static readonly Sha256 = 'sha256'
    private static readonly Hex = 'hex'
    private static readonly Utf8 = 'utf8'
    private static readonly Newline = '\n'
    private static readonly ItemSeparator = '\u0000'

    /** The digest over the items in their given order. */
    public static Of(items: readonly GroupItem[]): string
    {
        const hash = createHash(GroupRequestDigest.Sha256)
        hash.update(String(items.length) + GroupRequestDigest.Newline, GroupRequestDigest.Utf8)
        for (const item of items)
        {
            const prefix = item.Console + GroupRequestDigest.Newline
                + item.ActionId + GroupRequestDigest.Newline
                + item.Method.toUpperCase() + GroupRequestDigest.Newline
                + item.Path + GroupRequestDigest.Newline
                + item.Query + GroupRequestDigest.Newline
            hash.update(prefix, GroupRequestDigest.Utf8)
            hash.update(item.Body ?? Buffer.alloc(0))
            hash.update(GroupRequestDigest.ItemSeparator, GroupRequestDigest.Utf8)
        }
        return hash.digest(GroupRequestDigest.Hex)
    }
}

/** Fresh, unguessable group approval ids, same shape as the single-approval ids. */
export class GroupApprovalIds
{
    private static readonly IdBytes = 16
    private static readonly Base64Url = 'base64url'

    public static New(): string
    {
        return randomBytes(GroupApprovalIds.IdBytes).toString(GroupApprovalIds.Base64Url)
    }
}

/**
 * A queued group approval: a frozen, ordered list of catalogued actions bound under one digest and governed by one
 * human approval. Immutable; the digest and the item bodies never leave the server (ToView carries neither). The
 * lifecycle reuses the single-approval ApprovalStatus (Pending -> Approved/Refused, then Used once redeemed; Expired is
 * derived from the clock, never stored) so a group behaves exactly as one approval: one decision, one single-use ticket.
 */
export class GroupApproval
{
    private static readonly KeyId = 'id'
    private static readonly KeyStatus = 'status'
    private static readonly KeyItems = 'items'
    private static readonly KeyConsole = 'console'
    private static readonly KeyAction = 'action'
    private static readonly KeyMethod = 'method'
    private static readonly KeyPath = 'path'
    private static readonly KeyPreview = 'preview'
    private static readonly KeyCount = 'count'
    private static readonly KeySubmittedAt = 'submittedAt'
    private static readonly KeyExpiresAt = 'expiresAt'
    private static readonly KeyResolvedBy = 'resolvedBy'
    private static readonly KeyResolvedAt = 'resolvedAt'
    private static readonly KeyReason = 'reason'
    private static readonly KeyTicketExpiresAt = 'ticketExpiresAt'
    private static readonly KeyLink = 'link'

    private static readonly PruneDays = 90
    private static readonly DayMs = 86_400_000

    public constructor(
        public readonly Id: string,
        public readonly Principal: string,
        public readonly Items: readonly GroupItem[],
        public readonly Digest: string,
        public readonly SubmittedAt: Date,
        public readonly ExpiresAt: Date,
        public readonly Stored: ApprovalStatus,
        public readonly ResolvedBy: string | undefined,
        public readonly ResolvedAt: Date | undefined,
        public readonly Reason: string | undefined,
        public readonly TicketExpiresAt: Date | undefined)
    {
    }

    /** Rows submitted before this instant are pruned; the single home of the retention window. */
    public static PruneCutoff(now: Date): Date
    {
        return new Date(now.getTime() - GroupApproval.PruneDays * GroupApproval.DayMs)
    }

    /** Expired at the boundary instant, matching the single-approval rule so a group and an approval agree and fail closed. */
    public StatusAt(now: Date): ApprovalStatus
    {
        if (this.Stored === ApprovalStatus.Pending && now.getTime() >= this.ExpiresAt.getTime())
        {
            return ApprovalStatus.Expired
        }
        if (this.Stored === ApprovalStatus.Approved && this.TicketExpiresAt !== undefined && now.getTime() >= this.TicketExpiresAt.getTime())
        {
            return ApprovalStatus.Expired
        }
        return this.Stored
    }

    /** The operator-facing projection: the ordered items (console, action, method, path, secret-free preview) but never
     *  the digest or the body bytes. `link` is added when the gate has links. */
    public ToView(now: Date, link?: string): Record<string, unknown>
    {
        const K = GroupApproval
        const view: Record<string, unknown> = {
            [K.KeyId]: this.Id,
            [K.KeyStatus]: this.StatusAt(now),
            [K.KeyCount]: this.Items.length,
            [K.KeyItems]: this.Items.map(item => ({
                [K.KeyConsole]: item.Console,
                [K.KeyAction]: item.ActionId,
                [K.KeyMethod]: item.Method,
                [K.KeyPath]: item.Path,
                [K.KeyPreview]: item.Preview,
            })),
            [K.KeySubmittedAt]: this.SubmittedAt.toISOString(),
            [K.KeyExpiresAt]: this.ExpiresAt.toISOString(),
        }
        if (this.ResolvedBy !== undefined)
        {
            view[K.KeyResolvedBy] = this.ResolvedBy
        }
        if (this.ResolvedAt !== undefined)
        {
            view[K.KeyResolvedAt] = this.ResolvedAt.toISOString()
        }
        if (this.Reason !== undefined)
        {
            view[K.KeyReason] = this.Reason
        }
        if (this.TicketExpiresAt !== undefined)
        {
            view[K.KeyTicketExpiresAt] = this.TicketExpiresAt.toISOString()
        }
        if (link !== undefined)
        {
            view[K.KeyLink] = link
        }
        return view
    }
}
