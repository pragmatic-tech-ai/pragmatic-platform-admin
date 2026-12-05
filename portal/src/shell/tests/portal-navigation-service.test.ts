import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ApplicationService, ServiceKey, ServiceProvider } from '@pragmatic-tech-ai/mural/runtime'
import { Capability } from '@pragmatic-tech-ai/mural/framework/shell/module.js'
import { NavigationDestination } from '@pragmatic-tech-ai/mural/framework/shell/services/navigation-service.js'
import { PortalNavigationService } from '../portal-navigation-service.js'

class Fx
{
    public static Capability(name: string): Capability
    {
        const c = new Capability()
        c.Name = name
        return c
    }

    // A provider whose ApplicationService reports one module with two capabilities.
    public static Provider(): ServiceProvider
    {
        const provider = new ServiceProvider()
        const module = { Capabilities: [Fx.Capability('First'), Fx.Capability('Second')] }
        const app = { Modules: [module] } as unknown as ApplicationService
        provider.registerInstance(ApplicationService.Key, app)
        return provider
    }
}

describe('PortalNavigationService', () =>
{
    it('populates from modules and selects the first destination', () =>
    {
        const nav = new PortalNavigationService(Fx.Provider())
        assert.equal(nav.Items.Count, 2)
        const first = nav.Items.Get(0) as NavigationDestination
        assert.equal(nav.SelectedItem, first)
        assert.equal(first.Label, 'First')
        assert.equal(nav.SidePaneVisible, false)
    })

    it('keeps the side pane hidden on selection and on repeated activation', () =>
    {
        const nav = new PortalNavigationService(Fx.Provider())
        const second = nav.Items.Get(1) as NavigationDestination
        nav.SelectedItem = second
        assert.equal(nav.SidePaneVisible, false)
        second.ActivateCommand?.Execute()
        assert.equal(nav.SidePaneVisible, false)
        second.ActivateCommand?.Execute()
        assert.equal(nav.SidePaneVisible, false)
    })
})

describe('PortalNavigationService role visibility', () =>
{
    // A provider with one everyone section and one operator-only section (its service reports RequiresOperator).
    function provider(): ServiceProvider
    {
        const p = new ServiceProvider()
        const everyoneKey = new ServiceKey<object>('EveryoneSection')
        const operatorKey = new ServiceKey<object>('OperatorSection')
        p.registerInstance(everyoneKey, { RequiresOperator: false })
        p.registerInstance(operatorKey, { RequiresOperator: true })
        const everyone = new Capability()
        everyone.Name = 'Everyone'
        everyone.ServiceKey = everyoneKey
        const operator = new Capability()
        operator.Name = 'Operator'
        operator.ServiceKey = operatorKey
        const app = { Modules: [{ Capabilities: [everyone, operator] }] } as unknown as ApplicationService
        p.registerInstance(ApplicationService.Key, app)
        return p
    }

    it('hides operator-only sections from a read-only operator', () =>
    {
        const nav = new PortalNavigationService(provider())
        assert.equal(nav.Items.Count, 2)
        nav.ApplyRoleVisibility(false)
        assert.deepEqual(nav.Items.ToArray().map(i => (i as NavigationDestination).Label), ['Everyone'])
    })

    it('keeps every section for an operator', () =>
    {
        const nav = new PortalNavigationService(provider())
        nav.ApplyRoleVisibility(true)
        assert.equal(nav.Items.Count, 2)
    })
})
