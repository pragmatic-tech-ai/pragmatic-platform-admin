import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AllRoleRetiredError, ControlPlaneRole, ControlPlaneRoleInvalidError, ControlPlaneRoles, ControlPlaneStart, EdgeRoleRefusedError, type IControlPlaneListenerStarts } from '../control-plane-role.js'

/** Records which listeners the start sequence asked for, in order. */
class RecordingListeners implements IControlPlaneListenerStarts
{
    public static readonly Operator = 'operator'
    public static readonly Internal = 'internal'

    public readonly Started: string[] = []

    public async StartOperatorHost(): Promise<void>
    {
        this.Started.push(RecordingListeners.Operator)
    }

    public async StartInternalApi(): Promise<void>
    {
        this.Started.push(RecordingListeners.Internal)
    }

}

describe('control-plane start sequence', () =>
{
    it('starts the operator host, then the internal API (no tenant plane, never an agent channel: the edge serves it)', async () =>
    {
        const R = RecordingListeners
        const listeners = new R()
        await new ControlPlaneStart().Run(listeners)
        assert.deepEqual(listeners.Started, [R.Operator, R.Internal])
    })
})

describe('control-plane role', () =>
{
    it('defaults to admin when the variable is unset or blank', () =>
    {
        assert.equal(ControlPlaneRoles.Of({}), ControlPlaneRole.Admin)
        assert.equal(ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: '' }), ControlPlaneRole.Admin)
        assert.doesNotThrow(() => ControlPlaneRoles.RequireConsole(ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: 'admin' })))
    })

    it('edge is recognised but refused: the edge runs its own entry, never the console', () =>
    {
        const role = ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: 'edge' })
        assert.equal(role, ControlPlaneRole.Edge)
        assert.throws(() => ControlPlaneRoles.RequireConsole(role), (e: Error) => e instanceof EdgeRoleRefusedError && /pragmatic-platform-edged/.test(e.message))
    })

    it('the retired all is recognised but refused, naming what replaced it', () =>
    {
        const role = ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: 'all' })
        assert.equal(role, ControlPlaneRole.All)
        assert.throws(() => ControlPlaneRoles.RequireConsole(role), (e: Error) =>
            e instanceof AllRoleRetiredError && /PRAGMATIC_CONTROL_PLANE_ROLE=all is retired/.test(e.message) && /role admin/.test(e.message) && /pragmatic-platform-edged/.test(e.message))
    })

    it('an unknown role throws a typed error naming the variable and the accepted role only', () =>
    {
        assert.throws(() => ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: 'sneaky-value' }), (err: unknown) =>
        {
            assert.ok(err instanceof ControlPlaneRoleInvalidError)
            assert.match(err.message, /PRAGMATIC_CONTROL_PLANE_ROLE must be one of: admin$/)
            assert.doesNotMatch(err.message, /sneaky-value/)
            return true
        })
    })
})

describe('control-plane role start refusal', () =>
{
    it('PRAGMATIC_CONTROL_PLANE_ROLE other than admin refuses', () =>
    {
        for (const value of ['edge', 'all', 'sneaky-value'])
        {
            assert.throws(() => ControlPlaneRoles.RequireConsole(ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: value })), (e: Error) => /PRAGMATIC_CONTROL_PLANE_ROLE/.test(e.message))
        }
        assert.doesNotThrow(() => ControlPlaneRoles.RequireConsole(ControlPlaneRoles.Of({ PRAGMATIC_CONTROL_PLANE_ROLE: 'admin' })))
    })
})
